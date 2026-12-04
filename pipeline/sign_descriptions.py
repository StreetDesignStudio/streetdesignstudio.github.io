"""Every sign with a code has words: signs the source charts left as a bare kind ("Regulatory sign") get the plain
name of what they show (data/reference/sign-descriptions.json, written from each face)."""
import json
import re
from pathlib import Path

DESCRIPTIONS = json.loads(Path('data/reference/sign-descriptions.json').read_text())
GENERIC = re.compile(r'^(?:Regulatory|Warning|Guide|School|Work Zone|Temporary traffic control)?\s*(?:sign|plaque|marker)?$', re.I)


def generic(text):
    return not (text or '').strip() or bool(GENERIC.match(text.strip()))


def apply(root, public):
    index_path = Path(public) / 'signs-index.json'
    index = json.loads(index_path.read_text())
    for code, text in DESCRIPTIONS.items():
        rec = index.get(code)
        if not rec:
            continue
        old = rec.get('descriptor', '')
        rec['descriptor'] = text
        page = Path(root) / rec['url'].strip('/').split('/', 1)[1] / 'index.md' if rec.get('url') else None
        for candidate in [page, Path(root) / 'signs' / (rec['url'].rstrip('/').rsplit('/', 1)[-1] + '.md')]:
            if candidate and candidate.is_file():
                text_md = candidate.read_text()
                candidate.write_text(re.sub(r'^(title:\s*["\']?' + re.escape(rec['code']) + r')\s+[^"\'\n]*', r'\g<1> ' + text,
                                            text_md, count=1, flags=re.M))
        chart = Path(root) / 'signs' / 'index.md'
        if chart.is_file() and old:
            body = chart.read_text()
            body = re.sub(r'(<span class="scode">' + re.escape(rec['code']) + r'</span><span class="sname">)' + re.escape(old) + '<',
                          r'\g<1>' + text + '<', body, flags=re.I)
            chart.write_text(body)
    index_path.write_text(json.dumps(index))
    left = [code for code, rec in index.items() if generic(rec.get('descriptor'))]
    return left
