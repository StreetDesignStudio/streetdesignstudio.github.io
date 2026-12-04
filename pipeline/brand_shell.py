"""Add the SDS product shell to BlockLab without copying its 1.5 MB CAD engine.
Idempotent: called by prepare_reference.py on every Astro build.
"""
from pathlib import Path

def install_blocklab_shell():
    path = Path('public/blocklab/index.html')
    if not path.is_file():
        return
    html = path.read_text(encoding='utf-8')
    if 'sds-shell.css' not in html:
        html = html.replace('</head>', '<link rel="stylesheet" href="/blocklab/sds-shell.css?v=20261204" />\n</head>', 1)
    if 'sds-shell.js' not in html:
        html = html.replace('</body>', '<script src="/blocklab/sds-shell.js?v=20261204" defer></script>\n</body>', 1)
    path.write_text(html, encoding='utf-8')
