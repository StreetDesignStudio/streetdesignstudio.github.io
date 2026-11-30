# SIGN MATCH

Identify a sign code from a photo crop by matching it against a set of standard sign face images. Portable snippet for later integration into this site (sign search by photo, checking inventory reads, plan sheet takeoffs). Not wired into the site build yet.

## FILES
| File | What it is |
|---|---|
| `sign_match.py` | The matcher: build an index from a folder of sign faces, then match crops. Python 3.9+, numpy, Pillow. |
| `model/signnet_embed.onnx` | Optional. Sign network trained on LA street photos (FP Sign Inventory, El Sereno and Culver City labels), with its embedding layer exposed. Used when `onnxruntime` is installed. |

## USE
```bash
pip install numpy pillow onnxruntime          # onnxruntime optional
python sign_match.py build public/signs index.npz      # this site's faces: code = file name (R3-17__Sheet_1_of_2.svg -> R3-17)
python sign_match.py match index.npz crop.jpg -k 3
python sign_match.py selftest public/signs
```
```python
from sign_match import SignIndex
idx = SignIndex.build('public/signs')          # or SignIndex.load('index.npz')
idx.match('crop.jpg', k=3)                     # [{'code': 'R3-4', 'score': 0.81, 'margin': 0.15, 'sure': True}, ...]
idx.match(img, allowed={'R1-1', 'R1-2'})       # limit to a series or to codes in use
```
SVG faces need `cairosvg` or `rsvg-convert`. A `--map codes.json` ({file stem: code}) overrides file-name codes.

## HOW IT WORKS
Each face is trimmed, squared and described by its MUTCD colour layout, gradient shape, outline and a small layout template, plus the network embedding when available. References are stored with photo-like copies (street backgrounds, tilt, loose box, small size, lighting, blur), and a crop takes the best copy of each code. `sure` marks a top match whose score and lead over the next code pass the tuned thresholds.

## TESTED (2026-11-30, 735 faces from `public/signs`)
| Test | Top 1 | Top 3 | Sure |
|---|---|---|---|
| Distorted copies of the faces, features only | 77% | 87% | 49% of crops, 96% right |
| 61 Mapillary crops in LA (15 to 140 px), with network | 66% | 70% | 56% of crops, 94% right |

Most photo misses are sibling codes (R2-1 vs R2-2P, R3-1 vs R3-1e) or crops under 30 px. Signs that differ only in a word or number (speed values, parking times) need OCR on top. Restricting `allowed` to codes in use raises accuracy.

## INTEGRATION NOTES
- Reference set: `public/signs/*.svg` (one face per code). The FP Sign Inventory repo (drzkid96/fp-sign-inventory) adds 83 faces this site lacks (D and M series, deleted CA codes) in `assets/signs/extra.json` and its PNGs.
- A browser version needs the features ported to JS and the model run with onnxruntime-web; the index (about 30 MB with embeddings for 735 codes) should be built in CI, not committed.
