"""Find and blank stored folder paths in AutoCAD 2018 DWG files.

    python3 pipeline/dwg_paths.py check                      # every CAD download and source ZIP in the repo
    python3 pipeline/dwg_paths.py clean FILE.dwg "STRING"... # blank exact strings, same length, in place

AutoCAD keeps the full path of drawings it was saved from or copied from inside the file, where no
one sees it. `clean` edits only those characters, the checksum of each object that holds them and the
checksum of each page. Blocks, dynamic properties, handles and file layout stay byte for byte.
"""

from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import re
import struct
import sys
import zipfile

U = struct.unpack_from


def checksum(seed, b):
    """Page checksum."""
    a, c = seed & 0xFFFF, seed >> 16
    for i in range(0, len(b), 0x15B0):
        for x in b[i : i + 0x15B0]:
            a += x
            c += a
        a %= 0xFFF1
        c %= 0xFFF1
    return (c << 16) | a


def decompress(s):
    """DWG 2004 page decompression; returns the data and the bytes used."""
    o = bytearray()
    p = 0

    def lit():
        nonlocal p
        b = s[p]
        if b & 0xF0:
            return 0
        p += 1
        if b:
            return b + 3
        t = 0x0F
        while s[p] == 0:
            t += 255
            p += 1
        t += s[p] + 3
        p += 1
        return t

    def lng():
        nonlocal p
        t = 0
        while s[p] == 0:
            t += 255
            p += 1
        t += s[p]
        p += 1
        return t

    n = lit()
    o += s[p : p + n]
    p += n
    while True:
        op = s[p]
        p += 1
        if op == 0x11:
            return bytes(o), p
        if op >= 0x40:
            L = (op >> 4) - 1
            b2 = s[p]
            p += 1
            off = (b2 << 2) | ((op & 12) >> 2)
            n = op & 3
        else:
            if op >= 0x21:
                L = op - 0x1E
                add = 0
            elif op == 0x20:
                L = lng() + 0x21
                add = 0
            else:
                L = (op & 7) + 2 if op & 7 else lng() + 9
                add = 0x3FFF + ((op & 8) << 11)
            b1, b2 = s[p], s[p + 1]
            p += 2
            off = ((b1 >> 2) | (b2 << 6)) + add
            n = b1 & 3
        if not n:
            n = lit()
        st = len(o) - off - 1
        assert st >= 0
        for i in range(L):
            o.append(o[st + i])
        o += s[p : p + n]
        p += n


def cost(L, off):
    """Bytes one back reference takes."""
    if off <= 1023 and L <= 14:
        return 2
    if off <= 0x3FFF:
        return 3 if L <= 33 else 4 + (L - 0x22) // 255
    return 3 if L <= 9 else 4 + (L - 10) // 255


def parse(d):
    """greedy with one-step lazy matching; returns [(literal bytes, len, off)]"""
    H = {}
    prev = [-1] * len(d)
    n = len(d)

    def add(i):
        if i + 3 <= n:
            k = d[i : i + 3]
            prev[i] = H.get(k, -1)
            H[k] = i

    def best(i):
        if i + 3 > n:
            return (0, 0, 0)
        j = H.get(d[i : i + 3], -1)
        b = (0, 0, 0)
        t = 0
        while j >= 0 and t < 96:
            off = i - j - 1
            L = 3
            m = n - i
            while L < m and d[j + L] == d[i + L]:
                L += 1
            if not (off > 0x3FFF and L < 4):
                g = L - cost(L, off)
                if g > b[0]:
                    b = (g, L, off)
            j = prev[j]
            t += 1
        return b

    r = []
    i = 0
    ls = 0
    cur = None
    while i < n:
        g, L, off = cur or best(i)
        cur = None
        if g <= 0:
            add(i)
            i += 1
            continue
        add(i)
        nx = best(i + 1)
        if nx[0] > g + 0:
            i += 1
            cur = nx
            continue
        r.append((d[ls:i], L, off))
        for k in range(i + 1, i + L):
            add(k)
        i += L
        ls = i
    return r, d[ls:]


def emit(r, tail, wide=()):
    """Write the matches as opcodes. A match listed in wide takes the three-byte form."""
    o = bytearray()

    def longn(v):
        while v > 255:
            o.append(0)
            v -= 255
        o.append(v)

    def lits(b, first):
        n = len(b)
        if n == 0:
            return
        if n > 18:
            o.append(0)
            longn(n - 18)
        elif first or n > 3:
            assert n >= 4
            o.append(n - 3)
        o.extend(b)

    seq = [x[0] for x in r] + [tail]
    if seq[0] and len(seq[0]) < 4:
        raise ValueError('short start')
    lits(seq[0], True)
    for k, (x, L, off) in enumerate(r):
        nl = len(seq[k + 1])
        low = nl if nl <= 3 else 0
        if off <= 1023 and L <= 14 and k not in wide:
            o += bytes([((L + 1) << 4) | ((off & 3) << 2) | low, off >> 2])
        else:
            if off <= 0x3FFF:
                if L <= 33:
                    o.append(L + 0x1E)
                else:
                    o.append(0x20)
                    longn(L - 0x21)
                v = off
            else:
                v = off - 0x3FFF
                if L <= 9:
                    o.append(0x10 | (L - 2))
                else:
                    o.append(0x10)
                    longn(L - 9)
            o += bytes([((v & 0x3F) << 2) | low, v >> 6])
        lits(seq[k + 1], False)
    o += b'\x11\0\0'
    return bytes(o)


def compress_to(d, N):
    """The compressed page in exactly N bytes, so nothing after it moves."""
    r, t = parse(d)
    if r and 0 < len(r[0][0]) < 4:  # the first literal run needs four bytes
        x, L, off = r[0]
        k = 4 - len(x)
        r = r[1:] if L - k < 3 else [(d[:4], L - k, off)] + r[1:]
        if L - k < 3:
            r[0] = (d[: len(x) + L] + r[0][0],) + r[0][1:]
    m = len(emit(r, t))
    if m > N:
        return None, m
    while True:
        need = N - len(emit(r, t))
        c = [k for k, (x, L, off) in enumerate(r) if off <= 1023 and L <= 14]
        if need <= len(c):
            s = emit(r, t, set(c[:need]))
            break
        for k in range(len(r)):  # split a long match in two to use up space
            x, L, off = r[k]
            if L >= 6 and off <= 0x3FFF:
                r[k : k + 1] = [(x, L - 3, off), (b'', 3, off)]
                break
        else:
            return None, m
    assert len(s) == N and decompress(s)[0] == d
    return s, m


def crc16(b, c=0xC0C1, T=[]):
    if not T:
        for i in range(256):
            v = i
            for _ in range(8):
                v = (v >> 1) ^ 0xA001 if v & 1 else v >> 1
            T.append(v)
    for x in b:
        c = (c >> 8) ^ T[(c ^ x) & 255]
    return c


class Dwg:
    """Section pages of one AC1032 file, read and rewritten in place."""

    def __init__(s, b):
        s.b = bytearray(b)
        assert b[:6] == b'AC1032', b[:6]
        r = 1
        h = bytearray(b[0x80 : 0x80 + 0x6C])
        for i in range(0x6C):
            r = (r * 0x343FD + 0x269EC3) & 0xFFFFFFFF
            h[i] ^= (r >> 16) & 255
        assert h[:11] == b'AcFssFcAJMB'
        (pmaddr,) = U('<Q', h, 0x54)
        (smid,) = U('<I', h, 0x5C)
        pm = s.system_page(pmaddr + 0x100)
        s.addr = {}
        a = 0x100
        p = 0
        while p + 8 <= len(pm):
            n, z = U('<iI', pm, p)
            p += 8
            if n < 0:
                p += 16
            else:
                s.addr[n] = (a, z)
            a += z
        sm = s.system_page(s.addr[smid][0])
        s.sec = {}
        (nd,) = U('<I', sm, 0)
        p = 0x14
        for _ in range(nd):
            size, pc, mx, _u, comp, _i, enc = U('<QIIIIII', sm, p)
            name = sm[p + 0x20 : p + 0x60].split(b'\0')[0].decode()
            p += 0x60
            pg = []
            for _ in range(pc):
                pg.append(U('<IIQ', sm, p))
                p += 16
            s.sec[name] = dict(size=size, mx=mx, comp=comp, enc=enc, pages=pg)

    def system_page(s, a):
        t, ds, cs, ct, ck = U('<5I', s.b, a)
        d, _ = decompress(s.b[a + 20 : a + 20 + cs])
        return d[:ds]

    def hdr(s, n):
        a, z = s.addr[n]
        m = 0x4164536B ^ a
        return a, z, [x ^ m for x in U('<8I', s.b, a)], m

    def read(s, name):
        S = s.sec[name]
        out = bytearray(S['size'] if S['size'] > 0 else 0)
        for n, cs, st in S['pages']:
            a, z, h, m = s.hdr(n)
            assert h[0] == 0x4163043B and h[2] == cs, (name, h, cs)
            raw = bytes(s.b[a + 32 : a + 32 + cs])
            d = decompress(raw)[0] if S['comp'] == 2 else raw
            if len(out) < st + len(d):
                out += bytes(st + len(d) - len(out))
            out[st : st + len(d)] = d
        return out

    def write(s, name, new):
        S = s.sec[name]
        old = s.read(name)
        assert len(old) == len(new)
        k = 0
        for n, cs, st in S['pages']:
            a, z, h, m = s.hdr(n)
            raw = bytes(s.b[a + 32 : a + 32 + cs])
            L = len(decompress(raw)[0]) if S['comp'] == 2 else cs
            q = bytes(new[st : st + L])
            if q == old[st : st + L]:
                continue
            assert checksum(0, raw) == h[7], 'data checksum rule'

            def hc(h):
                return checksum(h[7], struct.pack('<8I', *h[:6], 0, h[7]))

            assert hc(h) == h[6], 'header checksum rule'
            if S['comp'] == 2:
                c, need = compress_to(q, cs)
                if c is None:
                    raise ValueError(f'page needs {need} of {cs}')
            else:
                c = q
            h[7] = checksum(0, c)
            h[6] = hc(h)
            s.b[a : a + 32] = struct.pack('<8I', *[x ^ m for x in h])
            s.b[a + 32 : a + 32 + cs] = c
            k += 1
        assert s.read(name) == new
        return k

    def objects(s):
        """handle -> offset"""
        H = s.read('AcDb:Handles')
        p = 0
        r = {}
        while True:
            (z,) = struct.unpack_from('>H', H, p)
            if z <= 2:
                break
            e = p + z
            q = p + 2
            hd = of = 0
            while q < e:
                v = sh = 0
                while True:
                    b = H[q]
                    q += 1
                    v |= (b & 127) << sh
                    sh += 7
                    if not b & 128:
                        break
                hd += v
                v = sh = 0
                while True:
                    b = H[q]
                    q += 1
                    if b & 128:
                        v |= (b & 127) << sh
                        sh += 7
                    else:
                        v |= (b & 63) << sh
                        v = -v if b & 64 else v
                        break
                of += v
                r[hd] = of
            p = e + 2
        return r


def span(O, a):
    """object at a -> (data start, end); the CRC sits at end"""
    q = a
    (w,) = U('<H', O, q)
    q += 2
    z = w & 0x7FFF
    if w & 0x8000:
        (w,) = U('<H', O, q)
        q += 2
        z |= w << 15
    while O[q] & 128:
        q += 1
    return q + 1, q + 1 + z


FOLDERS = (
    'public/downloads/markings/cad',
    'public/downloads/signals/cad',
    'public/downloads/cad-tools',
    'public/blocklab/dwg',
    'build-kit',
    'data/reference',
)
# C:\\CAD is the install folder the tool palettes name on purpose.
STORED = re.compile(rb'(?:[A-Za-z]:\\(?!CAD\\)|\\Users\\)[^"<>|\r\n]{3,}', re.I)
WIDE = re.compile(rb'(?:[\x20-\x7e]\0){6,}')


def shifted(b, k):
    """The buffer read from bit k on. DWG text starts at any bit."""
    n = len(b)
    return ((int.from_bytes(b, 'big') << k) & ((1 << (8 * n)) - 1)).to_bytes(n, 'big')


def stored_paths(data):
    drawing, found = Dwg(data), set()
    for name, section in drawing.sec.items():
        if not name or not section['pages'] or section['enc'] == 1:
            continue
        content = bytes(drawing.read(name))
        for k in range(8):
            for run in WIDE.finditer(shifted(content, k)):
                hit = STORED.search(run[0][::2])
                if hit:
                    found.add(hit[0].decode())
    return sorted(found)


def drawings(root='.'):
    for folder in FOLDERS:
        for path in sorted(Path(root, folder).rglob('*')):
            if path.suffix.lower() in ('.dwg', '.dwt'):
                yield str(path), path.read_bytes()
            elif path.suffix.lower() == '.zip':
                with zipfile.ZipFile(path) as archive:
                    for name in archive.namelist():
                        if name.lower().endswith(('.dwg', '.dwt')):
                            yield f'{path}: {name}', archive.read(name)


def neutral(text):
    """Same length: spaces, or the bare file name for an image, which must keep one."""
    name = text.rsplit('\\', 1)[-1]
    if not name.lower().endswith(('.jpg', '.png', '.tif')):
        return ' ' * len(text)
    gap = len(text) - len(name)
    return '.\\' * (gap // 2) + '\\' * (gap % 2) + name


def clean(data, strings):
    drawing, section = Dwg(data), 'AcDb:AcDbObjects'
    old, objects = drawing.read(section), drawing.objects()
    size = len(old)
    for start in objects.values():
        _, end = span(old, start)
        assert crc16(old[start:end]) == U('<H', old, end)[0], 'object checksum'
    bits = int.from_bytes(old, 'big')
    for text in sorted(strings, key=len, reverse=True):
        before, after = text.encode('utf-16le'), neutral(text).encode('utf-16le')
        change = int.from_bytes(before, 'big') ^ int.from_bytes(after, 'big')
        content = bits.to_bytes(size, 'big')
        for k in range(8):
            view = shifted(content, k)
            at = view.find(before)
            while at >= 0:
                bits ^= change << (8 * size - (8 * at + k + 8 * len(before)))
                at = view.find(before, at + len(before))
    new = bytearray(bits.to_bytes(size, 'big'))
    for start in objects.values():
        _, end = span(old, start)
        if new[start:end] != old[start:end]:
            struct.pack_into('<H', new, end, crc16(new[start:end]))
    drawing.write(section, new)
    return bytes(drawing.b)


def main(arguments):
    if arguments[:1] == ['clean'] and len(arguments) > 2:
        path = Path(arguments[1])
        path.write_bytes(clean(path.read_bytes(), arguments[2:]))
        print(path, 'paths left:', stored_paths(path.read_bytes()))
        return 0
    if arguments != ['check']:
        print(__doc__)
        return 2
    files = [(name, data) for name, data in drawings() if data[:6] == b'AC1032']
    with ProcessPoolExecutor() as pool:
        found = list(pool.map(stored_paths, [data for _, data in files], chunksize=8))
    failed = [(name, paths) for (name, _), paths in zip(files, found) if paths]
    for name, paths in failed:
        print(f'FAIL {name}: {len(paths)} stored folder path(s)')
    print(f'{len(files)} drawings checked, {len(failed)} with a stored folder path.')
    return 1 if failed or not files else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
