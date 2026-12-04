"""SIGN MATCH: identify a sign code by matching a photo crop against a set of standard sign face images.

Portable: Python 3.9+, numpy and Pillow. No training: add a face image to the reference folder and it can be matched.
Optional: with onnxruntime installed and model/signnet_embed.onnx beside this file, a sign network trained on LA street
photos adds a learned similarity (much better on real photo crops). Without it, hand-built features are used alone.

    python sign_match.py build  REF_DIR  index.npz [--map codes.json]   # once per reference set
    python sign_match.py match  index.npz  crop.jpg [crop2.png ...] [-k 5]
    python sign_match.py selftest REF_DIR                               # accuracy on distorted copies of the references

In code:
    from sign_match import SignIndex
    idx = SignIndex.build('public/signs')         # or SignIndex.load('index.npz')
    idx.match(Image.open('crop.jpg'), k=3)        # [{'code': 'R1-1', 'score': 0.93, 'margin': 0.21, 'sure': True}, ...]

Reference set: one image per face (PNG, JPG, WebP; SVG if cairosvg or rsvg-convert is present). The code is the file name
(R1-1.png, W11-2.svg, "R3-17__Sheet_1_of_2.svg" -> R3-17) unless --map gives {file stem: code}.
Input crops: a tight box around one sign face from any photo (street-level, dashcam, plan sheet); a little background is fine.

How it matches: each image is trimmed to the sign, squared, and described by
  1. colour layout: share of each MUTCD sign colour (red, orange, yellow, fluorescent yellow-green, green, blue, brown,
     white, black) over the whole face and in a 3x3 grid, which separates series (regulatory, warning, guide, school);
  2. shape and legend: gradient-orientation histograms on a 6x6 grid of the grey face, which separates codes in a series;
  3. outline: the sign's silhouette (octagon, diamond, rectangle, pentagon, circle) and aspect ratio.
  4. (optional) the trained network's 1,280-number embedding of the crop.
References are stored with photo-like variants (blur, tilt, crop, lighting), and a crop takes the best-scoring variant of
each code. 'sure' is True when the score and the lead over the next code both pass thresholds tuned by selftest.
Faces that differ only in a small word or number (speed values, R7 parking times) need OCR on top of this.
"""
import io, json, os, re, subprocess, sys
import numpy as np
from PIL import Image, ImageFilter, ImageOps, ImageEnhance

N = 64                                       # working size of the squared face
# MUTCD sign colours in RGB (approximate printed/retroreflective values)
PALETTE = {'red': (190, 30, 45), 'orange': (240, 110, 30), 'yellow': (250, 200, 20), 'fyg': (200, 230, 30),
           'green': (0, 120, 70), 'blue': (0, 70, 150), 'brown': (110, 60, 30), 'white': (245, 245, 245), 'black': (20, 20, 20)}
PAL = np.array(list(PALETTE.values()), float)
SURE = {'features': (0.80, 0.04), 'network': (0.65, 0.04)}   # (score, lead) for 'sure'; tuned on selftest and 61 LA photo crops
W = [1.0, 0.6, 0.4, 3.0]                     # weights: colour, gradients, outline, layout template


# ---------- image prep ----------
def load(path):
    if path.lower().endswith('.svg'):
        try:
            import cairosvg
            return Image.open(io.BytesIO(cairosvg.svg2png(url=path, output_width=256))).convert('RGBA')
        except ImportError:
            png = subprocess.run(['rsvg-convert', '-w', '256', path], capture_output=True, check=True).stdout
            return Image.open(io.BytesIO(png)).convert('RGBA')
    return Image.open(path).convert('RGBA')

def flatten(im, bg=(128, 128, 128)):
    """transparent areas become neutral grey, so references and photo crops share a background"""
    im = im.convert('RGBA'); base = Image.new('RGBA', im.size, bg + (255,)); base.alpha_composite(im)
    return base.convert('RGB')

def trim(im):
    """crop to the sign: drop margins that match the border colour"""
    a = np.asarray(im).astype(int); edge = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
    bg = np.median(edge, axis=0); d = np.abs(a - bg).sum(axis=2) > 60
    ys, xs = np.where(d)
    if len(xs) < 20: return im
    x0, x1, y0, y1 = np.percentile(xs, 1), np.percentile(xs, 99), np.percentile(ys, 1), np.percentile(ys, 99)
    if (x1 - x0) * (y1 - y0) < 0.2 * a.shape[0] * a.shape[1]: return im
    return im.crop((int(x0), int(y0), int(x1) + 1, int(y1) + 1))

def square(im):
    w, h = im.size; s = max(w, h); out = Image.new('RGB', (s, s), (128, 128, 128))
    out.paste(im, ((s - w) // 2, (s - h) // 2)); return out.resize((N, N), Image.BILINEAR), w / h


# ---------- description ----------
def colour_share(a):
    """per pixel nearest MUTCD colour (chroma-aware, so shaded white stays white), -> label image"""
    f = a.reshape(-1, 3).astype(float)
    lum = f.mean(1, keepdims=True) + 1; chroma = f / lum          # brightness-free colour
    pal_l = PAL.mean(1, keepdims=True) + 1; pal_c = PAL / pal_l
    dc = ((chroma[:, None, :] - pal_c[None]) ** 2).sum(2)
    dl = ((np.log(lum) - np.log(pal_l.T)) ** 2)
    lab = np.argmin(dc * 4 + dl * 0.6, axis=1)
    grey = (np.abs(f - f.mean(1, keepdims=True)).max(1) < 22) & (np.abs(f.mean(1) - 128) < 14)
    lab[grey] = -1                                                   # background padding
    return lab.reshape(a.shape[:2])

def describe(im):
    im = flatten(im) if im.mode in ('RGBA', 'LA', 'P') else im.convert('RGB')
    sq, ratio = square(trim(im)); a = np.asarray(sq)
    lab = colour_share(a); K = len(PAL)
    def hist(l): h = np.bincount(l[l >= 0], minlength=K).astype(float); return h / max(1, h.sum())
    col = [hist(lab)] + [hist(lab[i * N // 3:(i + 1) * N // 3, j * N // 3:(j + 1) * N // 3]) for i in range(3) for j in range(3)]
    col = np.concatenate(col)
    g = np.asarray(sq.convert('L').filter(ImageFilter.GaussianBlur(0.8)), float)
    gx, gy = np.zeros_like(g), np.zeros_like(g); gx[:, 1:-1] = g[:, 2:] - g[:, :-2]; gy[1:-1] = g[2:] - g[:-2]
    mag, ang = np.hypot(gx, gy), (np.arctan2(gy, gx) % np.pi) / np.pi * 8
    hog = []
    c = N // 6
    for i in range(6):
        for j in range(6):
            m, b = mag[i * c:(i + 1) * c, j * c:(j + 1) * c].ravel(), ang[i * c:(i + 1) * c, j * c:(j + 1) * c].ravel().astype(int) % 8
            h = np.bincount(b, weights=m, minlength=8); hog.append(h / (np.linalg.norm(h) + 1e-6))
    hog = np.concatenate(hog)
    sil = (lab >= 0).astype(float); sil = np.asarray(Image.fromarray((sil * 255).astype(np.uint8)).resize((12, 12), Image.BILINEAR), float).ravel() / 255
    shape = np.concatenate([sil, [np.log(ratio)] * 6])
    t = np.asarray(sq.convert('L').resize((16, 16), Image.BOX), float).ravel(); t = (t - t.mean()) / (t.std() + 1e-6)   # layout template
    v = np.concatenate([col / np.linalg.norm(col) * W[0], hog / np.linalg.norm(hog) * W[1], shape / (np.linalg.norm(shape) + 1e-6) * W[2], t / np.linalg.norm(t) * W[3]])
    return (v / np.linalg.norm(v)).astype(np.float32)

BACKS = [(150, 180, 215), (120, 125, 130), (70, 95, 60), (190, 175, 150), (90, 80, 75), (210, 210, 205), (40, 45, 50)]

def variants(im, n=6, seed=0):
    """photo-like copies of a reference face: set on street backgrounds (sky, foliage, walls), tilted, loosely boxed,
    shrunk to crop size, relit and blurred"""
    rng = np.random.default_rng(seed); im = im.convert('RGBA'); out = [flatten(im)]
    for _ in range(n):
        w, h = im.size; pad = rng.uniform(0.0, 0.12)
        W, H = int(w * (1 + 2 * pad)), int(h * (1 + 2 * pad))
        c = np.array(BACKS[rng.integers(len(BACKS))], float)
        bg = np.clip(c + rng.normal(0, 18, (H // 8 + 1, W // 8 + 1, 1)) + rng.normal(0, 8, (H // 8 + 1, W // 8 + 1, 3)), 0, 255)
        bg = Image.fromarray(bg.astype(np.uint8)).resize((W, H), Image.BILINEAR).convert('RGBA')
        d = 0.07
        quad = [rng.uniform(-d, d) * w, rng.uniform(-d, d) * h, rng.uniform(-d, d) * w, h + rng.uniform(-d, d) * h,
                w + rng.uniform(-d, d) * w, h + rng.uniform(-d, d) * h, w + rng.uniform(-d, d) * w, rng.uniform(-d, d) * h]
        face = im.transform((w, h), Image.QUAD, quad, Image.BILINEAR)
        bg.alpha_composite(face, (int(w * pad), int(h * pad))); x = bg.convert('RGB')
        x = ImageEnhance.Brightness(x).enhance(rng.uniform(0.55, 1.25))
        x = ImageEnhance.Color(x).enhance(rng.uniform(0.6, 1.2))
        x = ImageEnhance.Contrast(x).enhance(rng.uniform(0.7, 1.1))
        f = rng.uniform(0.12, 0.4); x = x.resize((max(10, int(W * f)), max(10, int(H * f))), Image.BILINEAR)
        x = x.filter(ImageFilter.GaussianBlur(rng.uniform(0, 0.9)))
        out.append(x)
    return out


# ---------- optional learned embedding ----------
MODEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'model', 'signnet_embed.onnx')
NET_WEIGHT = 0.7                             # share of the learned similarity when the network is available
_sess = None
def net():
    global _sess
    if _sess is None:
        try:
            import onnxruntime as ort
            _sess = ort.InferenceSession(MODEL, providers=['CPUExecutionProvider']) if os.path.exists(MODEL) else False
        except ImportError: _sess = False
    return _sess or None

def embed(ims):
    """L2-normalised network embeddings for a list of PIL images (None if the network is unavailable)"""
    s = net()
    if not s: return None
    M, SD = np.array([0.485, 0.456, 0.406], np.float32), np.array([0.229, 0.224, 0.225], np.float32)
    def prep(im):
        im = flatten(im) if im.mode != 'RGB' else im; w, h = im.size; q = max(w, h)
        c = Image.new('RGB', (q, q), (128, 128, 128)); c.paste(im, ((q - w) // 2, (q - h) // 2))
        x = np.asarray(c.resize((112, 112), Image.BOX), np.float32) / 255; return ((x - M) / SD).transpose(2, 0, 1)
    out = []
    for i in range(0, len(ims), 128):
        out.append(s.run([s.get_outputs()[1].name], {'x': np.stack([prep(x) for x in ims[i:i + 128]])})[0])
    e = np.concatenate(out); return (e / (np.linalg.norm(e, axis=1, keepdims=True) + 1e-6)).astype(np.float32)


# ---------- index ----------
def code_of(path):
    stem = os.path.splitext(os.path.basename(path))[0]
    return re.split(r'__', stem)[0]

class SignIndex:
    def __init__(self, vecs, codes, emb=None):
        self.vecs, self.codes, self.emb = vecs, np.array(codes), emb
        self.uniq = sorted(set(codes))

    @classmethod
    def build(cls, ref_dir, code_map=None, n_variants=6, log=print):
        vecs, codes, ims, files = [], [], [], sorted(f for f in os.listdir(ref_dir) if re.search(r'\.(png|jpe?g|webp|svg)$', f, re.I))
        for i, f in enumerate(files):
            stem = os.path.splitext(f)[0]
            code = (code_map or {}).get(stem) or code_of(f)
            try: im = load(os.path.join(ref_dir, f))
            except Exception as e: log(f'skip {f}: {e}'); continue
            for v in variants(im, n_variants, seed=i):
                vecs.append(describe(v)); codes.append(code); ims.append(v)
            if log and i % 200 == 0: log(f'{i}/{len(files)}')
        return cls(np.stack(vecs), codes, embed(ims))

    def save(self, path):
        extra = {'emb': self.emb} if self.emb is not None else {}
        np.savez_compressed(path, vecs=self.vecs, codes=self.codes, **extra)

    @classmethod
    def load(cls, path):
        z = np.load(path, allow_pickle=False); return cls(z['vecs'], list(z['codes']), z['emb'] if 'emb' in z else None)

    def match(self, image, k=5, allowed=None):
        """image: PIL image or path. allowed: optional set of codes to choose from (e.g. one series)."""
        if isinstance(image, str): image = load(image)
        e = None
        q = describe(image); s = self.vecs @ q
        e = embed([image]) if self.emb is not None else None
        if e is not None: s = NET_WEIGHT * (self.emb @ e[0]) + (1 - NET_WEIGHT) * s
        best = {}
        for code, sc in zip(self.codes, s):
            if allowed and code not in allowed: continue
            if sc > best.get(code, -1): best[code] = float(sc)
        top = sorted(best.items(), key=lambda x: -x[1])[:k + 1]
        out = []; th, tm = SURE['network' if e is not None else 'features']
        for i, (c, sc) in enumerate(top[:k]):
            nxt = top[i + 1][1] if i + 1 < len(top) else 0
            m = sc - nxt
            out.append({'code': c, 'score': round(sc, 4), 'margin': round(m, 4), 'sure': i == 0 and sc >= th and m >= tm})
        return out


def selftest(ref_dir, n=300, seed=7):
    """build from the references, then match fresh distorted copies the index never saw"""
    idx = SignIndex.build(ref_dir, log=None)
    files = sorted(f for f in os.listdir(ref_dir) if re.search(r'\.(png|jpe?g|webp|svg)$', f, re.I))
    rng = np.random.default_rng(seed); pick = rng.choice(len(files), min(n, len(files)), replace=False)
    top1 = top3 = sure = sure_ok = 0
    for j, i in enumerate(pick):
        f = files[i]; im = variants(load(os.path.join(ref_dir, f)), 1, seed=10_000 + j)[1]
        r = idx.match(im, 3); want = code_of(f)
        top1 += r[0]['code'] == want; top3 += any(x['code'] == want for x in r)
        if r[0]['sure']: sure += 1; sure_ok += r[0]['code'] == want
    n = len(pick)
    print(f'{n} distorted faces vs {len(idx.uniq)} codes: top-1 {top1 / n:.0%}, top-3 {top3 / n:.0%}, '
          f'sure {sure / n:.0%} of crops at {sure_ok / max(1, sure):.0%} correct')


if __name__ == '__main__':
    a = sys.argv[1:]
    if not a or a[0] not in ('build', 'match', 'selftest'): print(__doc__); sys.exit(1)
    if a[0] == 'build':
        cm = json.load(open(a[a.index('--map') + 1])) if '--map' in a else None
        SignIndex.build(a[1], cm).save(a[2]); print('saved', a[2])
    elif a[0] == 'match':
        k = int(a[a.index('-k') + 1]) if '-k' in a else 5
        idx = SignIndex.load(a[1])
        for p in [x for x in a[2:] if not x.startswith('-') and not x.isdigit()]:
            print(p, json.dumps(idx.match(p, k)))
    else:
        selftest(a[1])
