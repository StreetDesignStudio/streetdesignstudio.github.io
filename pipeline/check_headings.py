"""Every page has one title and no heading skips a level: h1, then h2, then h3 under it, never h1 to h3."""
import re
from pathlib import Path

fails, pages = [], 0
for page in Path('dist').rglob('index.html'):
    text = page.read_text(errors='ignore')
    if 'http-equiv="refresh"' in text[:1500]:
        continue
    main = re.search(r'<main.*?</main>', text, re.S)
    if not main:
        continue
    pages += 1
    levels = [int(n) for n in re.findall(r'<h([1-6])[\s>]', main[0])]
    if levels.count(1) != 1:
        fails.append(f'{page}: {levels.count(1)} titles')
    prev = 1
    for level in levels:
        if level > prev + 1:
            fails.append(f'{page}: h{prev} to h{level}')
            break
        prev = level
for line in fails[:20]:
    print(line)
assert not fails, f'{len(fails)} pages with a broken heading order'
print(f'{pages} pages: one title each, no heading skips a level.')
