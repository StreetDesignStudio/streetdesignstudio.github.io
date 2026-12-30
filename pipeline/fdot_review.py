"""Compare the indexed Florida sign packages with public FDOT library cards."""
import hashlib
import io
import json
import zipfile
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import urlopen

LIBRARY = 'https://fdot.gov/traffic/trafficservices/sign_library/highway-sign-library'
ROOT = 'https://fdotwww.blob.core.windows.net/sitefinity/docs/default-source/traffic-service/'


def inspect_package(url):
    if not url.startswith(ROOT) or not urlsplit(url).path.lower().endswith('.zip'):
        raise ValueError('Unexpected source')
    with urlopen(url, timeout=10) as response:
        if not response.url.startswith(ROOT):
            raise ValueError('Unexpected redirect')
        data = response.read(16000001)
    if len(data) > 16000000:
        raise ValueError('Review large package separately')
    # Read the archive directory only. Never extract, run or redistribute members.
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        names = [z.filename for z in archive.infolist() if not z.is_dir()]
        assert names and len(names) <= 500
        assert all(not name.startswith('/') and '..' not in name.split('/') for name in names)
    return [hashlib.sha256(data).hexdigest(), len(data), names]


def audit(browser):
    from playwright.sync_api import Error
    from concurrent.futures import ThreadPoolExecutor
    records = json.loads(Path('public/js/florida-sign-packages.json').read_text(encoding='utf8'))
    def check(row):
        url = row[2]
        try:
            result = inspect_package(url)
        except (OSError, ValueError, zipfile.BadZipFile) as exc:
            return ['HELD', type(exc).__name__]
        return result
    with ThreadPoolExecutor(max_workers=3) as workers:
        for index, result in enumerate(workers.map(check, records)):
            print('FDOT_INSPECT', index, json.dumps(result, ensure_ascii=True))
    tab = browser.new_page()
    tab.set_default_timeout(12000)
    cards = {}
    try:
        tab.goto(LIBRARY, wait_until='domcontentloaded', timeout=25000)
        tab.locator('#signLibraryGrid h5').first.wait_for()
        selectors = tab.locator('.category-item:not(.d-none)').evaluate_all(
            'items=>items.map(el=>el.dataset.category)')
        for group in selectors:
            if group == 'Sign Library Listing':
                continue
            menu = tab.locator('.category-item[data-category="'+group+'"]').first
            if not menu.is_visible():
                print('FDOT_CATEGORY_HELD', group)
                continue
            menu.click()
            tab.wait_for_timeout(750)
            seen = set()
            for n in range(1, 61):
                tab.locator('#signLibraryGrid h5').first.wait_for()
                rows = tab.locator('#signLibraryGrid .sign-card').evaluate_all(
                    """items=>items.map(el=>[el.querySelector('h5').innerText.replace(/\\s+/g,' ').trim(),
                       el.querySelector('a[href]')?.href||''])""")
                if not rows or rows[0][1] in seen:
                    break
                seen.add(rows[0][1])
                for name, link in rows:
                    if link.startswith(ROOT) and len(link) < 500 and len(name) < 300:
                        cards[(group,name,link)] = n
                    else:
                        print('FDOT_REVIEW_LINK', group, urlsplit(link).hostname)
                more = tab.locator('#pagination button[aria-label="Go to page '+str(n+1)+'"]')
                if not more.count() or not more.first.is_visible():
                    break
                more.first.click()
                tab.wait_for_timeout(350)
    except Error as exc:
        print('FDOT_LIBRARY_HELD', type(exc).__name__)
    finally:
        tab.close()
    for (group, name, link), n in cards.items():
        print('FDOT_CARD', json.dumps([group, name, link, n], ensure_ascii=True))
    print('FDOT_CARDS', len(cards))
