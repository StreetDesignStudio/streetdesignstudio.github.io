"""Jurisdiction-neutral adapter contract feeding pipeline/curb_recon/.

Every municipal addition (Burbank, Pasadena, future LA County cities) implements a
thin adapter specifying official boundary, centerline, parcel, reference overlay
sources (from streetdesign-map-data branch data/bur-pas-sources), CRS, and grid cells.
No pipeline code is forked per city.
"""
from __future__ import annotations

from dataclasses import dataclass, field
import hashlib
import json
import math
from pathlib import Path
import time
from typing import Any
from urllib.parse import urlencode

import requests
from pyproj import Transformer
from shapely.geometry import LineString, MultiLineString, Point, Polygon, box, mapping, shape
from shapely.ops import transform as shapely_transform, unary_union
from shapely.strtree import STRtree

CRS_WGS84 = "EPSG:4326"
CRS_WEBMERC = "EPSG:3857"
CRS_CA_SP5_FT = "EPSG:2229"  # NAD83 / California zone 5 (US survey feet)

TO_2229 = Transformer.from_crs(CRS_WGS84, CRS_CA_SP5_FT, always_xy=True).transform
TO_4326_FROM_2229 = Transformer.from_crs(CRS_CA_SP5_FT, CRS_WGS84, always_xy=True).transform
TO_3857 = Transformer.from_crs(CRS_WGS84, CRS_WEBMERC, always_xy=True).transform
TO_4326_FROM_3857 = Transformer.from_crs(CRS_WEBMERC, CRS_WGS84, always_xy=True).transform
TO_3857_FROM_2229 = Transformer.from_crs(CRS_CA_SP5_FT, CRS_WEBMERC, always_xy=True).transform
TO_2229_FROM_3857 = Transformer.from_crs(CRS_WEBMERC, CRS_CA_SP5_FT, always_xy=True).transform

FT_PER_METER = 3937.0 / 1200.0  # Exact US survey foot conversion


@dataclass(frozen=True)
class SourceSpec:
    name: str
    url: str
    where: str = "1=1"
    out_fields: str = "*"
    attribution: str = ""
    license: str = "Public agency open data"
    inventory_branch: str = "streetdesign-map-data:data/bur-pas-sources"
    use_bbox: bool = False
    use_polygon_clip: bool = False


@dataclass
class RoadSegment:
    segment_id: str
    jurisdiction: str
    street_name: str
    road_class: str  # arterial, collector, local, alley, highway
    oneway: str  # both, FT, TF
    geom_4326: LineString
    geom_2229: LineString
    length_ft: float
    ref_source: str
    ref_url: str
    attributes: dict[str, Any] = field(default_factory=dict)


@dataclass
class IntersectionNode:
    intersection_id: str
    jurisdiction: str
    x_2229: float
    y_2229: float
    lon: float
    lat: float
    street_names: list[str]
    arm_segment_ids: list[str]
    arm_bearings_deg: list[float]  # outgoing azimuths from node (0=E, 90=N math angle)
    is_divided: bool = False
    merged_node_count: int = 1
    control_type: str = "unknown"  # signal, all_way_stop, minor_stop, uncontrolled, unknown
    control_source: str = ""
    controlled_arm_ids: list[str] = field(default_factory=list)


@dataclass
class GridCell:
    cell_id: str
    jurisdiction: str
    row: int
    col: int
    bbox_4326: tuple[float, float, float, float]
    bbox_3857: tuple[float, float, float, float]
    bbox_2229: tuple[float, float, float, float]
    segment_ids: list[str]
    intersection_ids: list[str]


def _http_session() -> requests.Session:
    s = requests.Session()
    s.headers.update({"User-Agent": "StreetDesignStudio-CurbRecon/1.0"})
    return s


def _poly_to_esri_json(poly_4326: Any) -> str:
    simp = poly_4326.simplify(0.0003)
    geoms = [simp] if simp.geom_type == "Polygon" else list(simp.geoms)
    rings = [[[round(float(x), 5), round(float(y), 5)] for x, y in g.exterior.coords] for g in geoms if not g.is_empty]
    return json.dumps({"rings": rings, "spatialReference": {"wkid": 4326}}, separators=(",", ":"))


def fetch_arcgis_geojson(
    spec: SourceSpec,
    cache_dir: Path,
    bbox_4326: tuple[float, float, float, float] | None = None,
    clip_polygon_4326: Any | None = None,
    page_size: int = 1000,
    max_records: int = 120000,
) -> dict[str, Any]:
    """Fetch paginated GeoJSON from an ArcGIS FeatureServer/MapServer layer with local caching."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    esri_poly = _poly_to_esri_json(clip_polygon_4326) if (spec.use_polygon_clip and clip_polygon_4326 is not None) else None
    key_raw = json.dumps(
        {
            "url": spec.url,
            "where": spec.where,
            "out_fields": spec.out_fields,
            "bbox": [round(v, 5) for v in bbox_4326] if (spec.use_bbox and not esri_poly and bbox_4326) else None,
            "poly_hash": hashlib.sha256(esri_poly.encode()).hexdigest()[:16] if esri_poly else None,
        },
        sort_keys=True,
    )
    h = hashlib.sha256(key_raw.encode()).hexdigest()[:16]
    safe = "".join(c if c.isalnum() or c in "-_" else "_" for c in spec.name.lower())[:48]
    cache_file = cache_dir / f"arcgis_{safe}_{h}.geojson"
    if cache_file.exists() and cache_file.stat().st_size > 20:
        return json.loads(cache_file.read_text(encoding="utf-8"))

    sess = _http_session()
    features: list[dict[str, Any]] = []
    offset = 0
    while len(features) < max_records:
        params: dict[str, Any] = {
            "where": spec.where,
            "outFields": spec.out_fields,
            "returnGeometry": "true",
            "outSR": "4326",
            "f": "geojson",
            "resultOffset": offset,
            "resultRecordCount": page_size,
        }
        use_post = False
        if esri_poly is not None:
            params["geometry"] = esri_poly
            params["geometryType"] = "esriGeometryPolygon"
            params["inSR"] = "4326"
            params["spatialRel"] = "esriSpatialRelIntersects"
            use_post = True
        elif spec.use_bbox and bbox_4326 is not None:
            params["geometry"] = f"{bbox_4326[0]},{bbox_4326[1]},{bbox_4326[2]},{bbox_4326[3]}"
            params["geometryType"] = "esriGeometryEnvelope"
            params["inSR"] = "4326"
            params["spatialRel"] = "esriSpatialRelIntersects"

        data = None
        last_err: Exception | None = None
        for attempt in range(4):
            try:
                if use_post:
                    resp = sess.post(f"{spec.url}/query", data=params, timeout=45)
                else:
                    resp = sess.get(f"{spec.url}/query", params=params, timeout=45)
                resp.raise_for_status()
                payload = resp.json()
                if "error" in payload:
                    # Retry without pagination params if server rejects resultOffset
                    if offset == 0 and attempt == 0:
                        params.pop("resultOffset", None)
                        params.pop("resultRecordCount", None)
                        continue
                    raise RuntimeError(f"ArcGIS error on {spec.url}: {payload['error']}")
                data = payload
                break
            except Exception as exc:
                last_err = exc
                time.sleep(1.0 * (attempt + 1))
        if data is None:
            raise RuntimeError(f"Failed fetching {spec.url} offset={offset}: {last_err}")

        batch = data.get("features") or []
        if not batch:
            break
        features.extend(batch)
        exceeded = bool(
            data.get("exceededTransferLimit")
            or (data.get("properties") or {}).get("exceededTransferLimit")
        )
        if not exceeded and len(batch) < page_size:
            break
        if "resultOffset" not in params:
            break
        offset += len(batch)

    fc = {
        "type": "FeatureCollection",
        "name": spec.name,
        "source_url": spec.url,
        "attribution": spec.attribution,
        "license": spec.license,
        "features": features,
    }
    cache_file.write_text(json.dumps(fc), encoding="utf-8")
    return fc


def _normalize_street_name(raw: str | None) -> str:
    if not raw:
        return ""
    return " ".join(str(raw).strip().upper().split())


def _line_parts(geom: Any) -> list[LineString]:
    if geom is None or geom.is_empty:
        return []
    if isinstance(geom, LineString):
        return [geom] if len(geom.coords) >= 2 else []
    if isinstance(geom, MultiLineString):
        return [g for g in geom.geoms if len(g.coords) >= 2]
    return []


def _endpoint_bearing_deg(line: LineString, at_start: bool) -> float:
    coords = list(line.coords)
    if at_start:
        p0 = coords[0]
        # Walk at least 8 ft along line to get stable bearing away from node
        p1 = coords[-1]
        acc = 0.0
        for i in range(1, len(coords)):
            seg = math.hypot(coords[i][0] - coords[i - 1][0], coords[i][1] - coords[i - 1][1])
            acc += seg
            if acc >= 8.0 or i == len(coords) - 1:
                p1 = coords[i]
                break
    else:
        p0 = coords[-1]
        p1 = coords[0]
        acc = 0.0
        for i in range(len(coords) - 2, -1, -1):
            seg = math.hypot(coords[i][0] - coords[i + 1][0], coords[i][1] - coords[i + 1][1])
            acc += seg
            if acc >= 8.0 or i == 0:
                p1 = coords[i]
                break
    return math.degrees(math.atan2(p1[1] - p0[1], p1[0] - p0[0])) % 360.0


class JurisdictionAdapter:
    """Base adapter defining municipal data sources, boundaries, road graph, and cell grid."""

    id: str
    name: str
    county: str = "Los Angeles"
    crs_cad: str = CRS_CA_SP5_FT
    boundary_source: SourceSpec
    centerline_source: SourceSpec
    parcel_source: SourceSpec
    reference_sources: dict[str, SourceSpec]

    def parse_street_name(self, props: dict[str, Any]) -> str:
        for k in ("FULL_ST_NAME", "full_street_name", "full_stree", "LABEL", "label", "STREET_NAME", "street_name", "FullName"):
            v = props.get(k)
            if v and str(v).strip():
                return _normalize_street_name(str(v))
        return "UNNAMED"

    def parse_road_class(self, props: dict[str, Any], name: str) -> str:
        raw = str(
            props.get("road_type")
            or props.get("type")
            or props.get("TYPE")
            or props.get("CLASS")
            or props.get("RoadwayTypes")
            or ""
        ).upper()
        n = name.upper()
        if any(k in raw or k in n for k in ("FWY", "FREEWAY", "RAMP", "HIGHWAY", "I-5", "I-210", "SR-134", "US-101")):
            return "highway"
        if "ALLEY" in raw or "ALY" in raw or n.endswith(" ALY") or "ALLEY" in n:
            return "alley"
        if any(k in raw for k in ("MAJOR", "ARTERIAL", "PRINCIPAL", "PRIMARY", "SECONDARY", "BLVD")) or any(
            n.endswith(s) for s in (" BLVD", " AVE", " PKWY", " WAY")
        ):
            return "arterial"
        if "COLLECTOR" in raw:
            return "collector"
        return "local"

    def parse_oneway(self, props: dict[str, Any]) -> str:
        v = str(props.get("ONEWAY") or props.get("DrivingDir") or props.get("DIRECTION") or "").upper().strip()
        if v in ("FT", "1", "F", "ONEWAY"):
            return "FT"
        if v in ("TF", "-1", "T"):
            return "TF"
        return "both"

    def filter_centerline_feature(self, props: dict[str, Any], name: str, road_class: str) -> bool:
        if road_class == "highway":
            return False
        return True

    def load_boundary(self, cache_dir: Path) -> tuple[Any, Any, tuple[float, float, float, float]]:
        fc = fetch_arcgis_geojson(self.boundary_source, cache_dir)
        geoms = [shape(f["geometry"]) for f in fc["features"] if f.get("geometry")]
        if not geoms:
            raise RuntimeError(f"No boundary geometry returned for {self.id}")
        b4326 = unary_union(geoms).buffer(0)
        b2229 = shapely_transform(TO_2229, b4326).buffer(0)
        return b4326, b2229, b4326.bounds

    def load_centerlines(
        self, cache_dir: Path, boundary_4326: Any
    ) -> list[RoadSegment]:
        fc = fetch_arcgis_geojson(self.centerline_source, cache_dir, bbox_4326=boundary_4326.bounds)
        buffered = boundary_4326.buffer(0.0004)  # ~40 m margin so boundary arterials keep both curbs
        segments: list[RoadSegment] = []
        idx = 0
        for feat in fc["features"]:
            geom_json = feat.get("geometry")
            if not geom_json:
                continue
            props = feat.get("properties") or {}
            name = self.parse_street_name(props)
            rclass = self.parse_road_class(props, name)
            if not self.filter_centerline_feature(props, name, rclass):
                continue
            raw_geom = shape(geom_json)
            if not raw_geom.intersects(buffered):
                continue
            clipped = raw_geom.intersection(buffered)
            for part in _line_parts(clipped):
                g2229 = shapely_transform(TO_2229, part)
                length_ft = float(g2229.length)
                if length_ft < 15.0:
                    continue
                idx += 1
                oid = props.get("OBJECTID") or props.get("objectid") or idx
                seg_id = f"{self.id}_seg_{oid}_{idx}"
                segments.append(
                    RoadSegment(
                        segment_id=seg_id,
                        jurisdiction=self.id,
                        street_name=name,
                        road_class=rclass,
                        oneway=self.parse_oneway(props),
                        geom_4326=part,
                        geom_2229=g2229,
                        length_ft=round(length_ft, 2),
                        ref_source=self.centerline_source.name,
                        ref_url=self.centerline_source.url,
                        attributes={
                            "source_oid": oid,
                            "road_class": rclass,
                            "oneway": self.parse_oneway(props),
                        },
                    )
                )
        return segments

    def load_parcels(
        self, cache_dir: Path, boundary_4326: Any
    ) -> list[dict[str, Any]]:
        fc = fetch_arcgis_geojson(
            self.parcel_source,
            cache_dir,
            bbox_4326=boundary_4326.bounds,
            page_size=2000,
        )
        parcels: list[dict[str, Any]] = []
        for i, feat in enumerate(fc["features"]):
            gj = feat.get("geometry")
            if not gj:
                continue
            g4326 = shape(gj)
            if g4326.is_empty or not g4326.intersects(boundary_4326):
                continue
            g2229 = shapely_transform(TO_2229, g4326)
            if not g2229.is_valid:
                g2229 = g2229.buffer(0)
            if g2229.is_empty:
                continue
            props = feat.get("properties") or {}
            apn = str(props.get("AIN") or props.get("ain") or props.get("APN") or props.get("apn_string") or i)
            parcels.append({"apn": apn, "geom_2229": g2229, "props": props})
        return parcels

    def load_reference_overlays(
        self, cache_dir: Path, boundary_4326: Any
    ) -> dict[str, list[dict[str, Any]]]:
        overlays: dict[str, list[dict[str, Any]]] = {}
        clip_poly = boundary_4326.buffer(0.0004)
        for key, spec in self.reference_sources.items():
            try:
                fc = fetch_arcgis_geojson(
                    spec,
                    cache_dir,
                    bbox_4326=boundary_4326.bounds,
                    clip_polygon_4326=clip_poly if spec.use_polygon_clip else None,
                )
                items = []
                for feat in fc["features"]:
                    gj = feat.get("geometry")
                    if not gj:
                        continue
                    g4326 = shape(gj)
                    if g4326.is_empty or not g4326.intersects(boundary_4326.buffer(0.0005)):
                        continue
                    g2229 = shapely_transform(TO_2229, g4326)
                    items.append(
                        {
                            "geom_4326": g4326,
                            "geom_2229": g2229,
                            "props": feat.get("properties") or {},
                            "source_name": spec.name,
                            "source_url": spec.url,
                        }
                    )
                overlays[key] = items
            except Exception as exc:
                overlays[key] = []
                print(f"[warn] optional overlay {self.id}.{key} failed: {exc}")
        return overlays

    def build_intersection_graph(
        self,
        segments: list[RoadSegment],
        overlays: dict[str, list[dict[str, Any]]] | None = None,
        snap_tol_ft: float = 8.0,
        divided_merge_ft: float = 95.0,
    ) -> list[IntersectionNode]:
        """Build road intersection graph, merging divided-road split intersections into one node.

        Per rules/coverage-and-verification.md: 'Divided roads are one intersection, not two.'
        """
        # 1. Cluster segment endpoints within snap_tol_ft
        buckets: dict[tuple[int, int], list[tuple[float, float, RoadSegment, bool]]] = {}
        raw_nodes: list[dict[str, Any]] = []

        def find_or_add(x: float, y: float, seg: RoadSegment, at_start: bool) -> None:
            bx = int(round(x / snap_tol_ft))
            by = int(round(y / snap_tol_ft))
            best_idx = None
            best_d = snap_tol_ft
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for nidx in buckets.get((bx + dx, by + dy), []):
                        nd = raw_nodes[nidx]
                        d = math.hypot(nd["x"] - x, nd["y"] - y)
                        if d < best_d:
                            best_d = d
                            best_idx = nidx
            bearing = _endpoint_bearing_deg(seg.geom_2229, at_start)
            if best_idx is None:
                nidx = len(raw_nodes)
                raw_nodes.append(
                    {
                        "x": x,
                        "y": y,
                        "xs": [x],
                        "ys": [y],
                        "segs": [seg.segment_id],
                        "names": [seg.street_name],
                        "bearings": [bearing],
                    }
                )
                buckets.setdefault((bx, by), []).append(nidx)
            else:
                nd = raw_nodes[best_idx]
                nd["xs"].append(x)
                nd["ys"].append(y)
                nd["x"] = sum(nd["xs"]) / len(nd["xs"])
                nd["y"] = sum(nd["ys"]) / len(nd["ys"])
                nd["segs"].append(seg.segment_id)
                nd["names"].append(seg.street_name)
                nd["bearings"].append(bearing)

        for seg in segments:
            coords = list(seg.geom_2229.coords)
            find_or_add(coords[0][0], coords[0][1], seg, True)
            find_or_add(coords[-1][0], coords[-1][1], seg, False)

        # Keep true intersections (degree >= 3, OR degree == 2 with distinct street names & angle > 30 deg)
        cand_nodes: list[dict[str, Any]] = []
        for nd in raw_nodes:
            deg = len(nd["segs"])
            uniq_names = sorted({n for n in nd["names"] if n and n != "UNNAMED"})
            if deg >= 3:
                cand_nodes.append(nd)
            elif deg == 2 and len(uniq_names) >= 2:
                diff = abs((nd["bearings"][0] - nd["bearings"][1] + 180) % 360 - 180)
                if 25.0 <= diff <= 155.0:
                    cand_nodes.append(nd)

        # 2. Merge divided-road split nodes sharing >=2 street names within divided_merge_ft
        used = [False] * len(cand_nodes)
        pts = [Point(n["x"], n["y"]) for n in cand_nodes]
        tree = STRtree(pts) if pts else None

        # Pre-index signal (2019 + 2024) and all-way-stop reference locations
        sig_pts = [
            o["geom_2229"]
            for k in ("signals", "signals_2024")
            for o in (overlays or {}).get(k, [])
            if isinstance(o["geom_2229"], Point)
        ]
        awsc_pts = [o["geom_2229"] for o in (overlays or {}).get("all_way_stops", []) if isinstance(o["geom_2229"], Point)]
        sig_tree = STRtree(sig_pts) if sig_pts else None
        awsc_tree = STRtree(awsc_pts) if awsc_pts else None

        intersections: list[IntersectionNode] = []
        for i, nd in enumerate(cand_nodes):
            if used[i]:
                continue
            used[i] = True
            group = [nd]
            names_i = {n for n in nd["names"] if n and n != "UNNAMED"}
            if tree is not None and len(names_i) >= 2:
                near = tree.query(pts[i].buffer(divided_merge_ft))
                for j in near:
                    j = int(j)
                    if used[j] or j == i:
                        continue
                    names_j = {n for n in cand_nodes[j]["names"] if n and n != "UNNAMED"}
                    if len(names_i & names_j) >= 2 and pts[i].distance(pts[j]) <= divided_merge_ft:
                        used[j] = True
                        group.append(cand_nodes[j])

            mx = sum(g["x"] for g in group) / len(group)
            my = sum(g["y"] for g in group) / len(group)
            lon, lat = TO_4326_FROM_2229(mx, my)
            all_names = sorted({n for g in group for n in g["names"] if n and n != "UNNAMED"})
            all_segs: list[str] = []
            all_bearings: list[float] = []
            seen_s: set[str] = set()
            for g in group:
                for sid, b in zip(g["segs"], g["bearings"]):
                    if sid not in seen_s:
                        seen_s.add(sid)
                        all_segs.append(sid)
                        all_bearings.append(round(b, 2))

            ctrl = "unknown"
            ctrl_src = ""
            p_node = Point(mx, my)
            if sig_tree is not None:
                hits = sig_tree.query(p_node.buffer(85.0))
                if len(hits) > 0:
                    ctrl = "signal"
                    ctrl_src = self.reference_sources["signals"].name if "signals" in self.reference_sources else "agency_signals"
            if ctrl == "unknown" and awsc_tree is not None:
                hits = awsc_tree.query(p_node.buffer(65.0))
                if len(hits) > 0:
                    ctrl = "all_way_stop"
                    ctrl_src = self.reference_sources["all_way_stops"].name if "all_way_stops" in self.reference_sources else "agency_awsc"

            iid = f"{self.id}_int_{len(intersections) + 1:05d}"
            intersections.append(
                IntersectionNode(
                    intersection_id=iid,
                    jurisdiction=self.id,
                    x_2229=round(mx, 3),
                    y_2229=round(my, 3),
                    lon=round(lon, 7),
                    lat=round(lat, 7),
                    street_names=all_names or ["UNNAMED"],
                    arm_segment_ids=all_segs,
                    arm_bearings_deg=all_bearings,
                    is_divided=len(group) > 1,
                    merged_node_count=len(group),
                    control_type=ctrl,
                    control_source=ctrl_src,
                )
            )
        return intersections

    def build_grid_cells(
        self,
        segments: list[RoadSegment],
        intersections: list[IntersectionNode],
        cell_size_m: float = 240.0,
        pad_m: float = 20.0,
    ) -> list[GridCell]:
        """Partition active street corridors into georeferenced aerial processing cells."""
        if not segments:
            return []
        minx = min(s.geom_2229.bounds[0] for s in segments)
        miny = min(s.geom_2229.bounds[1] for s in segments)
        maxx = max(s.geom_2229.bounds[2] for s in segments)
        maxy = max(s.geom_2229.bounds[3] for s in segments)

        cell_ft = cell_size_m * FT_PER_METER
        pad_ft = pad_m * FT_PER_METER
        seg_geoms = [s.geom_2229 for s in segments]
        seg_tree = STRtree(seg_geoms)
        int_pts = [Point(nd.x_2229, nd.y_2229) for nd in intersections]
        int_tree = STRtree(int_pts) if int_pts else None

        ncols = max(1, int(math.ceil((maxx - minx) / cell_ft)))
        nrows = max(1, int(math.ceil((maxy - miny) / cell_ft)))

        cells: list[GridCell] = []
        for r in range(nrows):
            y0 = miny + r * cell_ft
            y1 = y0 + cell_ft
            for c in range(ncols):
                x0 = minx + c * cell_ft
                x1 = x0 + cell_ft
                core_box = box(x0, y0, x1, y1)
                s_hits = [int(i) for i in seg_tree.query(core_box) if seg_geoms[int(i)].intersects(core_box)]
                if not s_hits:
                    continue
                i_hits = (
                    [int(i) for i in int_tree.query(core_box) if core_box.contains(int_pts[int(i)])]
                    if int_tree is not None
                    else []
                )
                px0, py0, px1, py1 = x0 - pad_ft, y0 - pad_ft, x1 + pad_ft, y1 + pad_ft
                w_lon, s_lat = TO_4326_FROM_2229(px0, py0)
                e_lon, n_lat = TO_4326_FROM_2229(px1, py1)
                wx0, wy0 = TO_3857(w_lon, s_lat)
                wx1, wy1 = TO_3857(e_lon, n_lat)
                cells.append(
                    GridCell(
                        cell_id=f"{self.id}_r{r:03d}_c{c:03d}",
                        jurisdiction=self.id,
                        row=r,
                        col=c,
                        bbox_4326=(round(w_lon, 7), round(s_lat, 7), round(e_lon, 7), round(n_lat, 7)),
                        bbox_3857=(round(wx0, 2), round(wy0, 2), round(wx1, 2), round(wy1, 2)),
                        bbox_2229=(round(px0, 2), round(py0, 2), round(px1, 2), round(py1, 2)),
                        segment_ids=[segments[i].segment_id for i in s_hits],
                        intersection_ids=[intersections[i].intersection_id for i in i_hits],
                    )
                )
        return cells
