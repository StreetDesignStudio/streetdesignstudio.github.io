"""Run every pull request check with one command, locally or in Actions.

    python3 pipeline/pr_checks.py --setup     # once per machine: install the pinned tools
    python3 pipeline/pr_checks.py             # all checks
    python3 pipeline/pr_checks.py safeguards  # only the checks that also run on main

Every check runs even when one fails, so one run lists everything to fix.
"""
from concurrent.futures import ThreadPoolExecutor
import glob
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

PY = sys.executable
TOOLS = Path(os.environ.get('RUNNER_TEMP') or Path(tempfile.gettempdir())) / 'sds-playwright'
SETUP = [
    [PY, '-m', 'pip', 'install', '-q', 'Pillow', 'lxml', 'svgelements==1.9.6'],
    ['npm', 'install', '--prefix', str(TOOLS), '--no-audit', '--no-fund', '--ignore-scripts', 'playwright-core@1.62.1'],
]
SAFEGUARDS = [
    ['node', 'pipeline/phase123.cjs', '--ci'],
    ['node', 'pipeline/test_phase123.cjs'],
    ['node', 'pipeline/test_sign_export_review.mjs'],
    [PY, '-m', 'unittest', *(f'pipeline/test_{name}.py' for name in (
        'targeted_publish', 'pages_snapshot', 'mutcd_arrows', 'illustration_layout', 'lane_placement_qa',
        'search_embeddings', 'tool_palettes', 'block_catalog', 'pr_checks', 'drawing_fingerprints',
        'state_mutcd', 'state_parity', 'state_pages', 'texas_sheet_review'))],
    [PY, '-m', 'unittest', 'pipeline.test_blocklab_legacy_assets'],
    [PY, 'pipeline/test_cmdecho_hardening.py'],
    [PY, 'pipeline/test_blkmrg_hardening.py'],
    [PY, 'pipeline/test_vbuf.py'],
    [PY, '-m', 'unittest', 'pipeline.test_autolisp_catalog_ui.CatalogStructure'],
    [PY, 'pipeline/test_sds_autolisp_runtime.py'],
    [PY, 'pipeline/test_lisp_library.py'],
    [PY, 'pipeline/dwg_paths.py', 'check'],
    [PY, 'pipeline/test_sign_face_release.py'],
    [PY, 'pipeline/test_sign_fonts.py'],
]
STATIC = [
    *(['node', '--check', path] for pattern in ('public/js/*.js', 'public/js/atlas/*.js', 'public/js/map/*.js')
      for path in sorted(glob.glob(pattern))),
    *(['node', '--check', f'public/blocklab/catalog-{name}.js'] for name in ('runtime', 'vectors', 'workspace')),
    *(['node', f'pipeline/test_{name}.mjs'] for name in (
        'palette_pack', 'blocklab_dwg_units', 'search_tasks', 'ladot_search', 'search_semantic', 'ladot_type_b')),
    *([PY, f'pipeline/test_{name}.py'] for name in (
        'ladot_type_b', 'municipal_scope', 'family_plots_exact', 'svg_sign_faces', 'caltrans_sign_faces')),
    [PY, '-m', 'py_compile', *(f'pipeline/{name}.py' for name in (
        'search_embeddings', 'test_search_embeddings', 'blocklab_design_vectors', 'blocklab_catalog',
        'blocklab_legacy_assets', 'test_blocklab_catalog_parity', 'test_blocklab_catalog_parity_browser',
        'test_catalog_vector_previews_browser', 'extract_state_mutcd', 'inject_state_mutcd',
        'crop_oregon_mutcd_figures', 'test_state_mutcd', 'state_parity'))],
]
# One at a time: these drive Chrome and have page timeouts.
BROWSER = [['node', f'pipeline/test_{name}.mjs'] for name in ('lisp_kits', 'sign_editor', 'sign_project', 'west', 'library_shell', 'pdf_preview', 'state_mutcd_browser')]


def run(command):
    started = time.monotonic()
    env = dict(os.environ, PYTHONPATH='pipeline',
               PLAYWRIGHT_MODULE=os.environ.get('PLAYWRIGHT_MODULE') or str(TOOLS / 'node_modules/playwright-core/index.mjs'),
               CHROME_BIN=os.environ.get('CHROME_BIN') or shutil.which('google-chrome') or shutil.which('chromium') or '')
    result = subprocess.run(command, env=env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    return command, result.returncode, result.stdout, time.monotonic() - started


def label(command):
    return ' '.join(['python3' if part == PY else part for part in command])


def run_all(parallel, serial=()):
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(run, parallel))
    results += [run(command) for command in serial]
    failed = [item for item in results if item[1]]
    for command, _, output, seconds in failed:
        print(f'::group::FAIL {label(command)} ({seconds:.0f}s)\n{output}\n::endgroup::')
    print(f'{len(results) - len(failed)} of {len(results)} checks passed.')
    for command, *_ in failed:
        print(f'::error::Failed: {label(command)}')
    return 1 if failed else 0


def main(arguments):
    os.chdir(Path(__file__).resolve().parents[1])
    if '--setup' in arguments:
        for command in SETUP:
            subprocess.run(command, check=True)
        return 0
    if 'safeguards' in arguments:
        return run_all(SAFEGUARDS)
    return run_all(SAFEGUARDS + STATIC, BROWSER)


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
