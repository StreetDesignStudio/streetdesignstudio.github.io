import { readFileSync } from 'node:fs';
import { BASE, getPageNav, sectionHome } from './nav';
import { defineRouteMiddleware, type StarlightRouteData } from '@astrojs/starlight/route-data';

type Entry = StarlightRouteData['sidebar'][number];
type Heading = NonNullable<StarlightRouteData['toc']>['items'][number];
type Page = { label: string; parent: string; headings: Omit<Heading, 'children'>[] };
type Group = Extract<Entry, { type: 'group' }>;
const manual = BASE + '/boe/street-design/';
const directoryNames: Record<string, [string, string, string]> = JSON.parse(
  readFileSync('.standards/section-identity.json', 'utf8'));
const operators: string[][] = JSON.parse(readFileSync('data/reference/transit-guides.json', 'utf8'));
const directories = ['states', 'topics', 'guides', 'map', 'regions', 'signs', 'details', 'markings', 'cad', 'tools'];
const pages: Record<string, Page> = JSON.parse(readFileSync('.standards/boe-navigation.json', 'utf8'));
const children = new Map<string, string[]>();
for (const [url, page] of Object.entries(pages)) {
  const siblings = children.get(page.parent) || [];
  siblings.push(url);
  children.set(page.parent, siblings);
}

const GUIDES = [
  { agency: 'ladot', prefix: 'mpp-531-', label: 'LADOT MPP 531', href: '/ladot/mpp-531/', src: 'MPP 531' },
  { agency: 'ladot', prefix: 'mpp-521-', label: 'LADOT MPP 521', href: '/ladot/mpp-521/', src: 'MPP 521' },
  { agency: 'ladot', prefix: 'red-book-', label: 'LADOT Red Book', href: '/ladot/red-book/', src: 'Red Book' },
  { agency: 'ladot', prefix: 'supp-street-design-guide-', label: 'Supplemental Street Design Guide', href: '/ladot/supplemental-street-design-guide/', src: 'Supp. Street Design Guide' },
  { agency: 'ladot', prefix: 'parking-standards-', label: 'LADOT Parking Standards', href: '/ladot/parking/', src: 'Parking Standards' },
  { agency: 'caltrans', prefix: 'caltrans-std-plans-2026-', label: 'Caltrans 2026 Standard Plans', href: '/caltrans/standard-plans-2026/', src: 'Caltrans Std. Plans 2026' },
  { agency: 'burbank', prefix: '', label: 'Burbank Standard Plans', href: '/burbank/standard-plans/', src: 'Burbank Std. Plans' },
  { agency: 'pasadena', prefix: '', label: 'Pasadena Standard Plans', href: '/pasadena/standard-plans/', src: 'Pasadena Std. Plans' },
];

function sectionLink(label: string, href: string, current: string): Entry {
  return { type: 'link', label, href, isCurrent: current === href, attrs: {}, badge: undefined };
}

function statesGroup(current: string): Group {
  const stateLink = (label: string, href: string): Entry => ({
    type: 'link',
    label,
    href,
    isCurrent: current === href || (href !== BASE + '/states/' && current.startsWith(href)),
    attrs: {},
    badge: undefined,
  });
  return group('States', [
    stateLink('All states', BASE + '/states/'),
    stateLink('California', BASE + '/states/california/'),
    stateLink('Washington', BASE + '/states/washington/'),
    stateLink('Oregon', BASE + '/states/oregon/'),
  ], false);
}

function sections(parent: string, current: string): Entry[] {
  return (children.get(parent) || []).map(href => {
    const label = pages[href].label;
    const nested = sections(href, current);
    if (!nested.length) return sectionLink(label, href, current);
    return { type: 'group', label, badge: undefined, collapsed: true,
      entries: [sectionLink('Section overview', href, current), ...nested] };
  });
}

function group(label: string, entries: Entry[], collapsed = false): Group {
  return { type: 'group', label, entries, collapsed, badge: undefined };
}

function findGroup(entries: Entry[], name: string): Group | undefined {
  for (const entry of entries) {
    if (entry.type !== 'group') continue;
    if (entry.label === name) return entry;
    const child = findGroup(entry.entries, name);
    if (child) return child;
  }
}

// Every part remains reachable from the book index. Show the open chapter's
// siblings in place so the reader can move directly within the current part.
function manualNavigation(tree: Group, current: string, index: string): Group {
  const entries: Entry[] = [sectionLink('Contents', index, current)];
  for (const part of tree.entries) {
    if (part.type !== 'group') continue;
    if (part.entries.some(child => child.type === 'link' && child.href === current)) {
      entries.push(group(part.label, part.entries));
    } else {
      const number = /^Part (\d+)/.exec(part.label)?.[1];
      const first = part.entries.find(child => child.type === 'link');
      if (number) entries.push(sectionLink(part.label, index + '#part-' + number, current));
      else if (first?.type === 'link') entries.push(sectionLink(part.label, first.href, current));
    }
  }
  return group(tree.label, entries);
}

function collection(current: string, route: StarlightRouteData): Group | undefined {
  const id = current.slice(BASE.length + 1).replace(/\/$/, '');
  const [section] = id.split('/');
  const index = sectionHome(section);
  if (section === 'states') {
    return undefined;
  }
  if (current.startsWith(manual)) {
    return group('BOE Street Design Manual', [sectionLink('Manual index', manual, current), ...sections(manual, current)]);
  }
  if (section === 'mutcd' || section === 'ca-mutcd') {
    const edition = findGroup(route.sidebar, section === 'mutcd' ? 'Federal MUTCD 11th Ed. R1' : 'CA MUTCD 2026');
    if (edition) {
      const manualGroup = manualNavigation(edition, current, index);
      const siblings: [string, string][] = section === 'mutcd'
        ? [['California MUTCD 2026', '/ca-mutcd/'], ['Washington MUTCD (WAC 468-95)', '/wa-mutcd/'], ['Oregon MUTCD Supplement', '/or-mutcd/']]
        : [['Washington MUTCD (WAC 468-95)', '/wa-mutcd/'], ['Oregon MUTCD Supplement', '/or-mutcd/'], ['Federal MUTCD', '/mutcd/']];
      return group(manualGroup.label, [...manualGroup.entries, ...siblings.map(([label, href]) => sectionLink(label, BASE + href, current))]);
    }
  }
  if (section === 'wa-mutcd') {
    return group('Washington MUTCD (WAC 468-95)', [
      sectionLink('Overview and adoption', BASE + '/wa-mutcd/', current),
      sectionLink('Part 1 · General', BASE + '/wa-mutcd/#part-1', current),
      sectionLink('Part 2 · Signs', BASE + '/wa-mutcd/#part-2', current),
      sectionLink('Part 3 · Markings', BASE + '/wa-mutcd/#part-3', current),
      sectionLink('Part 4 · Highway Traffic Signals', BASE + '/wa-mutcd/#part-4', current),
      sectionLink('Part 6 · Temporary Traffic Control', BASE + '/wa-mutcd/#part-6', current),
      sectionLink('Part 7 · School Areas', BASE + '/wa-mutcd/#part-7', current),
      sectionLink('Part 9 · Bicycle Facilities', BASE + '/wa-mutcd/#part-9', current),
      sectionLink('Federal MUTCD (Washington view)', BASE + '/mutcd/?state=wa', current),
      sectionLink('Oregon MUTCD Supplement', BASE + '/or-mutcd/', current),
      sectionLink('California MUTCD 2026', BASE + '/ca-mutcd/', current),
    ]);
  }
  if (section === 'or-mutcd') {
    return group('Oregon MUTCD Supplement', [
      sectionLink('Overview and notation', BASE + '/or-mutcd/', current),
      sectionLink('Part 2 · Signs', BASE + '/or-mutcd/#part-2', current),
      sectionLink('Part 3 · Markings', BASE + '/or-mutcd/#part-3', current),
      sectionLink('Part 4 · Highway Traffic Signals', BASE + '/or-mutcd/#part-4', current),
      sectionLink('Part 6 · Temporary Traffic Control', BASE + '/or-mutcd/#part-6', current),
      sectionLink('Part 7 · School Areas', BASE + '/or-mutcd/#part-7', current),
      sectionLink('Part 8 · Grade Crossings', BASE + '/or-mutcd/#part-8', current),
      sectionLink('Part 9 · Bicycle Facilities', BASE + '/or-mutcd/#part-9', current),
      sectionLink('Federal MUTCD (Oregon view)', BASE + '/mutcd/?state=or', current),
      sectionLink('Washington MUTCD (WAC 468-95)', BASE + '/wa-mutcd/', current),
      sectionLink('California MUTCD 2026', BASE + '/ca-mutcd/', current),
    ]);
  }
  // a drawing page sits in the publication that issues it: contents, the neighbouring drawings, the drawing list
  if (section === 'details') {
    const [, agency, slug = ''] = id.split('/');
    const guide = GUIDES.find(g => g.agency === agency && slug.startsWith(g.prefix));
    if (guide && slug) {
      const nav = getPageNav(id);
      const list: Entry[] = [sectionLink(guide.label + ' contents', BASE + guide.href, current)];
      if (nav?.prev) list.push(sectionLink('Previous · ' + nav.prev.label, nav.prev.href, current));
      if (route.entry.data.title) list.push(sectionLink(route.entry.data.title, current, current));
      if (nav?.next) list.push(sectionLink('Next · ' + nav.next.label, nav.next.href, current));
      list.push(sectionLink('All ' + guide.label + ' drawings', `${BASE}/details/?src=${encodeURIComponent(guide.src)}`, current));
      return group(guide.label, list);
    }
  }
  const entries = new Map<string, Entry>();
  const add = (label: string, href: string) => {
    if (!entries.has(href)) entries.set(href, sectionLink(label, href, current));
  };
  const title = directoryNames[section]?.[0];
  if (title) add(title, index);
  if (section === 'signs') {
    add('Sign blocks (DWG)', BASE + '/signs/cad/');
  } else if (section === 'transit') {
    for (const [slug, operator] of operators) add(operator, index + slug + '/');
  } else if (section === 'regions' || section === 'cities') {
    add('Find a municipality on the map', BASE + '/map/');
  }
  const up = getPageNav(id)?.up;
  if (up) add(up.label, up.href);
  if (id && route.entry.data.title) add(route.entry.data.title, current);
  return entries.size ? group(title || 'In this section', [...entries.values()]) : undefined;
}

export const onRequest = defineRouteMiddleware(({ url, locals }) => {
  const current = url.pathname.replace(/\/?$/, '/');
  const route = locals.starlightRoute;
  const local = collection(current, route);
  const states = statesGroup(current);
  const directory = directories
    .filter(key => key !== 'states' && !(local?.entries.some(item => item.type === 'link' && item.href === BASE + '/' + key + '/')))
    .filter(key => Boolean(directoryNames[key]))
    .map(key => sectionLink(directoryNames[key][0], BASE + '/' + key + '/', current));
  route.sidebar = [states, ...(local ? [local] : []), group('Browse standards', directory, Boolean(local))];
  // chapters of the California and federal MUTCD share titles; the browser tab and search results say which book
  const book = current.startsWith(BASE + '/ca-mutcd/') ? 'CA MUTCD' : current.startsWith(BASE + '/mutcd/') ? 'MUTCD' : '';
  if (book) {
    const title = route.head.find(item => item.tag === 'title');
    if (title && typeof title.content === 'string' && !title.content.startsWith(book)) title.content = book + ' ' + title.content;
  }
  if (!current.startsWith(manual)) return;

  const headings = pages[current]?.headings;
  if (!headings?.length || !route.toc) {
    route.toc = undefined;
    return;
  }
  const items: Heading[] = [route.toc.items[0]];
  const parents: Heading[] = [];
  for (const heading of headings) {
    const item = { ...heading, children: [] };
    while (parents.length && parents[parents.length - 1].depth >= item.depth) parents.pop();
    (parents.at(-1)?.children || items).push(item);
    parents.push(item);
  }
  route.toc = { minHeadingLevel: 2, maxHeadingLevel: 6, items };
});
