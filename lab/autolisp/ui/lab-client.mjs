/**
 * Main-thread client managing the AutoLISP Web Worker (with automatic fallback
 * to in-process controller if running from file:// where module workers are blocked).
 * Provides clean async RPC, live prompt callbacks, live debugger hooks, and hard-stop respawn.
 */
export class LabClient {
  constructor({ onPrint = null, onPrompt = null, onGraphics = null, onDebugPaused = null, onWorkerReset = null } = {}) {
    this.onPrint = onPrint;
    this.onPrompt = onPrompt;
    this.onGraphics = onGraphics;
    this.onDebugPaused = onDebugPaused;
    this.onWorkerReset = onWorkerReset;
    this.worker = null;
    this.localController = null;
    this.nextReqId = 1;
    this.pending = new Map();
    this.running = false;
    this._spawn();
  }

  _spawn() {
    if (this.worker) {
      try { this.worker.terminate(); } catch { /* ignore */ }
      this.worker = null;
    }
    this.localController = null;

    if (typeof window !== 'undefined' && window.__SDS_LOCAL_CONTROLLER_FACTORY__) {
      // Standalone single-file HTML mode (works directly from file:// with zero server)
      this.localController = window.__SDS_LOCAL_CONTROLLER_FACTORY__((msg) => this._onMessage(msg));
      return;
    }

    try {
      this.worker = new Worker(new URL('./worker.mjs', import.meta.url), { type: 'module' });
      this.worker.onmessage = (ev) => this._onMessage(ev.data);
      this.worker.onerror = (err) => {
        console.error('Worker error:', err);
        this._rejectAll(new Error(err.message || 'Worker error'));
      };
    } catch {
      // Fallback if module workers aren't permitted (e.g. file:// origin)
      import('./worker.mjs').then(({ createLabWorkerController }) => {
        this.localController = createLabWorkerController((msg) => this._onMessage(msg));
      });
    }
  }

  _onMessage(msg) {
    if (!msg) return;
    if (msg.type === 'PRINT') {
      if (this.onPrint) this.onPrint(msg.text);
      return;
    }
    if (msg.type === 'GRAPHICS') {
      if (this.onGraphics) this.onGraphics(msg.items);
      return;
    }
    if (msg.type === 'PROMPT') {
      if (this.onPrompt) this.onPrompt(msg.id, msg.req, msg.scene);
      return;
    }
    if (msg.type === 'DEBUG_PAUSED') {
      if (this.onDebugPaused) this.onDebugPaused(msg);
      return;
    }
    if (msg.type === 'RESULT') {
      const entry = this.pending.get(msg.reqId);
      if (entry) {
        this.pending.delete(msg.reqId);
        this.running = this.pending.size > 0;
        if (msg.ok) entry.resolve(msg);
        else entry.reject(Object.assign(new Error(msg.error || 'Worker call failed'), msg));
      }
    }
  }

  _rejectAll(err) {
    for (const [id, entry] of this.pending.entries()) {
      this.pending.delete(id);
      entry.reject(err);
    }
    this.running = false;
  }

  _post(msg) {
    if (this.worker) {
      this.worker.postMessage(msg);
    } else if (this.localController) {
      queueMicrotask(() => this.localController.handleMessage(msg));
    }
  }

  call(type, payload = {}) {
    const reqId = this.nextReqId++;
    this.running = true;
    return new Promise((resolve, reject) => {
      this.pending.set(reqId, { resolve, reject });
      this._post({ ...payload, type, reqId });
    });
  }

  replyPrompt(promptId, value) {
    this._post({ type: 'PROMPT_REPLY', id: promptId, value });
  }

  sendDebugCmd(action) {
    this._post({ type: 'DEBUG_CMD', action });
  }

  stop() {
    this._post({ type: 'ABORT' });
    // Immediately release any blocked main-thread callers and hard-respawn worker if it doesn't settle cleanly
    if (this.pending.size > 0) {
      const stillPending = () => this.pending.size > 0;
      setTimeout(() => {
        if (stillPending()) {
          this._rejectAll(new Error('Execution stopped by user'));
          this._spawn();
          if (this.onWorkerReset) this.onWorkerReset();
        }
      }, 150);
    }
  }
}

/**
 * Shared loader for lab/autolisp/data/web-bundle.json (or embedded standalone data).
 */
let _bundlePromise = null;
export function loadLabBundle() {
  if (typeof window !== 'undefined' && window.__SDS_WEB_BUNDLE__) {
    return Promise.resolve(window.__SDS_WEB_BUNDLE__);
  }
  if (!_bundlePromise) {
    _bundlePromise = fetch('./data/web-bundle.json').then(r => {
      if (!r.ok) throw new Error(`Failed to load lab bundle (${r.status})`);
      return r.json();
    });
  }
  return _bundlePromise;
}

/**
 * Resolve illustration URL gracefully (works both under repo root & static deployment).
 */
export function illustrationUrl(entry) {
  if (!entry || !entry.illustration) return null;
  if (typeof window !== 'undefined' && window.__SDS_STANDALONE__) return null;
  // When served from repo root at /lab/autolisp/, illustrations are at /public/cad/autolisp/ill/<CMD>.svg
  const clean = entry.illustration.replace(/^\/+/, '');
  return `../../public/${clean}`;
}
