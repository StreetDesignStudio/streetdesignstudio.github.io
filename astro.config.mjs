// @ts-check
import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
execFileSync('python3', ['pipeline/prepare_reference.py'], { stdio: 'inherit' });
import { createHash } from 'node:crypto';
const scriptVersion = name => createHash('sha256').update(fs.readFileSync('public/js/'+name+'.js')).digest('hex').slice(0,12);
const assetVersion = rel => createHash('sha256').update(fs.readFileSync('public/'+rel)).digest('hex').slice(0,12);

const chapters = JSON.parse(fs.readFileSync('./data/ca-mutcd/chapters.json', 'utf8'));
const fedChapters = JSON.parse(fs.readFileSync('./data/mutcd/chapters.json', 'utf8'));
const PARTS = {
  '1': 'Part 1 · General', '2': 'Part 2 · Signs', '3': 'Part 3 · Markings',
  '4': 'Part 4 · Highway Traffic Signals', '5': 'Part 5 · Automated Vehicles',
  '6': 'Part 6 · Temporary Traffic Control', '7': 'Part 7 · School Areas',
  '8': 'Part 8 · Railroad and LRT Grade Crossings', '9': 'Part 9 · Bicycle Facilities',
  'A': 'Appendices',
};
const groups = (list, dir) => Object.entries(PARTS).map(([k, label]) => ({
  label,
  collapsed: true,
  items: list
    .filter((c) => c.code[0] === k)
    .map((c) => ({ label: `${c.code} ${c.title}`, link: `/${dir}/${c.code.toLowerCase()}/` })),
})).filter((g) => g.items.length);
const caParts = groups(chapters, 'ca-mutcd');
const fedParts = groups(fedChapters, 'mutcd');
const topicDefs = JSON.parse(fs.readFileSync('./data/topics.json', 'utf8'));
const flatTopics = topicDefs.flatMap((g) => g.topics.map((t) => ({ label: t.name, link: `/topics/${t.slug}/` })));
const ladotCfg = JSON.parse(fs.readFileSync('./pipeline/config/ladot.json', 'utf8'));
const guideCfg = JSON.parse(fs.readFileSync('./pipeline/config/guides.json', 'utf8'));
const guideDocs = guideCfg.map((c) => ({ label: c.short, link: `/${c.slug}/` }));
const refCards = JSON.parse(fs.readFileSync('./data/refcards.json', 'utf8')).map((g) => ({ label: g.short, link: `/guides/${g.slug}/` }));
const agencyCfg = JSON.parse(fs.readFileSync('./pipeline/config/agencies.json', 'utf8'));
const AGENCY_LABELS = {
  'caltrans/standard-plans-2026': 'Caltrans 2026 Standard Plans (current)',
  'burbank/standard-plans': 'Burbank Standard Plans (BT series)',
  'pasadena/standard-plans': 'Pasadena Standard Plans (S-700 series)',
};
const cityAgencyDocs = [
  { label: 'All LA County cities', link: '/cities/' },
  ...['burbank','culver-city','gardena','glendora','long-beach','palmdale','pasadena','santa-monica','torrance','west-hollywood']
    .map(key => ({ label: key.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' '), link: `/${key}/standard-plans/` })),
];
const ladotDocs = ladotCfg.map(doc => ({ label: doc.short, link: `/${doc.slug}/` }));

export default defineConfig({
  site: 'https://streetdesignstudio.github.io',
  trailingSlash: 'always',
  redirects: Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync('.standards/redirects.json','utf8'))).map(([from, to]) => [from, ''+to])),
  integrations: [
    { name: 'article-citations', hooks: { 'astro:build:done': ({ dir }) => {
      execFileSync('python3', ['pipeline/link_citations.py', decodeURIComponent(dir.pathname)], { stdio: 'inherit' });
      execFileSync('python3', ['pipeline/optimize_reader_media.py', decodeURIComponent(dir.pathname)], { stdio: 'inherit' });
      // Fail the build if current lane figures lose their governing article context.
      execFileSync('python3', ['pipeline/lane_placement_qa.py', decodeURIComponent(dir.pathname)], { stdio: 'inherit' });
      execFileSync('python3', ['pipeline/sign_library.py', decodeURIComponent(dir.pathname)], { stdio: 'inherit' });
    } } },
    starlight({
      title: 'Street Design Studio',
      logo: { src: './src/assets/logo.svg', alt: '' },
      favicon: '/favicon.svg',
      description: 'West Coast transportation design standards hub (California, Washington, Oregon). Browse by state, municipality, issuing agency, guide, design topic or drawing number.',
      customCss: [
        '@fontsource/albert-sans/400.css',
        '@fontsource/albert-sans/500.css',
        '@fontsource/albert-sans/600.css',
        '@fontsource/albert-sans/700.css',
        '@fontsource/albert-sans/400-italic.css',
        '@fontsource/albert-sans/700-italic.css',
        './src/styles/site.css',
        './src/styles/atlas.css',
        './src/styles/browse.css',
        './src/styles/reading.css',
        './src/styles/shell.css',
        './src/styles/density.css',
        './src/styles/studio.css',
        './src/styles/agency-cards.css',
        './src/styles/illustrations.css',
        './src/styles/sds-2026.css',
      ],
      lastUpdated: false,
      components: {
        Header: './src/components/Header.astro',
        PageTitle: './src/components/PageTitle.astro',
        Pagination: './src/components/Pagination.astro',
        ThemeProvider: './src/components/ThemeProvider.astro',
        ThemeSelect: './src/components/ThemeSelect.astro',
      },
      head: [
        { tag: 'script', attrs: { src: '/js/library.js?v=4' } },
        { tag: 'link', attrs: { rel: 'stylesheet', href: '/css/state-pages.css?v=' + assetVersion('css/state-pages.css') } },
        { tag: 'link', attrs: { rel: 'icon', href: '/favicon.ico', sizes: '32x32' } },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' } },
        { tag: 'link', attrs: { rel: 'manifest', href: '/site.webmanifest' } },
        { tag: 'meta', attrs: { name: 'theme-color', content: '#00574A' } },
        { tag: 'meta', attrs: { property: 'og:site_name', content: 'Street Design Studio' } },
        { tag: 'script', attrs: { src: '/js/jurisdiction.js?v=' + scriptVersion('jurisdiction'), defer: true } },
        { tag: 'script', attrs: { src: '/js/search.js?v=' + scriptVersion('search'), defer: true } },
        { tag: 'script', attrs: { src: '/js/site.js?v=' + scriptVersion('site'), defer: true } },
        { tag: 'script', attrs: { src: '/js/reference-tools.js?v=' + scriptVersion('reference-tools'), defer: true } },
        { tag: 'script', attrs: { src: '/js/sheets.js?v=' + scriptVersion('sheets'), defer: true } },
        { tag: 'script', attrs: { src: '/js/recent-pages.js?v=' + scriptVersion('recent-pages'), defer: true } },
        { tag: 'script', attrs: { src: '/js/reader-size.js?v=' + scriptVersion('reader-size'), defer: true } },
        { tag: 'script', attrs: { src: '/js/sliders.js?v=' + scriptVersion('sliders'), defer: true } },
        { tag: 'script', attrs: { src: '/js/page-tools.js?v=' + scriptVersion('page-tools'), defer: true } },
        { tag: 'script', attrs: { src: '/js/calculations.js?v=' + scriptVersion('calculations'), defer: true } },
        { tag: 'script', attrs: { src: '/js/panel.js?v=' + scriptVersion('panel'), defer: true } },
        { tag: 'script', attrs: { src: '/js/illustrations.js?v=' + scriptVersion('illustrations'), defer: true } },
        { tag: 'script', attrs: { src: '/js/state-pages.js?v=' + scriptVersion('state-pages'), defer: true } },
        { tag: 'script', attrs: { src: '/js/mutcd-state.js?v=' + scriptVersion('mutcd-state') } },
      ],
      routeMiddleware: './src/lib/boe-navigation.ts',
      pagination: true,
      tableOfContents: { minHeadingLevel: 2, maxHeadingLevel: 2 },
      sidebar: [
        { label: 'States', collapsed: false, items: [
          { label: 'All states', link: '/states/' },
          { label: 'California', link: '/states/california/' },
          { label: 'Washington', link: '/states/washington/' },
          { label: 'Oregon', link: '/states/oregon/' },
        ] },
        { label: 'Find', items: [
          { label: 'Search all standards', link: '/search/' },
          { label: 'Drawings and details', link: '/details/' },
          { label: 'Signs', link: '/signs/' },
          { label: 'Pavement markings', link: '/markings/' },
          { label: 'Keyword index', link: '/keywords/' },
          { label: 'Which standard governs', link: '/bulletins/standards-status/' },
        ] },
        { label: 'CAD Tools', collapsed: false, items: [
          { label: 'CAD Tools Portal', link: '/cad/' },
          { label: 'BlockLab (Dynamic Blocks)', link: '/blocklab/' },
          { label: 'CAD Workspace', link: '/blocklab/#workspace' },
          { label: 'LineLab (.LIN Studio)', link: '/cad/linelab/' },
          { label: 'CTB Plot Style Studio', link: '/cad/ctb/' },
          { label: 'Sign blocks', link: '/signs/cad/' },
          { label: 'Pavement marking blocks', link: '/markings/cad/' },
          { label: 'Signal & survey blocks', link: '/signals/cad/' },
          { label: 'AutoLISP commands', link: '/cad/autolisp/' },
          { label: 'Setup files (CTB/DWT/LIN)', link: '/cad/#setup' },
        ] },
        { label: 'Topics', collapsed: true, items: [
          { label: 'All topics', link: '/topics/' },
          ...flatTopics,
        ] },
        { label: 'Tools', collapsed: true, items: [
          { label: 'All tools', link: '/tools/' },
          { label: 'Lane width comparison', link: '/bulletins/lane-widths/' },
          { label: 'Bikeway comparison', link: '/bulletins/bikeway-design-comparison/' },
          { label: 'LADOT curb paint', link: '/ladot/curb-paint/' },
          { label: 'Sign legend from plan sheets', link: '/signs/?import=1' },
          { label: 'Street map', link: '/map/' },
          { label: 'Map sources and downloads', link: '/map/data/' },
          { label: 'Concept geometry export', link: '/map/concept/' },
        ] },
        { label: 'Agencies', collapsed: true, items: [
          { label: 'Agencies by county', link: '/regions/' },
          { label: 'Caltrans', link: '/regions/caltrans/' },
          { label: 'FHWA', link: '/regions/fhwa/' },
          { label: 'U.S. Access Board', link: '/regions/u-s-access-board/' },
          { label: 'LADOT', collapsed: true, items: [
            { label: 'LADOT home', link: '/regions/ladot/' },
            ...ladotDocs,
          ] },
          { label: 'LA BOE', collapsed: true, items: [
            { label: 'LA BOE home', link: '/regions/la-boe/' },
            { label: 'Street Design Manual', link: '/boe/street-design/' },
          ] },
          { label: 'LA County cities', collapsed: true, items: cityAgencyDocs },
          { label: 'Transit agencies', link: '/transit/' },
        ] },
        { label: 'Manuals and bulletins', collapsed: true, items: [
          { label: 'CA MUTCD 2026', collapsed: true, items: [{ label: 'Overview', link: '/ca-mutcd/' }, ...caParts, { label: 'LA28 Supplement (GRN)', link: '/caltrans/la28-supplement/' }] },
          { label: 'Washington MUTCD (WAC 468-95)', link: '/wa-mutcd/' },
          { label: 'Oregon MUTCD Supplement', link: '/or-mutcd/' },
          { label: 'Caltrans 2026 Standard Plans', link: '/caltrans/standard-plans-2026/' },
          { label: 'Federal MUTCD 11th Ed. R1', collapsed: true, items: [{ label: 'Overview', link: '/mutcd/' }, ...fedParts] },
          { label: 'Bulletins and policy memos', collapsed: true, items: [
            { label: 'All bulletins and memos', link: '/bulletins/' },
            { label: 'Caltrans HDM Ch. 1000 Bikeways', link: '/bulletins/caltrans-hdm-ch1000/' },
            { label: 'Caltrans DIB 94 Complete Streets', link: '/bulletins/caltrans-dib-94/' },
            { label: 'Caltrans DIB 89-02 Class IV', link: '/bulletins/caltrans-dib-89-02/' },
            { label: 'Caltrans DIB 82-06 Accessibility', link: '/bulletins/caltrans-dib-82-06/' },
            { label: 'Caltrans DIB 79-04 (2R/3R)', link: '/bulletins/caltrans-dib-79-04/' },
            { label: 'Caltrans DIB 81-03 (CAPM)', link: '/bulletins/caltrans-dib-81-03/' },
            { label: 'Caltrans DIB 90 (DDI)', link: '/bulletins/caltrans-dib-90/' },
            { label: 'Caltrans DIB 92 (SPI)', link: '/bulletins/caltrans-dib-92/' },
            { label: 'Caltrans DIB 93 (evacuation routes)', link: '/bulletins/caltrans-dib-93/' },
            { label: 'LADOT lane reconfiguration (2023)', link: '/bulletins/ladot-lane-reconfiguration-2023/' },
            { label: 'LADOT bikeway marking (2022)', link: '/bulletins/ladot-bikeway-marking-2022/' },
            { label: 'LADOT leading pedestrian interval', link: '/bulletins/ladot-lpi-2021/' },
            { label: 'LADOT exclusive pedestrian phase', link: '/bulletins/ladot-exclusive-ped-phase-2017/' },
            { label: 'LADOT accessible parking zones', link: '/bulletins/ladot-accessible-parking-2017/' },
            { label: 'LADOT S&S plan review checklist', link: '/bulletins/ladot-ss-plan-checklist-2022/' },
            { label: 'PROWAG (ADA right-of-way)', link: '/bulletins/prowag-2023/' },
            { label: 'CBC 11B accessible parking', link: '/bulletins/ca-accessible-parking-2026/' },
          ] },
          { label: 'National design guides', collapsed: true, items: [
            { label: 'All guides', link: '/guides/' },
            ...refCards,
            ...guideDocs,
          ] },
        ] },
        { label: 'About', collapsed: true, items: [
          { label: 'Sources and versions', link: '/sources/' },
          { label: 'How to use this site', link: '/guide/' },
        ] },
      ],
    }),
  ],
});
