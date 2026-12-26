/**
 * Visual LISP Reactor System (vlr-*) per Autodesk AutoLISP/Visual LISP Reference.
 * Supports editor, command, xref, dwg, object, acdb, sysvar, docmanager, lisp,
 * mouse, toolbar, linker, deepclone, insert, wblock, undo, window, and misc reactors.
 * Plain ES module, zero DOM or Node dependencies.
 */
import {
  NIL, T_SYM, sym, makeInt, makeStr, cons, arrayToList, listToArray,
  isNil, isTruthy, LispError
} from './types.mjs';

const REACTOR_CONSTRUCTORS = [
  ['VLR-COMMAND-REACTOR', ':VLR-COMMAND-REACTOR', false],
  ['VLR-XREF-REACTOR', ':VLR-XREF-REACTOR', false],
  ['VLR-DWG-REACTOR', ':VLR-DWG-REACTOR', false],
  ['VLR-DXF-REACTOR', ':VLR-DXF-REACTOR', false],
  ['VLR-EDITOR-REACTOR', ':VLR-EDITOR-REACTOR', false],
  ['VLR-OBJECT-REACTOR', ':VLR-OBJECT-REACTOR', true],
  ['VLR-ACDB-REACTOR', ':VLR-ACDB-REACTOR', false],
  ['VLR-SYSVAR-REACTOR', ':VLR-SYSVAR-REACTOR', false],
  ['VLR-DOCMANAGER-REACTOR', ':VLR-DOCMANAGER-REACTOR', false],
  ['VLR-LISP-REACTOR', ':VLR-LISP-REACTOR', false],
  ['VLR-MOUSE-REACTOR', ':VLR-MOUSE-REACTOR', false],
  ['VLR-TOOLBAR-REACTOR', ':VLR-TOOLBAR-REACTOR', false],
  ['VLR-LINKER-REACTOR', ':VLR-LINKER-REACTOR', false],
  ['VLR-DEEPCLONE-REACTOR', ':VLR-DEEPCLONE-REACTOR', false],
  ['VLR-INSERT-REACTOR', ':VLR-INSERT-REACTOR', false],
  ['VLR-WBLOCK-REACTOR', ':VLR-WBLOCK-REACTOR', false],
  ['VLR-MISCELLANEOUS-REACTOR', ':VLR-MISCELLANEOUS-REACTOR', false],
  ['VLR-UNDO-REACTOR', ':VLR-UNDO-REACTOR', false],
  ['VLR-WINDOW-REACTOR', ':VLR-WINDOW-REACTOR', false]
];

function makeReactor(session, typeKeyword, data, callbacks, owners = []) {
  if (!session.reactors) session.reactors = [];
  const id = (session._nextReactorId = (session._nextReactorId || 0) + 1);
  const cbPairs = [];
  if (callbacks && callbacks.tag === 'CONS') {
    for (const pair of listToArray(callbacks)) {
      if (pair && pair.tag === 'CONS' && pair.car?.tag === 'SYM') {
        cbPairs.push([pair.car.name.toUpperCase(), pair.cdr]);
      }
    }
  }
  const obj = {
    tag: 'VLA-OBJECT',
    kind: 'VLR-REACTOR',
    ref: id,
    reactorType: typeKeyword.toUpperCase(),
    data: data ?? NIL,
    callbacks: cbPairs,
    owners: [...owners],
    enabled: true,
    persistent: false
  };
  session.reactors.push(obj);
  return obj;
}

function assertReactor(v, fnName) {
  if (!v || v.tag !== 'VLA-OBJECT' || v.kind !== 'VLR-REACTOR') {
    throw new LispError(`${fnName}: bad argument type: VLR-Object-p: ${v?.tag || v}`);
  }
  return v;
}

export function registerReactorBuiltins(env, session) {
  const def = (name, fn) => env.set(name.toUpperCase(), { tag: 'SUBR', name: name.toUpperCase(), fn });
  if (!session.reactors) session.reactors = [];

  // Bind official Visual LISP :VLR-* reactor-type and event keywords to themselves
  for (const [, kwType] of REACTOR_CONSTRUCTORS) {
    env.set(kwType.toUpperCase(), sym(kwType.toUpperCase()));
  }
  for (const evKw of [
    ':VLR-COMMANDWILLSTART', ':VLR-COMMANDENDED', ':VLR-COMMANDCANCELLED', ':VLR-COMMANDFAILED',
    ':VLR-BEGINATTACH', ':VLR-ENDATTACH', ':VLR-BEGINRELOAD', ':VLR-ENDRELOAD', ':VLR-BEGINUNLOAD', ':VLR-ENDUNLOAD',
    ':VLR-BEGINSAVE', ':VLR-SAVECOMPLETE', ':VLR-BEGINCLOSE', ':VLR-BEGINREADDXF', ':VLR-DXFINCOMPLETE', ':VLR-BEGINWRITEDXF', ':VLR-DXFOUTCOMPLETE', ':VLR-MODIFIED', ':VLR-ERASED', ':VLR-COPIED',
    ':VLR-UNERASED', ':VLR-SYSVARWILLCHANGE', ':VLR-SYSVARCHANGED', ':VLR-OBJECTCLOSED', ':VLR-OPENEDFORMODIFY',
    ':VLR-OBJECTAPPENDED', ':VLR-OBJECTMODIFIED', ':VLR-OBJECTERASED', ':VLR-OBJECTUNERASED', ':VLR-OBJECTREAPPENDED'
  ]) {
    env.set(evKw, sym(evKw));
  }

  for (const [fnName, kwType, hasOwners] of REACTOR_CONSTRUCTORS) {
    def(fnName, (args) => {
      if (hasOwners) {
        const owners = args[0] && args[0].tag === 'CONS' ? listToArray(args[0]) : [];
        return makeReactor(session, kwType, args[1] ?? NIL, args[2] ?? NIL, owners);
      }
      return makeReactor(session, kwType, args[0] ?? NIL, args[1] ?? NIL, []);
    });
  }

  def('VLR-REACTOR', ([typeArg, data, callbacks]) => {
    const kw = typeArg?.tag === 'SYM' ? typeArg.name.toUpperCase() : ':VLR-EDITOR-REACTOR';
    return makeReactor(session, kw, data ?? NIL, callbacks ?? NIL, []);
  });

  def('VLR-ADD', ([r]) => {
    const rec = assertReactor(r, 'vlr-add');
    rec.enabled = true;
    if (!session.reactors.includes(rec)) session.reactors.push(rec);
    return rec;
  });

  def('VLR-REMOVE', ([r]) => {
    const rec = assertReactor(r, 'vlr-remove');
    rec.enabled = false;
    return rec;
  });

  def('VLR-REMOVE-ALL', ([typeArg]) => {
    const filterType = typeArg && typeArg.tag === 'SYM' ? typeArg.name.toUpperCase() : null;
    for (const r of session.reactors) {
      if (!filterType || r.reactorType === filterType) r.enabled = false;
    }
    return NIL;
  });

  def('VLR-ADDED-P', ([r]) => {
    const rec = assertReactor(r, 'vlr-added-p');
    return rec.enabled ? T_SYM : NIL;
  });

  def('VLR-TYPE', ([r]) => {
    const rec = assertReactor(r, 'vlr-type');
    return sym(rec.reactorType);
  });

  def('VLR-TYPES', () => arrayToList(REACTOR_CONSTRUCTORS.map(([, kw]) => sym(kw))));

  def('VLR-DATA', ([r]) => assertReactor(r, 'vlr-data').data ?? NIL);
  def('VLR-DATA-SET', ([r, v]) => {
    const rec = assertReactor(r, 'vlr-data-set');
    rec.data = v ?? NIL;
    return rec.data;
  });

  def('VLR-REACTIONS', ([r]) => {
    const rec = assertReactor(r, 'vlr-reactions');
    return arrayToList(rec.callbacks.map(([ev, fn]) => cons(sym(ev), fn)));
  });

  def('VLR-REACTION-SET', ([r, evSym, fnVal]) => {
    const rec = assertReactor(r, 'vlr-reaction-set');
    const ev = evSym?.tag === 'SYM' ? evSym.name.toUpperCase() : String(evSym || '').toUpperCase();
    const hit = rec.callbacks.find(p => p[0] === ev);
    if (hit) hit[1] = fnVal ?? NIL;
    else rec.callbacks.push([ev, fnVal ?? NIL]);
    return fnVal ?? NIL;
  });

  def('VLR-REACTION-NAMES', ([typeArg]) => {
    const kw = typeArg?.tag === 'SYM' ? typeArg.name.toUpperCase() : '';
    const byType = {
      ':VLR-COMMAND-REACTOR': [':VLR-COMMANDWILLSTART', ':VLR-COMMANDENDED', ':VLR-COMMANDCANCELLED', ':VLR-COMMANDFAILED'],
      ':VLR-XREF-REACTOR': [':VLR-BEGINATTACH', ':VLR-ENDATTACH', ':VLR-BEGINRELOAD', ':VLR-ENDRELOAD', ':VLR-BEGINUNLOAD', ':VLR-ENDUNLOAD'],
      ':VLR-DWG-REACTOR': [':VLR-BEGINSAVE', ':VLR-SAVECOMPLETE', ':VLR-BEGINCLOSE'],
      ':VLR-DXF-REACTOR': [':VLR-BEGINREADDXF', ':VLR-DXFINCOMPLETE', ':VLR-BEGINWRITEDXF', ':VLR-DXFOUTCOMPLETE'],
      ':VLR-OBJECT-REACTOR': [':VLR-MODIFIED', ':VLR-ERASED', ':VLR-COPIED', ':VLR-UNERASED'],
      ':VLR-ACDB-REACTOR': [':VLR-OBJECTAPPENDED', ':VLR-OBJECTMODIFIED', ':VLR-OBJECTERASED', ':VLR-OBJECTUNERASED', ':VLR-OBJECTREAPPENDED'],
      ':VLR-SYSVAR-REACTOR': [':VLR-SYSVARWILLCHANGE', ':VLR-SYSVARCHANGED']
    };
    return arrayToList((byType[kw] || []).map(sym));
  });

  def('VLR-OWNERS', ([r]) => arrayToList(assertReactor(r, 'vlr-owners').owners));
  def('VLR-OWNER-ADD', ([r, owner]) => {
    const rec = assertReactor(r, 'vlr-owner-add');
    if (owner && !isNil(owner)) rec.owners.push(owner);
    return owner ?? NIL;
  });
  def('VLR-OWNER-REMOVE', ([r, owner]) => {
    const rec = assertReactor(r, 'vlr-owner-remove');
    rec.owners = rec.owners.filter(o => o !== owner && !(o.ref !== undefined && o.ref === owner?.ref && o.kind === owner?.kind));
    return owner ?? NIL;
  });

  def('VLR-REACTORS', (typeArgs) => {
    const filter = typeArgs.length > 0
      ? new Set(typeArgs.filter(a => a?.tag === 'SYM').map(a => a.name.toUpperCase()))
      : null;
    const grouped = new Map();
    for (const r of session.reactors) {
      if (!r.enabled) continue;
      if (filter && !filter.has(r.reactorType)) continue;
      if (!grouped.has(r.reactorType)) grouped.set(r.reactorType, []);
      grouped.get(r.reactorType).push(r);
    }
    const out = [];
    for (const [kw, list] of grouped.entries()) {
      out.push(cons(sym(kw), arrayToList(list)));
    }
    return arrayToList(out);
  });

  def('VLR-PERS', ([r]) => {
    const rec = assertReactor(r, 'vlr-pers');
    rec.persistent = true;
    return rec;
  });
  def('VLR-PERS-P', ([r]) => assertReactor(r, 'vlr-pers-p').persistent ? T_SYM : NIL);
  def('VLR-PERS-RELEASE', ([r]) => {
    const rec = assertReactor(r, 'vlr-pers-release');
    rec.persistent = false;
    return rec;
  });
  def('VLR-PERS-LIST', () => arrayToList(session.reactors.filter(r => r.persistent)));
  def('VLR-NOTIFICATION', ([r]) => {
    const rec = assertReactor(r, 'vlr-notification');
    return sym(rec.notification || 'ACTIVE-DOCUMENT-ONLY');
  });
  def('VLR-SET-NOTIFICATION', ([r, mode]) => {
    const rec = assertReactor(r, 'vlr-set-notification');
    const nm = mode?.tag === 'SYM' ? mode.name.toUpperCase() : 'ACTIVE-DOCUMENT-ONLY';
    rec.notification = nm === 'ALL-DOCUMENTS' ? 'ALL-DOCUMENTS' : 'ACTIVE-DOCUMENT-ONLY';
    return rec;
  });
  def('VLR-BEEP-REACTION', () => NIL);
  def('VLR-CURRENT-REACTION-NAME', () => {
    return session._currentReactionName ? sym(session._currentReactionName) : NIL;
  });
  def('VLR-TRACE-REACTION', ([r, params]) => {
    session.print(`\n[VLR TRACE] ${r?.reactorType || 'REACTOR'}`);
    return NIL;
  });
}

/**
 * Fire enabled Visual LISP reactors of `reactorType` (e.g. ':VLR-COMMAND-REACTOR')
 * listening for `eventKw` (e.g. ':VLR-COMMANDWILLSTART'), with re-entrancy guard.
 */
export async function fireReactors(session, reactorType, eventKw, paramsList = NIL) {
  if (!session?.reactors?.length || !session.evaluator || session._inReactor) return;
  const rType = String(reactorType).toUpperCase();
  const evKw = String(eventKw).toUpperCase();
  const matches = session.reactors.filter(r =>
    r.enabled &&
    (r.reactorType === rType || r.reactorType === ':VLR-EDITOR-REACTOR') &&
    r.callbacks.some(([k]) => k === evKw)
  );
  if (matches.length === 0) return;
  session._inReactor = true;
  const prevReaction = session._currentReactionName || null;
  session._currentReactionName = evKw;
  try {
    for (const r of matches) {
      for (const [k, cb] of r.callbacks) {
        if (k !== evKw) continue;
        try {
          const fn = session.evaluator.resolveCallable(cb);
          if (fn) await session.evaluator.applyFn(fn, [r, paramsList], `VLR:${evKw}`);
        } catch {
          // Reactor callback errors must not corrupt host command execution
        }
      }
    }
  } finally {
    session._currentReactionName = prevReaction;
    session._inReactor = false;
  }
}

/**
 * Fire enabled :VLR-OBJECT-REACTOR callbacks attached to `entityId` with Autodesk's
 * 3-argument signature: (callback notifierObject reactorObject paramsList).
 */
export async function fireObjectReactors(session, entityId, eventKw, paramsList = NIL) {
  if (!session?.reactors?.length || !session.evaluator || session._inReactor || entityId == null) return;
  const evKw = String(eventKw).toUpperCase();
  const matches = [];
  for (const r of session.reactors) {
    if (!r.enabled || r.reactorType !== ':VLR-OBJECT-REACTOR') continue;
    const ownerObj = r.owners.find(o => o?.tag === 'VLA-OBJECT' && o.kind === 'ENTITY' && o.ref === entityId);
    if (!ownerObj) continue;
    if (r.callbacks.some(([k]) => k === evKw)) matches.push([r, ownerObj]);
  }
  if (matches.length === 0) return;
  session._inReactor = true;
  const prevReaction = session._currentReactionName || null;
  session._currentReactionName = evKw;
  try {
    for (const [r, ownerObj] of matches) {
      for (const [k, cb] of r.callbacks) {
        if (k !== evKw) continue;
        try {
          const fn = session.evaluator.resolveCallable(cb);
          if (fn) await session.evaluator.applyFn(fn, [ownerObj, r, paramsList], `VLR:${evKw}`);
        } catch {
          // Reactor callback errors must not corrupt database operation
        }
      }
    }
  } finally {
    session._currentReactionName = prevReaction;
    session._inReactor = false;
  }
}
