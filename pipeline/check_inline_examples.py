"""Check every generated inline example against the built site and its destination."""
from collections import Counter
from pathlib import Path
from urllib.parse import unquote, urlsplit
from lxml import html
from current_catalog import BASE, read

dist = Path('dist')
families = Counter()
placements = Counter()
targets = {}
pictures = set()
for file in dist.rglob('*.html'):
    raw = file.read_text()
    if 'class="inline-examples"' not in raw:
        continue
    doc = html.fromstring(raw)
    group = file.relative_to(dist).parts[0]
    families[group] += 1
    for strip in doc.xpath('//div[@class="inline-examples"]'):
        assert strip.getprevious() is not None and strip.getprevious().tag == 'p', file
        assert not strip.xpath('ancestor::nav|ancestor::figure|ancestor::del|ancestor::table'), file
        cards = strip.findall('a')
        assert 1 <= len(cards) <= 3, file
        for card in cards:
            image = card.find('img')
            src = image.get('src')
            assert src.startswith(BASE+'/') and (dist/src[len(BASE)+1:]).is_file(), (file, src)
            assert image.get('loading') == 'lazy' and card.text_content().strip(), file
            url = urlsplit(card.get('href'))
            assert not url.netloc and url.path.startswith(BASE+'/'), card.get('href')
            path = dist/unquote(url.path[len(BASE)+1:])
            if path.is_dir():
                path = path/'index.html'
            assert path.is_file(), (file, path)
            if url.fragment:
                if path not in targets:
                    targets[path] = set(html.parse(str(path)).xpath('//*[@id]/@id'))
                assert unquote(url.fragment) in targets[path], (file, card.get('href'))
            pictures.add(src)
            placements[group] += 1
assert {'mutcd','ca-mutcd','ladot'} <= families.keys(), families
print(f'{sum(placements.values())} inline examples, {len(pictures)} distinct images, {sum(families.values())} illustrated pages')
for group in sorted(families):
    print(f'{group}: {placements[group]} examples on {families[group]} pages')

# Verify publication placement, credits and assets in built HTML. The homepage
# links to these illustrated topics rather than repeating their photo galleries.
from project_photos import PAGES, PHOTOS

for filename, keys in PAGES.items():
    relative = Path(filename).with_suffix('')
    target = dist/relative/'index.html' if relative.name != 'index' else dist/relative.parent/'index.html'
    article = html.parse(str(target))
    for key in keys:
        photo = PHOTOS[key]
        src = BASE+'/figs/projects/'+photo.file+'.webp'
        matches = article.xpath('//figure[a/img[@src=$src] and figcaption/a[@href=$credit]]', src=src, credit=photo.source)
        assert len(matches) == 1, (target, photo.treatment)
        assert matches[0].find('a/img').get('alt') == photo.description, (target,src)
        assert (dist/src[len(BASE)+1:]).is_file(), (target,src)

def verify_homepage(home, dist):
    """Check the search and reference journeys, preserving the photo sources."""
    assert len(home.xpath('//main//h1')) == 1, 'Homepage must have one page title'
    forms = home.xpath('//form[@role="search" and @method="get" and @action=$url]', url=BASE+'/search/')
    assert len(forms) == 1, 'Homepage search must work as a native GET form'
    search = forms[0]
    inputs = search.xpath('.//input[@type="search" and @name="q" and @id]')
    assert len(inputs) == 1, 'Homepage search must submit the query as q'
    assert home.xpath('//label[@for=$id]', id=inputs[0].get('id')), 'Homepage search needs a visible label'
    assert search.xpath('.//button[@type="submit" and @data-open-search]'), 'Full-search hook missing'
    lookup = search.getparent()
    assert 'quick-lookup' in lookup.get('class', '').split() and lookup.get('data-mode') == 'unified'
    assert lookup.xpath('./div[@class="ql-res" and @role="listbox"]'), 'Search suggestion hook missing'
    # Verify the current task-first navigation, not the retired three-card layout.
    # These four links are direct actions, so keep them in the primary task nav.
    journeys = home.xpath('//main//nav[@aria-label="Start a work task"]')
    assert len(journeys) == 1, 'Homepage must have one primary task navigation'
    cards = journeys[0].xpath('./a')
    expected = [
        ('/blocklab/#workspace', 'Work on a drawing'),
        ('/blocklab/', 'Make a CAD block'),
        ('/bulletins/lane-widths/', 'Check a design value'),
        ('/map/', 'Get street data'),
    ]
    actual = [(a.get('href'), ' '.join(a.xpath('./strong')[0].text_content().split())
               if a.xpath('./strong') else '') for a in cards]
    assert actual == [(BASE + href, label) for href, label in expected], actual
    for card in cards:
        assert card.xpath('./em') and card.xpath('./em')[0].text_content().strip(), card.get('href')
        assert not card.xpath('ancestor-or-self::*[@hidden or @aria-hidden="true"]'), card.get('href')
        # A workspace hash may be interpreted by the app rather than a static ID.
        path = dist / urlsplit(card.get('href')).path.removeprefix(BASE).strip('/') / 'index.html'
        assert path.is_file(), ('Homepage task destination missing', path)
    guide_links = home.xpath('//main//section[@aria-labelledby="sds-reference-title"]//a[@href=$url]',
                             url=BASE+'/guides/')
    assert len(guide_links) == 1 and 'Browse design guides' in guide_links[0].text_content(), \
        'Find what governs must offer direct access to the design guides'
    assert not guide_links[0].xpath('ancestor-or-self::*[@hidden or @aria-hidden="true"]')
    assert (dist/'guides/index.html').is_file(), 'Design guides destination missing'
    assert (dist/'search/index.html').is_file(), 'Search destination missing'
    # BlockLab handles #workspace in JavaScript. Check the shipped application
    # surface, since an empty index.html also satisfies a file-existence test.
    blocklab = html.parse(str(dist/'blocklab/index.html'))
    for control in ('//canvas[@id="cv"]', '//*[@id="wsCmdBar"]', '//button[@id="homeTaskBlocks"]'):
        assert blocklab.xpath(control), ('BlockLab task destination missing control', control)
    pickers = home.xpath('//main//form[@method="get" and @action=$url][select[@name="city" and @required and not(@disabled)]]',
                         url=BASE+'/map/')
    assert len(pickers) == 1 and pickers[0].xpath('.//button[@type="submit" and not(@disabled)]'), 'Municipality picker must submit to the map'
    places = read(dist/'api/v2/places.json')
    cities = {place['id'] for place in places if place['kind'] == 'city'}
    options = pickers[0].xpath('./select[@name="city"]//option[normalize-space(@value) and normalize-space(.) and not(@disabled or ancestor::optgroup[@disabled])]/@value')
    assert cities and len(options) == len(cities) and set(options) == cities, 'Municipality choices must match the map place IDs'
    map_page = html.parse(str(dist/'map/index.html'))
    assert map_page.xpath('//*[@data-unified-map]//select[@id="atlas-city"]'), 'Map city control missing'
    for path in ('topics/bikeways/', 'regions/', 'sources/', 'tools/#calculators'):
        assert home.xpath('//main//a[@href=$url]', url=BASE+'/'+path), ('Homepage reference route', path)
        route, _, fragment = path.partition('#')
        target = dist/route/'index.html'
        assert target.is_file(), ('Homepage reference destination missing', path)
        if fragment:
            assert len(html.parse(str(target)).xpath('//*[@id=$id]', id=fragment)) == 1, ('Homepage reference anchor missing or duplicated', path)
    # The original credited figures are checked on every topic/publication above.
    # Keep their existing homepage-size assets available for other previews too.
    for key in ('redondo', 'venice'):
        preview = BASE+'/thumbs/figs/projects/'+PHOTOS[key].file+'.webp'
        assert (dist/preview[len(BASE)+1:]).is_file(), preview


verify_homepage(html.parse(str(dist/'index.html')), dist)
print(f'{len(PHOTOS)} documented regional photos, {sum(map(len,PAGES.values()))} field placements; search-led homepage routes verified')
