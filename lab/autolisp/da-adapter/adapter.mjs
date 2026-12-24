/**
 * Autodesk Platform Services (APS) Design Automation API v3 Adapter for AutoCAD.
 * Builds spec-compliant OAuth2, AppBundle, Activity, and WorkItem payloads,
 * enforces preflight checks for commands unsupported in headless accoreconsole.exe
 * (BEDIT, BPARAMETER, BACTIONTOOL, ADODB.Stream), and executes against a configurable
 * baseUrl (tested locally against test-mock.mjs — NEVER requires keys or live signup).
 */

export const HEADLESS_BLOCKED_COMMANDS = new Set([
  'BEDIT', '-BEDIT', 'BPARAMETER', 'BACTIONTOOL', 'BSAVE', 'BCLOSE', '-BVSTATE', 'BVSHOW', 'BVHIDE'
]);

export const HEADLESS_CAVEAT_COMMANDS = {
  EXPORTLAYOUT: 'Requires active Paper Space layout tab (CTAB != Model, FILEDIA=0); blocks crossing viewport clip boundaries flatten to anonymous blocks and attributes become plain text.'
};

export function preflightCheckLisp(source) {
  const src = String(source || '');
  const blockers = [];
  const caveats = [];
  for (const cmd of HEADLESS_BLOCKED_COMMANDS) {
    const rx = new RegExp(`["'](?:[._]*)${cmd.replace('-', '\\-')}["']`, 'i');
    if (rx.test(src)) blockers.push(`COMMAND:${cmd} (interactive Block Editor unsupported in headless accoreconsole.exe)`);
  }
  if (/ADODB\.Stream/i.test(src)) {
    blockers.push('COM:ADODB.Stream (Windows ADO COM object unavailable in sandboxed APS cloud worker)');
  }
  for (const [cmd, note] of Object.entries(HEADLESS_CAVEAT_COMMANDS)) {
    const rx = new RegExp(`["'](?:[._]*)${cmd}["']`, 'i');
    if (rx.test(src)) caveats.push({ command: cmd, note });
  }
  return {
    compatible: blockers.length === 0,
    blockers,
    caveats
  };
}

export class DesignAutomationAdapter {
  constructor({ baseUrl, engine = 'Autodesk.AutoCAD+25_0', nickname = 'sds_lab' } = {}) {
    if (!baseUrl) throw new Error('DesignAutomationAdapter requires baseUrl (use local mock URL for offline testing)');
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.engine = engine;
    this.nickname = nickname;
    this.token = null;
  }

  async authenticate({ clientId, clientSecret, scope = 'code:all data:read data:write' }) {
    const res = await fetch(`${this.baseUrl}/authentication/v2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: clientId,
        client_secret: clientSecret,
        scope
      })
    });
    if (!res.ok) throw new Error(`OAuth failed: HTTP ${res.status}`);
    const json = await res.json();
    this.token = json.access_token;
    return json;
  }

  _headers() {
    if (!this.token) throw new Error('Not authenticated');
    return {
      Authorization: `Bearer ${this.token}`,
      'Content-Type': 'application/json'
    };
  }

  buildActivityPayload({ id = 'SdsAutoLispRun', scriptCommand = '(load "target.lsp")' } = {}) {
    return {
      id,
      commandLine: [`$(engine.path)\\accoreconsole.exe /i "$(args[inputDwg].path)" /s "$(settings[script].path)"`],
      parameters: {
        inputDwg: { verb: 'get', description: 'Input DWG drawing', required: true, localName: 'input.dwg' },
        inputLisp: { verb: 'get', description: 'AutoLISP routine', required: true, localName: 'target.lsp' },
        outputDwg: { verb: 'put', description: 'Output DWG drawing', localName: 'output.dwg', required: false },
        outputLog: { verb: 'put', description: 'Execution transcript', localName: 'result.log', required: false }
      },
      engine: this.engine,
      settings: {
        script: `${scriptCommand}\n_.SAVEAS 2018 output.dwg\n`
      },
      description: 'Run SDS AutoLISP test script in headless accoreconsole.exe'
    };
  }

  async createActivity(payload) {
    const res = await fetch(`${this.baseUrl}/da/us-east/v3/activities`, {
      method: 'POST',
      headers: this._headers(),
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`createActivity failed: HTTP ${res.status}`);
    return res.json();
  }

  async submitWorkItem({ activityId, inputDwgUrl, inputLispUrl, outputDwgUrl, outputLogUrl, lispSource = null }) {
    if (lispSource !== null) {
      const check = preflightCheckLisp(lispSource);
      if (!check.compatible) {
        return {
          status: 'PREFLIGHT_BLOCKED',
          blockers: check.blockers,
          caveats: check.caveats
        };
      }
    }
    const payload = {
      activityId: `${this.nickname}.${activityId}+prod`,
      arguments: {
        inputDwg: { url: inputDwgUrl },
        inputLisp: { url: inputLispUrl },
        outputDwg: { url: outputDwgUrl, verb: 'put' },
        outputLog: { url: outputLogUrl, verb: 'put' }
      }
    };
    const res = await fetch(`${this.baseUrl}/da/us-east/v3/workitems`, {
      method: 'POST',
      headers: this._headers(),
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error(`submitWorkItem failed: HTTP ${res.status}`);
    return res.json();
  }

  async pollWorkItem(workItemId, { maxPolls = 10, intervalMs = 20 } = {}) {
    for (let i = 0; i < maxPolls; i++) {
      const res = await fetch(`${this.baseUrl}/da/us-east/v3/workitems/${encodeURIComponent(workItemId)}`, {
        headers: this._headers()
      });
      if (!res.ok) throw new Error(`pollWorkItem failed: HTTP ${res.status}`);
      const json = await res.json();
      if (['success', 'failedInstructions', 'failedDownload', 'failedUpload', 'cancelled'].includes(json.status)) {
        return json;
      }
      await new Promise(r => setTimeout(r, intervalMs));
    }
    throw new Error(`WorkItem ${workItemId} timed out after ${maxPolls} polls`);
  }
}
