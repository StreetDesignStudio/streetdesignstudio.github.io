// Run from the repository root with Node 22. Guard against the 12x insertion
// error by decoding the source DWGs with the site's own LibreDWG codec.
// This checks unit tags only. Insertion and dynamic grips require AutoCAD.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync, readdirSync} from 'node:fs';
import {convertDrawing} from '../public/cad-codec/engine.js';

const dir = 'public/blocklab/dwg/';
const files = readdirSync(dir).filter(f => /\.dwg$/i.test(f)).sort();
assert.ok(files.length >= 43, 'Expected the BlockLab DWG set, found ' + files.length);

// The original AC1015 master has a feet header but its decoded BLOCK_RECORDs
// have no group 70. Do not interpret an absent tag as explicit unitless (0).
// Limit the disclosure to these exact bytes. Any replacement needs unit tags.
const master = 'DYNBLK-LADOT-ALL.dwg';
const legacyHash = '058747d57973d223c88e7921002ff61de79fc0fcbf59ca999aa2983bec588955';
assert.ok(files.includes(master), 'Missing ' + master);

function check(file, text, hash) {
  const errors = [];
  const legacy = file === master && hash === legacyHash;
  // Only HEADER and TABLES carry these units. Avoid tokenizing millions of
  // unrelated entity coordinates or mistaking BLOCK flags for insertion units.
  const end = text.search(/^ *0\r?\nSECTION\r?\n *2\r?\nBLOCKS\r?$/m);
  const lines = text.slice(0, end < 0 ? undefined : end).split(/\r?\n/);
  const tags = [];
  for (let i = 0; i + 1 < lines.length; i += 2) tags.push([lines[i].trim(), lines[i + 1].trim()]);

  const headers = [];
  let definitions = 0, unknown = 0, unitless = 0;
  for (let i = 0; i < tags.length; i++) {
    const [code, value] = tags[i];
    if (code === '9' && value === '$INSUNITS') {
      headers.push(tags[i + 1]?.[0] === '70' ? tags[i + 1][1] : undefined);
    }
    if (code !== '0' || value !== 'BLOCK_RECORD') continue;
    const names = [], units = [];
    for (let j = i + 1; j < tags.length && tags[j][0] !== '0'; j++) {
      if (tags[j][0] === '2') names.push(tags[j][1]);
      if (tags[j][0] === '70') units.push(tags[j][1]);
    }
    if (names.length !== 1 || !names[0]) {
      errors.push(file + ': missing or ambiguous BLOCK_RECORD name');
      continue;
    }
    const name = names[0];
    // Only layout containers are exempt. Anonymous dynamic blocks (*U...) count.
    if (/^\*(?:Model_Space|Paper_Space\d*)$/i.test(name)) continue;
    definitions++;
    if (legacy && units.length === 0) unknown++;
    else if (units.length !== 1 || !['0', '2'].includes(units[0])) {
      errors.push(file + ': block ' + name + ' units ' + JSON.stringify(units) + ' (expected one feet or unitless tag)');
    } else if (units[0] === '0') unitless++;
  }
  if (headers.length !== 1 || headers[0] !== '2') {
    errors.push(file + ': $INSUNITS ' + JSON.stringify(headers) + ' (expected one feet header)');
  }
  if (!definitions) errors.push(file + ': no non-layout block definitions decoded');
  if (legacy && definitions !== 13) errors.push(file + ': expected 13 legacy definitions');
  return {errors, definitions, unknown, unitless};
}

function selfCheck(text) {
  const sample = 'DYNBLK-BIKE-XEXT';
  const header = /(\$INSUNITS\r?\n *70\r?\n *)2/;
  const record = /(DYNBLK-BIKE-XEXT\r?\n[\s\S]*?)( 70\r?\n *)2\r?\n/;
  const errors = data => check('self-check', data).errors;
  const inch = text.replace(record, (_, prefix, code) => prefix + code + '1\n');
  assert.deepEqual(errors(text), []);
  assert.match(errors(text.replace(header, (_, prefix) => prefix + '1')).join(), /\$INSUNITS/);
  assert.match(errors(text.replace('$INSUNITS', '$MISSING')).join(), /\$INSUNITS/);
  assert.match(errors(inch).join(), /DYNBLK-BIKE-XEXT units \["1"\]/);
  assert.match(errors(inch.replaceAll(sample, '*U15')).join(), /\*U15 units \["1"\]/);
  assert.deepEqual(errors(text.replaceAll(sample, '*U15')), []);
  assert.match(errors(text.replace(record, '$1')).join(), /units \[\]/);
  assert.match(errors(text.replaceAll(sample, '*Paper_Space1')).join(), /no non-layout/);
}

const fetch = globalThis.fetch, log = console.log;
const failures = [];
let total = 0, missing = 0, zero = 0;
assert.ok(files.includes('DYNBLK-BIKE-XEXT.dwg'), 'Missing self-check drawing');
try {
  globalThis.fetch = async url => new Response(readFileSync(new URL(url)));
  console.log = () => {}; // Suppress WASI file tracing during the decode.
  for (const file of files) {
    const bytes = readFileSync(dir + file);
    const hash = createHash('sha256').update(bytes).digest('hex');
    const text = new TextDecoder().decode(await convertDrawing(bytes, false));
    const {errors, definitions, unknown, unitless} = check(file, text, hash);
    failures.push(...errors);
    total += definitions;
    missing += unknown;
    zero += unitless;
    if (file === 'DYNBLK-BIKE-XEXT.dwg') selfCheck(text);
    if (unknown) {
      assert.ok(check(file, text, 'changed').errors.length >= unknown, 'Missing units passed on a changed master');
      console.warn(master + ': ' + unknown + ' legacy definitions lack unit tags. Their units remain unverified.');
    }
  }
} finally {
  console.log = log;
  globalThis.fetch = fetch;
}
assert.deepEqual(failures, [], failures.join('\n'));
console.log('BlockLab DWG units: PASS on', files.length, 'feet headers. Definitions:',
  total - missing - zero, 'feet,', zero, 'unitless,', missing, 'unverified.');
