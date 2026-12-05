"""Zero-dependency Python 3.12 stdlib PMTiles v3 + Mapbox Vector Tile (MVT) HTTP Range reader.

Reads real published Los Angeles PMTiles archives directly from
https://streetdesignstudio.github.io/streetdesign-map-data/ without external binaries or pip packages.
"""
from __future__ import annotations

import gzip
import http.client
import math
import struct
import threading
import urllib.parse
from typing import Any


def _read_varint(buf: bytes, pos: int) -> tuple[int, int]:
    shift = 0
    val = 0
    while True:
        b = buf[pos]
        pos += 1
        val |= (b & 0x7F) << shift
        if not (b & 0x80):
            return val, pos
        shift += 7


def _zigzag(n: int) -> int:
    return (n >> 1) ^ -(n & 1)


def _rot(n: int, x: int, y: int, rx: int, ry: int) -> tuple[int, int]:
    if ry == 0:
        if rx == 1:
            x = n - 1 - x
            y = n - 1 - y
        x, y = y, x
    return x, y


def zxy_to_tile_id(z: int, x: int, y: int) -> int:
    """PMTiles v3 Hilbert-curve tile ID."""
    if z == 0:
        return 0
    base = ((1 << (2 * z)) - 1) // 3
    n = 1 << z
    d = 0
    s = n >> 1
    cx, cy = x, y
    while s > 0:
        rx = 1 if (cx & s) > 0 else 0
        ry = 1 if (cy & s) > 0 else 0
        d += s * s * ((3 * rx) ^ ry)
        cx, cy = _rot(s, cx, cy, rx, ry)
        s >>= 1
    return base + d


def lonlat_to_tile(lon: float, lat: float, z: int) -> tuple[int, int]:
    n = 1 << z
    x = int((lon + 180.0) / 360.0 * n)
    lat_rad = math.radians(lat)
    y = int((1.0 - math.asinh(math.tan(lat_rad)) / math.pi) / 2.0 * n)
    return max(0, min(n - 1, x)), max(0, min(n - 1, y))


def tile_px_to_lonlat(z: int, x: int, y: int, px: float, py: float, extent: int = 4096) -> list[float]:
    n = 1 << z
    lon = (x + px / extent) / n * 360.0 - 180.0
    merc_y = math.pi * (1.0 - 2.0 * (y + py / extent) / n)
    lat = math.degrees(math.atan(math.sinh(merc_y)))
    return [round(lon, 7), round(lat, 7)]


def _decompress(data: bytes, compression: int) -> bytes:
    if compression == 2:
        return gzip.decompress(data)
    if compression in (0, 1):
        return data
    raise ValueError(f"Unsupported PMTiles compression code: {compression}")


def _parse_directory(raw: bytes) -> list[tuple[int, int, int, int]]:
    """Parse a PMTiles v3 directory into [(tile_id, offset, length, run_length), ...]."""
    pos = 0
    num, pos = _read_varint(raw, pos)
    tile_ids = [0] * num
    last_id = 0
    for i in range(num):
        delta, pos = _read_varint(raw, pos)
        last_id += delta
        tile_ids[i] = last_id
    run_lengths = [0] * num
    for i in range(num):
        run_lengths[i], pos = _read_varint(raw, pos)
    lengths = [0] * num
    for i in range(num):
        lengths[i], pos = _read_varint(raw, pos)
    offsets = [0] * num
    for i in range(num):
        tmp, pos = _read_varint(raw, pos)
        if i > 0 and tmp == 0:
            offsets[i] = offsets[i - 1] + lengths[i - 1]
        else:
            offsets[i] = tmp - 1
    return list(zip(tile_ids, offsets, lengths, run_lengths))


def _find_entry(entries: list[tuple[int, int, int, int]], tile_id: int) -> tuple[int, int, int, int] | None:
    lo, hi = 0, len(entries) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        tid, off, ln, rl = entries[mid]
        if tile_id < tid:
            hi = mid - 1
        elif rl > 0 and tile_id >= tid + rl:
            lo = mid + 1
        elif rl == 0:
            # Leaf directory entry covers [tid, next_tid)
            next_tid = entries[mid + 1][0] if mid + 1 < len(entries) else (1 << 62)
            if tile_id >= next_tid:
                lo = mid + 1
            else:
                return entries[mid]
        else:
            return entries[mid]
    return None


def _decode_mvt_value(buf: bytes) -> Any:
    pos, end = 0, len(buf)
    while pos < end:
        tag, pos = _read_varint(buf, pos)
        field, wt = tag >> 3, tag & 7
        if wt == 2:
            ln, pos = _read_varint(buf, pos)
            val = buf[pos : pos + ln]
            pos += ln
            if field == 1:
                return val.decode("utf-8", errors="replace")
        elif wt == 5:
            val = struct.unpack("<f", buf[pos : pos + 4])[0]
            pos += 4
            if field == 2:
                return val
        elif wt == 1:
            val = struct.unpack("<d", buf[pos : pos + 8])[0]
            pos += 8
            if field == 3:
                return val
        elif wt == 0:
            v, pos = _read_varint(buf, pos)
            if field == 4:
                return v if v < (1 << 63) else v - (1 << 64)
            if field == 5:
                return v
            if field == 6:
                return _zigzag(v)
            if field == 7:
                return bool(v)
        else:
            break
    return None


def _decode_mvt_geometry(geom_type: int, cmds: list[int], z: int, tx: int, ty: int, extent: int) -> dict[str, Any] | None:
    x, y = 0, 0
    i = 0
    n = len(cmds)
    parts: list[list[list[float]]] = []
    cur: list[list[float]] = []

    while i < n:
        cmd_int = cmds[i]
        i += 1
        cmd = cmd_int & 0x7
        count = cmd_int >> 3
        if cmd == 1:  # MoveTo
            if cur:
                parts.append(cur)
                cur = []
            for _ in range(count):
                x += _zigzag(cmds[i])
                y += _zigzag(cmds[i + 1])
                i += 2
                cur.append(tile_px_to_lonlat(z, tx, ty, x, y, extent))
        elif cmd == 2:  # LineTo
            for _ in range(count):
                x += _zigzag(cmds[i])
                y += _zigzag(cmds[i + 1])
                i += 2
                cur.append(tile_px_to_lonlat(z, tx, ty, x, y, extent))
        elif cmd == 7:  # ClosePath
            if cur and cur[0] != cur[-1]:
                cur.append(cur[0])
            if cur:
                parts.append(cur)
                cur = []
    if cur:
        parts.append(cur)
    if not parts:
        return None
    if geom_type == 1:  # Point
        pts = [p for part in parts for p in part]
        return {"type": "Point", "coordinates": pts[0]} if len(pts) == 1 else {"type": "MultiPoint", "coordinates": pts}
    if geom_type == 2:  # LineString
        valid = [p for p in parts if len(p) >= 2]
        if not valid:
            return None
        return {"type": "LineString", "coordinates": valid[0]} if len(valid) == 1 else {"type": "MultiLineString", "coordinates": valid}
    if geom_type == 3:  # Polygon
        valid = [p if p[0] == p[-1] else p + [p[0]] for p in parts if len(p) >= 3]
        if not valid:
            return None
        return {"type": "Polygon", "coordinates": valid}
    return None


def decode_mvt_tile(
    raw: bytes,
    z: int,
    tx: int,
    ty: int,
    *,
    only_layers: set[str] | None = None,
) -> dict[str, list[dict[str, Any]]]:
    """Decode an uncompressed MVT protobuf tile into {layer_name: [GeoJSON Features]}."""
    layers: dict[str, list[dict[str, Any]]] = {}
    pos, end = 0, len(raw)
    while pos < end:
        tag, pos = _read_varint(raw, pos)
        field, wt = tag >> 3, tag & 7
        if field == 3 and wt == 2:
            ln, pos = _read_varint(raw, pos)
            lbuf = raw[pos : pos + ln]
            pos += ln
            name, feats = _decode_mvt_layer(lbuf, z, tx, ty, only_layers=only_layers)
            if only_layers is None or name in only_layers:
                layers[name] = feats
        elif wt == 2:
            ln, pos = _read_varint(raw, pos)
            pos += ln
        elif wt == 0:
            _, pos = _read_varint(raw, pos)
        elif wt == 5:
            pos += 4
        elif wt == 1:
            pos += 8
    return layers


def _decode_mvt_layer(
    buf: bytes,
    z: int,
    tx: int,
    ty: int,
    *,
    only_layers: set[str] | None = None,
) -> tuple[str, list[dict[str, Any]]]:
    name = ""
    extent = 4096
    keys: list[str] = []
    values: list[Any] = []
    raw_feats: list[bytes] = []
    pos, end = 0, len(buf)
    while pos < end:
        tag, pos = _read_varint(buf, pos)
        field, wt = tag >> 3, tag & 7
        if field == 1 and wt == 2:
            ln, pos = _read_varint(buf, pos)
            name = buf[pos : pos + ln].decode("utf-8", errors="replace")
            pos += ln
            if only_layers is not None and name not in only_layers:
                return name, []
        elif field == 2 and wt == 2:
            ln, pos = _read_varint(buf, pos)
            raw_feats.append(buf[pos : pos + ln])
            pos += ln
        elif field == 3 and wt == 2:
            ln, pos = _read_varint(buf, pos)
            keys.append(buf[pos : pos + ln].decode("utf-8", errors="replace"))
            pos += ln
        elif field == 4 and wt == 2:
            ln, pos = _read_varint(buf, pos)
            values.append(_decode_mvt_value(buf[pos : pos + ln]))
            pos += ln
        elif field == 5 and wt == 0:
            extent, pos = _read_varint(buf, pos)
        elif wt == 2:
            ln, pos = _read_varint(buf, pos)
            pos += ln
        elif wt == 0:
            _, pos = _read_varint(buf, pos)
        elif wt == 5:
            pos += 4
        elif wt == 1:
            pos += 8

    if only_layers is not None and name not in only_layers:
        return name, []

    features: list[dict[str, Any]] = []
    for fbuf in raw_feats:
        fpos, fend = 0, len(fbuf)
        fid = None
        f_tags: list[int] = []
        gtype = 0
        gcmds: list[int] = []
        while fpos < fend:
            tag, fpos = _read_varint(fbuf, fpos)
            field, wt = tag >> 3, tag & 7
            if field == 1 and wt == 0:
                fid, fpos = _read_varint(fbuf, fpos)
            elif field == 2 and wt == 2:
                ln, fpos = _read_varint(fbuf, fpos)
                tend = fpos + ln
                while fpos < tend:
                    v, fpos = _read_varint(fbuf, fpos)
                    f_tags.append(v)
            elif field == 3 and wt == 0:
                gtype, fpos = _read_varint(fbuf, fpos)
            elif field == 4 and wt == 2:
                ln, fpos = _read_varint(fbuf, fpos)
                gend = fpos + ln
                while fpos < gend:
                    v, fpos = _read_varint(fbuf, fpos)
                    gcmds.append(v)
            elif wt == 2:
                ln, fpos = _read_varint(fbuf, fpos)
                fpos += ln
            elif wt == 0:
                _, fpos = _read_varint(fbuf, fpos)
            elif wt == 5:
                fpos += 4
            elif wt == 1:
                fpos += 8
        geom = _decode_mvt_geometry(gtype, gcmds, z, tx, ty, extent)
        if geom is None:
            continue
        props: dict[str, Any] = {}
        for k_idx in range(0, len(f_tags) - 1, 2):
            ki, vi = f_tags[k_idx], f_tags[k_idx + 1]
            if ki < len(keys) and vi < len(values):
                props[keys[ki]] = values[vi]
        features.append({"type": "Feature", "id": fid, "properties": props, "geometry": geom})
    return name, features


class RemotePMTiles:
    """HTTP Range client for a published PMTiles v3 archive with keep-alive pooling."""

    def __init__(self, url: str, timeout: float = 15.0) -> None:
        self.url = url
        self.timeout = timeout
        parsed = urllib.parse.urlparse(url)
        self._host = parsed.netloc
        self._path = parsed.path + (f"?{parsed.query}" if parsed.query else "")
        self._local = threading.local()
        self._leaf_lock = threading.Lock()
        self._leaf_cache: dict[tuple[int, int], list[tuple[int, int, int, int]]] = {}
        head = self._fetch_range(0, 16384)
        if head[:7] != b"PMTiles" or head[7] != 3:
            raise ValueError(f"Not a PMTiles v3 archive: {url}")
        (
            self.root_dir_offset,
            self.root_dir_length,
            self.metadata_offset,
            self.metadata_length,
            self.leaf_dir_offset,
            self.leaf_dir_length,
            self.tile_data_offset,
            self.tile_data_length,
            self.num_addressed_tiles,
            self.num_tile_entries,
            self.num_tile_contents,
        ) = struct.unpack("<11Q", head[8:96])
        self.clustered = head[96]
        self.internal_compression = head[97]
        self.tile_compression = head[98]
        self.tile_type = head[99]
        self.min_zoom = head[100]
        self.max_zoom = head[101]
        root_end = self.root_dir_offset + self.root_dir_length
        if root_end <= len(head):
            root_bytes = head[self.root_dir_offset : root_end]
        else:
            root_bytes = self._fetch_range(self.root_dir_offset, self.root_dir_length)
        self.root_dir = _parse_directory(_decompress(root_bytes, self.internal_compression))

    def _get_conn(self) -> http.client.HTTPSConnection:
        conn = getattr(self._local, "conn", None)
        if conn is None:
            conn = http.client.HTTPSConnection(self._host, timeout=self.timeout)
            self._local.conn = conn
        return conn

    def _fetch_range(self, offset: int, length: int) -> bytes:
        headers = {
            "Range": f"bytes={offset}-{offset + length - 1}",
            "User-Agent": "StreetDesignStudio-Inventory/1.0",
            "Connection": "keep-alive",
        }
        for attempt in range(2):
            conn = self._get_conn()
            try:
                conn.request("GET", self._path, headers=headers)
                resp = conn.getresponse()
                data = resp.read()
                if resp.status in (200, 206):
                    return data
                raise RuntimeError(f"HTTP {resp.status} for {self.url}")
            except Exception:
                try:
                    conn.close()
                except Exception:
                    pass
                self._local.conn = None
                if attempt == 1:
                    raise
        return b""

    def get_tile(self, z: int, x: int, y: int) -> dict[str, list[dict[str, Any]]]:
        tid = zxy_to_tile_id(z, x, y)
        entries = self.root_dir
        for _ in range(4):
            entry = _find_entry(entries, tid)
            if entry is None:
                return {}
            _, off, ln, rl = entry
            if rl == 0:
                key = (off, ln)
                with self._leaf_lock:
                    cached = self._leaf_cache.get(key)
                if cached is None:
                    leaf_bytes = self._fetch_range(self.leaf_dir_offset + off, ln)
                    cached = _parse_directory(_decompress(leaf_bytes, self.internal_compression))
                    with self._leaf_lock:
                        self._leaf_cache[key] = cached
                entries = cached
            else:
                raw = self._fetch_range(self.tile_data_offset + off, ln)
                if raw[:2] == b"\x1f\x8b":
                    raw = gzip.decompress(raw)
                elif self.tile_compression == 2:
                    raw = gzip.decompress(raw)
                return decode_mvt_tile(raw, z, x, y)
        return {}


class LocalPMTiles(RemotePMTiles):
    """High-speed local-file PMTiles v3 reader (zero network I/O once cached locally)."""

    def __init__(self, path: str | Any) -> None:
        self._file_path = str(path)
        self._file_lock = threading.Lock()
        self._fh = open(self._file_path, "rb")
        self.url = f"file://{self._file_path}"
        self.timeout = 0.0
        self._leaf_lock = threading.Lock()
        self._leaf_cache: dict[tuple[int, int], list[tuple[int, int, int, int]]] = {}
        head = self._fetch_range(0, 16384)
        if head[:7] != b"PMTiles" or head[7] != 3:
            raise ValueError(f"Not a PMTiles v3 archive: {self._file_path}")
        (
            self.root_dir_offset,
            self.root_dir_length,
            self.metadata_offset,
            self.metadata_length,
            self.leaf_dir_offset,
            self.leaf_dir_length,
            self.tile_data_offset,
            self.tile_data_length,
            self.num_addressed_tiles,
            self.num_tile_entries,
            self.num_tile_contents,
        ) = struct.unpack("<11Q", head[8:96])
        self.clustered = head[96]
        self.internal_compression = head[97]
        self.tile_compression = head[98]
        self.tile_type = head[99]
        self.min_zoom = head[100]
        self.max_zoom = head[101]
        root_end = self.root_dir_offset + self.root_dir_length
        if root_end <= len(head):
            root_bytes = head[self.root_dir_offset : root_end]
        else:
            root_bytes = self._fetch_range(self.root_dir_offset, self.root_dir_length)
        self.root_dir = _parse_directory(_decompress(root_bytes, self.internal_compression))

    def _fetch_range(self, offset: int, length: int) -> bytes:
        with self._file_lock:
            self._fh.seek(offset)
            return self._fh.read(length)

    def close(self) -> None:
        try:
            self._fh.close()
        except Exception:
            pass

