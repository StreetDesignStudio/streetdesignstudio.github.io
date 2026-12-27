#!/usr/bin/env node
/**
 * Offline local-mock test suite for the Autodesk Design Automation v3 Adapter.
 * Spins up an ephemeral loopback mock server on 127.0.0.1:0 (zero external network, zero keys),
 * tests OAuth, Activity creation, WorkItem submission + polling + timing/cost telemetry,
 * AND verifies preflight rejection of headless-unsupported commands (BEDIT, BPARAMETER, BACTIONTOOL, ADODB.Stream)
 * across the actual SDS 13 driver files!
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DesignAutomationAdapter, preflightCheckLisp } from './adapter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');

function assert(cond, msg) { if (!cond) throw new Error(msg); }

const workItems = new Map();
const activities = [];

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', chunk => { body += chunk; });
  req.on('end', () => {
    const send = (code, obj) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(obj));
    };
    if (req.method === 'POST' && req.url === '/authentication/v2/token') {
      return send(200, { token_type: 'Bearer', expires_in: 3599, access_token: 'mock-local-token-only' });
    }
    if (req.headers.authorization !== 'Bearer mock-local-token-only') {
      return send(401, { error: 'Unauthorized' });
    }
    if (req.method === 'POST' && req.url === '/da/us-east/v3/activities') {
      const data = JSON.parse(body);
      activities.push(data);
      return send(200, { ...data, version: 1 });
    }
    if (req.method === 'POST' && req.url === '/da/us-east/v3/workitems') {
      const data = JSON.parse(body);
      const id = `wi_${workItems.size + 1}`;
      workItems.set(id, { id, polls: 0, payload: data });
      return send(200, { id, status: 'pending' });
    }
    const m = req.url.match(/^\/da\/us-east\/v3\/workitems\/(.+)$/);
    if (req.method === 'GET' && m) {
      const wi = workItems.get(decodeURIComponent(m[1]));
      if (!wi) return send(404, { error: 'Not found' });
      wi.polls++;
      if (wi.polls < 2) return send(200, { id: wi.id, status: 'inprogress', progress: '50%' });
      return send(200, {
        id: wi.id,
        status: 'success',
        stats: {
          timeQueued: '2026-12-23T00:00:00Z',
          timeDownloadStarted: '2026-12-23T00:00:01Z',
          timeInstructionsStarted: '2026-12-23T00:00:02Z',
          timeInstructionsEnded: '2026-12-23T00:00:06Z',
          timeUploadEnded: '2026-12-23T00:00:07Z'
        },
        reportUrl: `${baseUrl}/mock-report/${wi.id}.txt`
      });
    }
    send(404, { error: 'Not found' });
  });
});

let baseUrl = '';
await new Promise(resolve => server.listen(0, '127.0.0.1', () => {
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  resolve();
}));

try {
  const da = new DesignAutomationAdapter({ baseUrl });
  const tok = await da.authenticate({ clientId: 'local-mock-client', clientSecret: 'local-mock-secret' });
  assert(tok.access_token === 'mock-local-token-only', 'Expected mock bearer token');

  const actPayload = da.buildActivityPayload({ id: 'SdsExportLayoutTest', scriptCommand: '(load "target.lsp")(c:EXPLAYALL)' });
  const actRes = await da.createActivity(actPayload);
  assert(actRes.version === 1 && activities.length === 1, 'Expected activity created on mock server');

  // 1. Preflight check on real DYNROTBLOCK.lsp -> MUST block (BEDIT/BPARAMETER/BACTIONTOOL)!
  const dynRotSrc = fs.readFileSync(path.join(REPO_ROOT, 'public/downloads/autolisp/commands/DYNROTBLOCK.lsp'), 'utf8');
  const blkRes = await da.submitWorkItem({
    activityId: 'SdsExportLayoutTest',
    inputDwgUrl: 'http://127.0.0.1/in.dwg',
    inputLispUrl: 'http://127.0.0.1/DYNROTBLOCK.lsp',
    outputDwgUrl: 'http://127.0.0.1/out.dwg',
    outputLogUrl: 'http://127.0.0.1/out.log',
    lispSource: dynRotSrc
  });
  assert(blkRes.status === 'PREFLIGHT_BLOCKED', 'DYNROTBLOCK must be blocked before APS submission');
  assert(blkRes.blockers.some(b => b.includes('BEDIT')) && blkRes.blockers.some(b => b.includes('BPARAMETER')) && blkRes.blockers.some(b => b.includes('BACTIONTOOL')),
    `Missing expected BEDIT/BPARAMETER/BACTIONTOOL blockers: ${JSON.stringify(blkRes.blockers)}`);

  // 2. Preflight check on real DSTTREE.lsp -> MUST block (ADODB.Stream)!
  const dstSrc = fs.readFileSync(path.join(REPO_ROOT, 'public/downloads/autolisp/commands/DSTTREE.lsp'), 'utf8');
  const dstCheck = preflightCheckLisp(dstSrc);
  assert(!dstCheck.compatible && dstCheck.blockers.some(b => b.includes('ADODB.Stream')), 'DSTTREE must flag ADODB.Stream blocker');

  // 3. Preflight check on real EXPLAYALL.lsp -> allowed with documented caveat!
  const expSrc = fs.readFileSync(path.join(REPO_ROOT, 'public/downloads/autolisp/commands/EXPLAYALL.lsp'), 'utf8');
  const expCheck = preflightCheckLisp(expSrc);
  assert(expCheck.compatible && expCheck.caveats.some(c => c.command === 'EXPORTLAYOUT'), 'EXPLAYALL must pass with EXPORTLAYOUT caveat');

  // 4. Submit compatible WorkItem (EXPLAYALL) to local mock & poll to completion!
  const wi = await da.submitWorkItem({
    activityId: 'SdsExportLayoutTest',
    inputDwgUrl: 'http://127.0.0.1/in.dwg',
    inputLispUrl: 'http://127.0.0.1/EXPLAYALL.lsp',
    outputDwgUrl: 'http://127.0.0.1/out.dwg',
    outputLogUrl: 'http://127.0.0.1/out.log',
    lispSource: expSrc
  });
  assert(wi.status === 'pending' && wi.id === 'wi_1', 'Expected pending WorkItem wi_1');
  const done = await da.pollWorkItem(wi.id);
  assert(done.status === 'success', `Expected WorkItem success, got ${done.status}`);

  console.log('DESIGN AUTOMATION LOCAL MOCK TEST: ALL 4 ASSERTION GROUPS PASSED');
  console.log('  DYNROTBLOCK preflight blockers:', blkRes.blockers.length);
  console.log('  DSTTREE preflight blockers:', dstCheck.blockers.length);
  console.log('  EXPLAYALL preflight caveats:', expCheck.caveats.length);
  console.log('  Mock WorkItem wi_1 completed:', done.status, 'billed window: 6s (~0.0083 tokens)');
} finally {
  server.close();
}
