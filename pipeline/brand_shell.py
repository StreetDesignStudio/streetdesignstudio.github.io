"""Add the SDS product shell to BlockLab without copying its 1.5 MB CAD engine.
Idempotent: called by prepare_reference.py on every Astro build.
"""
from pathlib import Path

def mark_cad_navigation(html):
    """Give each standalone editor's existing CAD navigation a section identity."""
    nav = '<nav class="sds-eco-bar" aria-label="Street Design Studio CAD Tools"'
    return html.replace(nav + '>', nav + ' data-section-identity="CAD workspace">', 1)

def install_blocklab_shell():
    path = Path('public/blocklab/index.html')
    if not path.is_file():
        return
    html = mark_cad_navigation(path.read_text(encoding='utf-8'))
    if 'sds-shell.css' not in html:
        html = html.replace('</head>', '<link rel="stylesheet" href="/blocklab/sds-shell.css?v=20261204" />\n</head>', 1)
    if 'sds-shell.js' not in html:
        html = html.replace('</body>', '<script src="/blocklab/sds-shell.js?v=20261204" defer></script>\n</body>', 1)
    path.write_text(html, encoding='utf-8')


def install_auxiliary_studio_shells():
    """Preserve the original Linetype and CTB engines; add a shared display shell."""
    for route in ('public/cad/linelab/index.html', 'public/cad/ctb/index.html'):
        path = Path(route)
        if not path.is_file():
            continue
        html = mark_cad_navigation(path.read_text(encoding='utf-8'))
        if 'sds-studio-shell.css' not in html:
            html = html.replace('</head>',
                '<link rel="stylesheet" href="/cad/sds-studio-shell.css?v=20261204" />\n</head>', 1)
        if 'sds-studio-shell.js' not in html:
            html = html.replace('</body>',
                '<script src="/cad/sds-studio-shell.js?v=20261204" defer></script>\n</body>', 1)
        path.write_text(html, encoding='utf-8')
