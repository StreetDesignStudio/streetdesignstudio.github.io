// Verify Transformers.js semantic ranking and Pagefind score blending in public/js/search.js.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import vm from 'node:vm';

const root = resolve(import.meta.dirname, '..');
const script = readFileSync(resolve(root, 'public/js/search.js'), 'utf8');

function encodeUnitInt8(vec) {
  let maxAbs = 0;
  for (const v of vec) if (Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
  const scale = maxAbs > 0 ? maxAbs / 127 : 1;
  const bytes = Uint8Array.from(vec, v => {
    const q = Math.max(-127, Math.min(127, Math.round(v / scale)));
    return q < 0 ? q + 256 : q;
  });
  return {q: Number(scale.toFixed(6)), v: Buffer.from(bytes).toString('base64')};
}

function unit(arr) {
  const n = Math.hypot(...arr);
  return arr.map(v => v / n);
}

const dims = 4;
const embeddingsPayload = {
  version: 1,
  model: 'Xenova/all-MiniLM-L6-v2',
  dtype: 'q8',
  dims,
  encoding: 'int8-base64',
  count: 4,
  sections: [
    {
      u: '/bulletins/caltrans-dib-89-02/#buffer-separation',
      t: 'Separated bikeway buffer width',
      p: 'Caltrans DIB 89-02',
      s: 'Caltrans',
      x: 'Class IV separated bikeways use physical vertical separation and minimum buffer width.',
      ...encodeUnitInt8(unit([0.95, 0.20, 0.10, 0.05])),
    },
    {
      u: '/ladot/curb-paint/#where-red-curb-goes',
      t: 'Where red curb goes',
      p: 'Los Angeles curb colors',
      s: 'LADOT',
      x: 'Red curb near driveways and intersections preserves corner sight distance.',
      ...encodeUnitInt8(unit([0.10, 0.95, 0.15, 0.05])),
    },
    {
      u: '/ca-mutcd/2b/#2b04-stop-sign-r1-1',
      t: '2B.04 STOP Sign (R1-1)',
      p: 'CA MUTCD Chapter 2B',
      s: 'CA MUTCD',
      x: 'STOP sign warrants and multi-way stop control applications.',
      ...encodeUnitInt8(unit([0.05, 0.10, 0.95, 0.10])),
    },
    {
      u: '/bulletins/lane-widths/#visual-reference',
      t: 'Visual Reference',
      p: 'Lane width comparison',
      s: 'Guides and references',
      x: 'Lane width cross-section reference.',
      ...encodeUnitInt8(unit([0.70, 0.15, 0.10, 0.65])),
    },
  ],
};

const queryVectors = {
  'protected bike lane vertical buffer': unit([0.96, 0.18, 0.08, 0.05]),
  'curb paint near driveway': unit([0.08, 0.96, 0.12, 0.05]),
};

const modes = {
  caltrans: {roots: ['/caltrans/', '/ca-mutcd/', '/bulletins/caltrans-']},
  ladot: {roots: ['/ladot/', '/details/ladot/']},
};

function createApi(active = '') {
  const inScope = (url, agency = active) =>
    !agency || modes[agency].roots.some(prefix => new URL(url, 'https://catalog.test').pathname.startsWith(prefix));
  let loaderCalls = 0;
  const context = {
    URL,
    URLSearchParams,
    Int8Array,
    Float32Array,
    atob: str => Buffer.from(str, 'base64').toString('binary'),
    location: {origin: 'https://catalog.test', pathname: '/search/', href: 'https://catalog.test/search/'},
    window: {
      SSSAgency: {active, inScope},
      __sdsTransformersLoader: async () => {
        loaderCalls++;
        return {
          env: {},
          pipeline: async (task, model, opts) => {
            assert.equal(task, 'feature-extraction');
            assert.equal(model, 'Xenova/all-MiniLM-L6-v2');
            assert.equal(opts.dtype, 'q8');
            return async (text, runOpts) => {
              assert.equal(runOpts.pooling, 'mean');
              assert.equal(runOpts.normalize, true);
              return {data: Float32Array.from(queryVectors[text] || unit([1, 0, 0, 0]))};
            };
          },
        };
      },
    },
    document: {addEventListener() {}, getElementById() { return null; }},
    fetch: async url => ({
      ok: true,
      json: async () => {
        if (url.includes('search-embeddings')) return embeddingsPayload;
        if (url.includes('retired')) return {codes: {}, source: ''};
        return [];
      },
    }),
  };
  vm.runInNewContext(script, context);
  return {api: context.window.SSSSearch, getLoaderCalls: () => loaderCalls};
}

// 1. Semantic ranking with Transformers.js pipeline + cosine similarity
const {api, getLoaderCalls} = createApi();
const sem = await api.semantic('protected bike lane vertical buffer');
assert.equal(getLoaderCalls(), 1, 'Transformers.js pipeline initializes lazily once');
assert.equal(sem.hits[0].url, '/bulletins/caltrans-dib-89-02/#buffer-separation');
assert.ok(sem.hits[0].semanticScore > 0.99, 'exact matching vector yields near-1.0 cosine');
assert.equal(sem.hits[1].url, '/bulletins/lane-widths/#visual-reference');

// Source and issuer filters stay strictly enforced in semantic search
const ladotOnly = await api.semantic('curb paint near driveway', 'LADOT');
assert.equal(ladotOnly.hits.length, 1);
assert.equal(ladotOnly.hits[0].url, '/ladot/curb-paint/#where-red-curb-goes');

const caltransScoped = await api.semantic('protected bike lane vertical buffer', '', 'caltrans');
assert.ok(caltransScoped.hits.every(h => h.url.startsWith('/bulletins/caltrans-') || h.url.startsWith('/ca-mutcd/')));

// 2. Score blending with Pagefind results
const pagefindItems = [
  // Keyword-heavy Pagefind top hit, but semantically unrelated to bike buffers (STOP sign)
  {url: '/ca-mutcd/2b/#2b04-stop-sign-r1-1', label: '2B.04 STOP Sign · CA MUTCD', tag: 'CA MUTCD', excerpt: 'Keyword hit', pfScore: 10.0},
  // Slightly lower Pagefind score, but very high semantic match (DIB 89-02 buffer)
  {url: '/bulletins/caltrans-dib-89-02/#buffer-separation', label: 'Separated bikeway buffer width · Caltrans DIB 89-02', tag: 'Caltrans', excerpt: 'Class IV buffer', pfScore: 7.5},
];
const blended = api.blendResults(pagefindItems, sem);
assert.equal(
  blended[0].url,
  '/bulletins/caltrans-dib-89-02/#buffer-separation',
  'Combined Pagefind + semantic score promotes semantically aligned result over keyword-only hit',
);
assert.equal(blended[0].matchKind, 'blended');
assert.ok(blended[0].blendedScore > blended[1].blendedScore);
assert.ok(
  blended.some(r => r.url === '/bulletins/lane-widths/#visual-reference' && r.matchKind === 'semantic'),
  'Strong semantic-only section surfaces even when absent from Pagefind hits',
);

console.log('PASS: Transformers.js semantic ranking, scope/issuer filtering, and Pagefind score blending.');
