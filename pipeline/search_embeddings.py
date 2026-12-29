"""Generate section-level semantic embeddings for /search/ during the site build.

Uses the exact ONNX quantized weights and tokenizer of ``Xenova/all-MiniLM-L6-v2``
so embeddings built in Python match ``@huggingface/transformers`` (Transformers.js)
running in the visitor's browser with ``{ dtype: 'q8', pooling: 'mean', normalize: true }``.

Each section vector (384 dims, L2-normalized) is int8-quantized with its per-vector
scale and base64-encoded inside ``public/data/search-embeddings.json`` so the entire
site index stays compact (~2-3 MB uncompressed, ~1.5 MB gzipped) and scores in a few
milliseconds in the browser.
"""
from __future__ import annotations

import argparse
import base64
import hashlib
from html import unescape
import json
import os
from pathlib import Path
import re
import struct
import sys
import tempfile
import urllib.request

import current_catalog as _cc
from municipal_scope import is_active_url
from search_catalog import scope_for

BASE = getattr(_cc, 'BASE', '')
PUBLIC = getattr(_cc, 'PUBLIC', Path('public/data'))

MODEL_ID = 'Xenova/all-MiniLM-L6-v2'
MODEL_DTYPE = 'q8'
DIMS = 384
MAX_LENGTH = 256
EXCERPT_CHARS = 165
EMBED_BODY_CHARS = 650

HF_BASE = f'https://huggingface.co/{MODEL_ID}/resolve/main'
MODEL_FILES = {
    'tokenizer.json': f'{HF_BASE}/tokenizer.json',
    'model_quantized.onnx': f'{HF_BASE}/onnx/model_quantized.onnx',
}
DEFAULT_CACHE_DIR = Path('.embedding-cache') / MODEL_ID.replace('/', '--')
DEFAULT_OUTPUT = PUBLIC / 'search-embeddings.json'

_SCRIPT_STYLE_RE = re.compile(r'<(script|style)\b[^>]*>.*?</\1>', re.I | re.S)
_COMMENT_RE = re.compile(r'<!--.*?-->', re.S)
_HIDDEN_RE = re.compile(r'<[^>]*\bhidden\b[^>]*>.*?</[^>]+>', re.I | re.S)
_TAG_RE = re.compile(r'<[^>]+>')
_MD_LINK_RE = re.compile(r'!?\[([^\]]*)\]\([^)]*\)')
_MD_CODE_RE = re.compile(r'```.*?```', re.S)
_WS_RE = re.compile(r'\s+')
_HEADING_RE = re.compile(
    r'^(?:##\s+(.+?)\s*$|(<h2\b[^>]*>(.*?)</h2>))',
    re.M | re.I,
)
_ID_ATTR_RE = re.compile(r'\bid=["\']([^"\']+)["\']', re.I)
_SLUG_STRIP_RE = re.compile(r'[^\w\s-]', re.U)


def github_slug(text: str, seen: dict[str, int]) -> str:
    """Match Starlight / github-slugger anchor IDs for Markdown H2 headings."""
    plain = clean_inline(text).lower()
    # Remove punctuation/symbols other than spaces, hyphens, word chars (underscores stripped like github-slugger).
    slug = _SLUG_STRIP_RE.sub('', plain).replace('_', '').replace(' ', '-')
    slug = slug.strip('-') or 'section'
    count = seen.get(slug, 0)
    seen[slug] = count + 1
    return slug if count == 0 else f'{slug}-{count}'


def clean_inline(text: str) -> str:
    text = _MD_LINK_RE.sub(r'\1', text)
    text = _TAG_RE.sub(' ', text)
    text = unescape(text)
    text = text.replace('`', '').replace('**', '').replace('__', '')
    return _WS_RE.sub(' ', text).strip()


def clean_body(text: str) -> str:
    text = _SCRIPT_STYLE_RE.sub(' ', text)
    text = _COMMENT_RE.sub(' ', text)
    text = _HIDDEN_RE.sub(' ', text)
    text = _MD_CODE_RE.sub(' ', text)
    text = _MD_LINK_RE.sub(r'\1', text)
    text = _TAG_RE.sub(' ', text)
    text = unescape(text)
    text = re.sub(r'^[#>*|\-]{1,6}\s+', '', text, flags=re.M)
    text = text.replace('|', ' ').replace('`', '').replace('**', '').replace('__', '')
    return _WS_RE.sub(' ', text).strip()


def make_excerpt(text: str, limit: int = EXCERPT_CHARS) -> str:
    if len(text) <= limit:
        return text
    cut = text[:limit].rsplit(' ', 1)[0].rstrip('.,;:–—-')
    return (cut or text[:limit]).strip() + '…'


def parse_frontmatter(raw: str) -> tuple[dict[str, str], str]:
    if not raw.startswith('---'):
        return {}, raw
    parts = raw.split('\n---', 2)
    if len(parts) < 2:
        return {}, raw
    head = parts[0].removeprefix('---').strip()
    body = parts[1].lstrip('\r\n')
    meta: dict[str, str] = {}
    for line in head.splitlines():
        m = re.match(r'^([a-zA-Z0-9_-]+):\s*(.+)$', line)
        if m:
            meta[m.group(1).strip()] = m.group(2).strip().strip('"\'')
    return meta, body


def extract_sections(root: Path) -> list[dict[str, str]]:
    """Extract normalized section records from a Starlight docs tree."""
    sections: list[dict[str, str]] = []
    seen_urls: set[str] = set()

    def push(url: str, title: str, page_title: str, source: str, excerpt: str, text: str) -> None:
        if url in seen_urls or not text.strip():
            return
        seen_urls.add(url)
        sections.append({
            'u': url,
            't': title,
            'p': page_title,
            's': source,
            'x': excerpt,
            'text': text,
        })

    for path in sorted(root.rglob('*')):
        if path.suffix not in ('.md', '.mdx'):
            continue
        slug = path.relative_to(root).with_suffix('').as_posix().removesuffix('/index')
        if slug in ('index', 'search', 'ask'):
            continue
        full_url = f'{BASE}/{slug}/'
        if not is_active_url(full_url):
            continue
        rel_url = f'/{slug}/'
        raw = path.read_text(encoding='utf-8', errors='ignore')
        meta, body = parse_frontmatter(raw)
        if meta.get('pagefind', '').lower() == 'false':
            continue
        page_title = clean_inline(meta.get('title', ''))
        if not page_title:
            continue
        description = clean_inline(meta.get('description', ''))
        source = scope_for(full_url)

        # Individual sign pages share repetitive boilerplate H2s; index each sign as one rich section.
        if slug.startswith('signs/') and slug != 'signs':
            plain = clean_body(body)
            lead = f'{description}. {plain}' if description else plain
            embed_text = f'{page_title} ({source}). {lead[:EMBED_BODY_CHARS]}'.strip()
            push(rel_url, page_title, page_title, source, make_excerpt(lead or page_title), embed_text)
            continue

        matches = list(_HEADING_RE.finditer(body))
        if not matches:
            plain = clean_body(body)
            lead = f'{description}. {plain}' if description and description not in plain[:200] else (plain or description)
            embed_text = f'{page_title} ({source}). {lead[:EMBED_BODY_CHARS]}'.strip()
            push(rel_url, page_title, page_title, source, make_excerpt(lead or page_title), embed_text)
            continue

        # Optional page intro section before the first H2 when it carries real prose.
        intro = clean_body(body[:matches[0].start()])
        if len(intro) >= 40 or (description and len(matches) == 1):
            lead = f'{description}. {intro}' if description and description not in intro[:max(200, len(description))] else (intro or description)
            embed_text = f'{page_title} ({source}). {lead[:EMBED_BODY_CHARS]}'.strip()
            push(rel_url, page_title, page_title, source, make_excerpt(lead or page_title), embed_text)

        slug_counts: dict[str, int] = {}
        for idx, m in enumerate(matches):
            if m.group(1) is not None:
                raw_heading = m.group(1)
                explicit_id = None
            else:
                h2_html = m.group(2) or ''
                raw_heading = m.group(3) or ''
                id_match = _ID_ATTR_RE.search(h2_html)
                explicit_id = id_match.group(1) if id_match else None
            heading = clean_inline(raw_heading)
            if not heading or heading.lower() == 'on this page':
                continue
            anchor = explicit_id or github_slug(heading, slug_counts)
            start = m.end()
            end = matches[idx + 1].start() if idx + 1 < len(matches) else len(body)
            sec_body = clean_body(body[start:end])
            if len(sec_body) < 12 and len(heading) < 8:
                continue
            excerpt = make_excerpt(sec_body or description or heading)
            embed_text = f'{page_title} — {heading} ({source}). {sec_body[:EMBED_BODY_CHARS]}'.strip()
            push(f'{rel_url}#{anchor}', heading, page_title, source, excerpt, embed_text)

    return sections


def corpus_digest(sections: list[dict[str, str]]) -> str:
    h = hashlib.sha256()
    h.update(f'{MODEL_ID}:{MODEL_DTYPE}:{DIMS}\n'.encode())
    for row in sections:
        h.update(row['u'].encode('utf-8'))
        h.update(b'\0')
        h.update(row['text'].encode('utf-8'))
        h.update(b'\n')
    return h.hexdigest()


def ensure_model_files(cache_dir: Path) -> tuple[Path, Path]:
    cache_dir.mkdir(parents=True, exist_ok=True)
    paths: dict[str, Path] = {}
    for filename, url in MODEL_FILES.items():
        dest = cache_dir / filename
        if not dest.is_file() or dest.stat().st_size == 0:
            tmp = dest.with_suffix(dest.suffix + '.part')
            req = urllib.request.Request(url, headers={'User-Agent': 'StreetDesignStudio-search-embeddings/1.0'})
            with urllib.request.urlopen(req, timeout=120) as resp, tmp.open('wb') as out:
                while chunk := resp.read(1 << 16):
                    out.write(chunk)
            if tmp.stat().st_size == 0:
                tmp.unlink(missing_ok=True)
                raise RuntimeError(f'Downloaded empty model artifact: {url}')
            tmp.replace(dest)
        paths[filename] = dest
    return paths['tokenizer.json'], paths['model_quantized.onnx']


def encode_int8_base64(vec) -> tuple[float, str]:
    vals = [float(v) for v in vec]
    max_abs = max((abs(v) for v in vals), default=0.0)
    scale = (max_abs / 127.0) if max_abs > 0.0 else 1.0
    qvals = [max(-127, min(127, int(round(v / scale)))) for v in vals]
    return round(scale, 6), base64.b64encode(struct.pack(f'{len(qvals)}b', *qvals)).decode('ascii')


def embed_texts(texts: list[str], cache_dir: Path, batch_size: int = 64):
    """Compute mean-pooled, L2-normalized 384-d embeddings matching Transformers.js."""
    import numpy as np
    import onnxruntime as ort
    from tokenizers import Tokenizer

    tok_path, model_path = ensure_model_files(cache_dir)
    tokenizer = Tokenizer.from_file(str(tok_path))
    tokenizer.enable_truncation(max_length=MAX_LENGTH)
    tokenizer.enable_padding(pad_id=0, pad_token='[PAD]')

    opts = ort.SessionOptions()
    opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
    session = ort.InferenceSession(str(model_path), sess_options=opts, providers=['CPUExecutionProvider'])
    input_names = {inp.name for inp in session.get_inputs()}

    out = np.empty((len(texts), DIMS), dtype=np.float32)
    for start in range(0, len(texts), batch_size):
        batch = texts[start:start + batch_size]
        encoded = tokenizer.encode_batch(batch)
        input_ids = np.array([e.ids for e in encoded], dtype=np.int64)
        attention_mask = np.array([e.attention_mask for e in encoded], dtype=np.int64)
        feeds = {
            'input_ids': input_ids,
            'attention_mask': attention_mask,
        }
        if 'token_type_ids' in input_names:
            feeds['token_type_ids'] = np.array([e.type_ids for e in encoded], dtype=np.int64)
        hidden = session.run(None, feeds)[0]  # (B, L, D)
        mask = attention_mask[..., None].astype(np.float32)
        denom = np.clip(mask.sum(axis=1), 1e-9, None)
        pooled = (hidden * mask).sum(axis=1) / denom
        norms = np.clip(np.linalg.norm(pooled, axis=1, keepdims=True), 1e-12, None)
        out[start:start + len(batch)] = pooled / norms
    return out


def build(
    root: Path,
    output: Path = DEFAULT_OUTPUT,
    cache_dir: Path = DEFAULT_CACHE_DIR,
    *,
    force: bool = False,
    allow_missing_runtime: bool = False,
    batch_size: int = 64,
) -> dict:
    """Build or verify public/data/search-embeddings.json from the prepared docs tree."""
    sections = extract_sections(root)
    digest = corpus_digest(sections)

    if not force and output.is_file():
        try:
            existing = json.loads(output.read_text(encoding='utf-8'))
            if (
                existing.get('version') == 1
                and existing.get('model') == MODEL_ID
                and existing.get('dims') == DIMS
                and existing.get('digest') == digest
                and existing.get('count') == len(sections)
            ):
                return existing
        except Exception:
            pass

    try:
        import numpy  # noqa: F401
        import onnxruntime  # noqa: F401
        import tokenizers  # noqa: F401
    except ImportError as exc:
        if allow_missing_runtime and output.is_file():
            print(
                f'search_embeddings: {exc.name} not installed; keeping existing {output}',
                file=sys.stderr,
            )
            return json.loads(output.read_text(encoding='utf-8'))
        raise

    vectors = embed_texts([row['text'] for row in sections], cache_dir=cache_dir, batch_size=batch_size)
    packed = []
    for row, vec in zip(sections, vectors):
        scale, b64 = encode_int8_base64(vec)
        packed.append({
            'u': row['u'],
            't': row['t'],
            'p': row['p'],
            's': row['s'],
            'x': row['x'],
            'q': scale,
            'v': b64,
        })

    payload = {
        'version': 1,
        'model': MODEL_ID,
        'dtype': MODEL_DTYPE,
        'dims': DIMS,
        'encoding': 'int8-base64',
        'digest': digest,
        'count': len(packed),
        'sections': packed,
    }
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(payload, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    return payload


def verify_artifact(path: Path) -> tuple[int, int]:
    """Validate structure, quantization scales, and decoded vector dimensions."""
    data = json.loads(path.read_text(encoding='utf-8'))
    assert data.get('version') == 1, 'Unsupported embeddings version'
    assert data.get('model') == MODEL_ID, f'Unexpected model: {data.get("model")}'
    assert data.get('dims') == DIMS, f'Unexpected dims: {data.get("dims")}'
    assert data.get('encoding') == 'int8-base64', f'Unexpected encoding: {data.get("encoding")}'
    sections = data.get('sections')
    assert isinstance(sections, list) and len(sections) == data.get('count') and len(sections) > 0
    seen: set[str] = set()
    for row in sections:
        u = row['u']
        assert isinstance(u, str) and u.startswith('/') and u not in seen, f'Invalid or duplicate URL: {u}'
        seen.add(u)
        assert isinstance(row['t'], str) and row['t']
        assert isinstance(row['p'], str) and row['p']
        assert isinstance(row['s'], str) and row['s']
        assert isinstance(row['q'], (int, float)) and row['q'] > 0
        raw = base64.b64decode(row['v'])
        assert len(raw) == DIMS, f'Expected {DIMS} bytes for {u}, got {len(raw)}'
    return len(sections), path.stat().st_size


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='Generate or validate section embeddings JSON.')
    parser.add_argument('--docs-root', type=Path, default=None,
                        help='Docs directory (defaults to .standards/docs if present, else src/content/docs with BOE restored)')
    parser.add_argument('--output', type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument('--cache-dir', type=Path, default=DEFAULT_CACHE_DIR)
    parser.add_argument('--batch-size', type=int, default=64)
    parser.add_argument('--force', action='store_true')
    parser.add_argument('--check', action='store_true', help='Validate existing output JSON without rebuilding')
    args = parser.parse_args(argv)

    if args.check:
        count, size = verify_artifact(args.output)
        print(f'PASS: {args.output} validated ({count} sections, {size / 1e6:.2f} MB).')
        return 0

    tmp_ctx = None
    docs_root = args.docs_root
    if docs_root is None:
        if Path('.standards/docs').is_dir():
            docs_root = Path('.standards/docs')
        else:
            # Stage src/content/docs + BOE snapshot so standalone runs match full build coverage.
            import shutil
            from boe_snapshot import restore as restore_boe
            tmp_ctx = tempfile.TemporaryDirectory(prefix='sds-embed-docs-')
            docs_root = Path(tmp_ctx.name) / 'docs'
            shutil.copytree(Path('src/content/docs'), docs_root)
            boe_dir = docs_root / 'boe/street-design'
            if len(list(boe_dir.glob('*.md'))) <= 1:
                restore_boe(boe_dir)
    try:
        payload = build(
            docs_root,
            output=args.output,
            cache_dir=args.cache_dir,
            force=args.force,
            batch_size=args.batch_size,
        )
    finally:
        if tmp_ctx is not None:
            tmp_ctx.cleanup()

    count, size = verify_artifact(args.output)
    print(f'Generated {args.output}: {count} sections, {size / 1e6:.2f} MB ({payload["model"]}).')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
