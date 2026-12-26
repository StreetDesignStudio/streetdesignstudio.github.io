/**
 * Dynamic-scoping AutoLISP Evaluator with:
 * - Authentic AutoLISP dynamic scoping (args & / locals saved on call, restored in finally)
 * - Special forms: quote, function, setq, defun, defun-q, lambda, if, cond, progn, while, repeat, foreach, and, or, vlax-for
 * - *error* handler dispatch, exit/quit, CancelError, vl-catch-all-apply
 * - Exact file, line, and AutoLISP call stack in every error
 * - Configurable step limit, abort flag, and live step/breakpoint debugger hooks
 * Plain ES module, zero DOM or Node dependencies.
 */
import {
  NIL, T_SYM, sym, makeUsubr, makeStr, isNil, isTruthy, isNum, intVal,
  listToArray, formatLisp, LispError, UnsupportedError, CancelError, ExitError, StepLimitError
} from './types.mjs';
import { parse } from './reader.mjs';
import { resolveVlaDynamicSubr, getCollectionItems } from './activex.mjs';

export class DynamicEnv {
  constructor() {
    this.bindings = new Map(); // UPPERCASE symName -> value
  }

  get(name) {
    const k = name.toUpperCase();
    return this.bindings.has(k) ? this.bindings.get(k) : NIL;
  }

  set(name, value) {
    const k = name.toUpperCase();
    if (k === 'NIL') return NIL;
    this.bindings.set(k, value ?? NIL);
    return value ?? NIL;
  }

  setGlobal(name, value) {
    this.bindings.set(name.toUpperCase(), value ?? NIL);
  }

  /**
   * Save previous bindings for a list of local variable names and bind them to NIL.
   * Returns a restoration frame for popLocals().
   */
  pushLocals(names) {
    const saved = [];
    for (const raw of names) {
      const k = raw.toUpperCase();
      if (this.bindings.has(k)) {
        saved.push([k, true, this.bindings.get(k)]);
      } else {
        saved.push([k, false, NIL]);
      }
      this.bindings.set(k, NIL);
    }
    return saved;
  }

  popLocals(saved) {
    for (let i = saved.length - 1; i >= 0; i--) {
      const [k, existed, val] = saved[i];
      if (existed) this.bindings.set(k, val);
      else this.bindings.delete(k);
    }
  }

  snapshotUserVars() {
    const out = {};
    for (const [k, v] of this.bindings.entries()) {
      if (v && (v.tag === 'SUBR' || v.tag === 'USUBR')) continue;
      if (k === 'T' || k === 'PI' || k === 'PAUSE' || k.startsWith(':VLAX-') || k.startsWith('AC') || k.startsWith('VLAX-VB')) continue;
      out[k] = formatLisp(v, false);
    }
    return out;
  }
}

export class Evaluator {
  constructor(session, { stepLimit = 500000, timeoutMs = 0 } = {}) {
    this.session = session;
    this.env = new DynamicEnv();
    this.stepLimit = stepLimit;
    this.timeoutMs = timeoutMs;
    this.deadlineMs = 0;
    this.steps = 0;
    this.aborted = false;
    this.callStack = []; // [{ name, file, line }]
    this.errorFrameDepth = -1; // stack depth where current *error* was installed
    this.inErrorHandler = 0; // >0 while inside *error* execution (AutoCAD 2015+ command guard)
    this.debugHook = null; // optional async ({ file, line, expr, stack, env }) => void
  }

  setSymbol(name, val) {
    if (name.toUpperCase() === '*ERROR*') {
      this.errorFrameDepth = isNil(val) ? -1 : this.callStack.length;
    }
    return this.env.set(name, val);
  }

  getSymbol(name) {
    return this.env.get(name);
  }

  abort() {
    this.aborted = true;
  }

  resetStats() {
    this.steps = 0;
    this.inErrorHandler = 0;
    this.aborted = false;
    this.callStack = [];
    this.errorFrameDepth = -1;
  }

  _stackCopy() {
    return this.callStack.map(f => ({ ...f }));
  }

  _locOf(node) {
    return (node && node._loc) || (this.callStack.length ? this.callStack[this.callStack.length - 1] : { file: '<eval>', line: 0 });
  }

  async evalSource(source, file = '<eval>') {
    const forms = parse(source, file);
    const hasDir = typeof file === 'string' && /[\\/]/.test(file);
    let pushedDir = false;
    if (hasDir && this.session) {
      if (!this.session.loadDirStack) this.session.loadDirStack = [];
      const dir = file.replace(/[\\/][^\\/]+$/, '');
      if (dir) {
        this.session.loadDirStack.push(dir);
        pushedDir = true;
      }
    }
    try {
      let last = NIL;
      for (const form of forms) {
        last = await this.evalNode(form);
      }
      return last;
    } finally {
      if (pushedDir) this.session.loadDirStack.pop();
    }
  }

  /**
   * Run a top-level command invocation (e.g. (c:TEXTFLIP)) with AutoCAD *error* handling!
   */
  async invokeCommand(cmdName) {
    const symName = cmdName.toUpperCase().startsWith('C:') ? cmdName.toUpperCase() : `C:${cmdName.toUpperCase()}`;
    const fn = this.env.get(symName);
    const isListFn = (v) => v && v.tag === 'CONS' && (isNil(v.car) || (v.car.tag === 'CONS' && v.car.car?.tag === 'SYM'));
    if (isNil(fn) || (fn.tag !== 'USUBR' && fn.tag !== 'SUBR' && !isListFn(fn))) {
      throw new LispError(`Unknown command "${cmdName}" (${symName} is not defined)`);
    }
    try {
      return await this.applyFn(fn, [], symName);
    } catch (err) {
      // UnsupportedError & StepLimitError MUST NOT be swallowed!
      if (err instanceof UnsupportedError || err instanceof StepLimitError) {
        throw err;
      }
      // Check if an active *error* handler is bound (global *error* if user left one)
      const errFn = this.env.get('*ERROR*');
      if (errFn && (errFn.tag === 'USUBR' || errFn.tag === 'SUBR')) {
        this.inErrorHandler++;
        try {
          await this.applyFn(errFn, [makeStr(err.message || 'error')], '*ERROR*');
        } catch (err2) {
          const msg2 = err2?.message || String(err2);
          this.session.print(`\n; error: ${msg2}`);
          if (this.session.errorHandlerFaults) this.session.errorHandlerFaults.push(msg2);
          this.session.handledErrors.push({
            message: msg2,
            file: err2?.file || '<*error*>',
            line: err2?.line || 0,
            inErrorHandler: true
          });
        } finally {
          this.inErrorHandler--;
        }
      }
      if (err instanceof CancelError || err instanceof ExitError) {
        return NIL;
      }
      throw err;
    }
  }

  async evalNode(node) {
    if (this.aborted) throw new CancelError('Execution stopped by user');
    if (++this.steps > this.stepLimit || ((this.steps & 2047) === 0 && this.deadlineMs > 0 && Date.now() > this.deadlineMs)) {
      const loc = this._locOf(node);
      throw new StepLimitError(this.stepLimit, { file: loc.file, line: loc.line, stack: this._stackCopy() });
    }

    if (isNil(node)) return NIL;

    // Self-evaluating atoms
    if (node.tag === 'INT' || node.tag === 'REAL' || node.tag === 'STR' ||
        node.tag === 'SUBR' || node.tag === 'USUBR' || node.tag === 'ENAME' ||
        node.tag === 'PICKSET' || node.tag === 'VLA-OBJECT' || node.tag === 'FILE') {
      return node;
    }

    // Symbol lookup
    if (node.tag === 'SYM') {
      return this.env.get(node.name);
    }

    // List form (fn arg1 arg2 ...)
    if (node.tag === 'CONS') {
      const loc = this._locOf(node);
      if (this.debugHook && node._loc && node._loc.line > 0) {
        await this.debugHook({
          file: node._loc.file,
          line: node._loc.line,
          expr: formatLisp(node),
          stack: this._stackCopy(),
          env: this.env
        });
      }

      const head = node.car;
      const tail = node.cdr;

      if (head && head.tag === 'SYM') {
        switch (head.name) {
          case 'COMMAND':
          case 'COMMAND-S':
          case 'VL-CMDF': {
            const isCmdf = head.name === 'VL-CMDF';
            const argExprs = listToArray(tail);
            if (this._nestedCmdBuf) {
              if (argExprs.length === 0) {
                this._nestedCmdBuf.push(NIL);
              } else {
                for (const ae of argExprs) {
                  const v = await this.evalNode(ae);
                  if (!isNil(v)) this._nestedCmdBuf.push(v);
                }
              }
              return isCmdf ? T_SYM : NIL;
            }
            const hasNestedCmd = (nd) => {
              if (!nd || nd.tag !== 'CONS') return false;
              if (nd.car?.tag === 'SYM' && (nd.car.name === 'COMMAND' || nd.car.name === 'COMMAND-S' || nd.car.name === 'VL-CMDF')) return true;
              return hasNestedCmd(nd.car) || hasNestedCmd(nd.cdr);
            };
            if (argExprs.some(hasNestedCmd)) {
              const buf = [];
              const prevBuf = this._nestedCmdBuf;
              this._nestedCmdBuf = buf;
              try {
                for (let ai = 0; ai < argExprs.length; ai++) {
                  const ae = argExprs[ai];
                  if (hasNestedCmd(ae)) {
                    const nv = await this.evalNode(ae);
                    // In AutoCAD, a trailing (while/foreach/if ... (command ...)) returning NIL feeds NIL to close the outer command
                    if (ai === argExprs.length - 1 && isNil(nv)) buf.push(NIL);
                  } else {
                    buf.push(await this.evalNode(ae));
                  }
                }
              } finally {
                this._nestedCmdBuf = prevBuf;
              }
              const fn = this.env.get(head.name);
              return await this.applyFn(fn, buf, head.name);
            }
            break;
          }
          case 'QUOTE': {
            if (isNil(tail) || tail.tag !== 'CONS') return NIL;
            return tail.car;
          }
          case 'FUNCTION': {
            if (isNil(tail) || tail.tag !== 'CONS') return NIL;
            const inner = tail.car;
            if (inner.tag === 'CONS' && inner.car?.tag === 'SYM' && inner.car.name === 'LAMBDA') {
              return this._makeLambda(inner.cdr, loc);
            }
            if (inner.tag === 'SYM') return inner;
            return inner;
          }
          case 'LAMBDA': {
            return this._makeLambda(tail, loc);
          }
          case 'DEFUN': {
            const parts = listToArray(tail);
            if (parts.length < 1 || parts[0].tag !== 'SYM' || parts[0].name === 'NIL' || parts[0].name === 'T') {
              throw new LispError('Malformed defun', { file: loc.file, line: loc.line, stack: this._stackCopy() });
            }
            const name = parts[0].name;
            const { params, locals } = parts.length >= 2 ? this._parseParamList(parts[1]) : { params: [], locals: [] };
            const body = parts.slice(2);
            const fn = makeUsubr(name, params, locals, body, loc.file, loc.line);
            this.env.set(name, fn);
            if (name === '*ERROR*') this.errorFrameDepth = this.callStack.length;
            return sym(name);
          }
          case 'DEFUN-Q': {
            // Autodesk AutoLISP Reference: defun-q defines a function as a real list ((params / locals) body...)
            const parts = listToArray(tail);
            if (parts.length < 2 || parts[0].tag !== 'SYM') {
              throw new LispError('Malformed defun-q', { file: loc.file, line: loc.line, stack: this._stackCopy() });
            }
            const name = parts[0].name;
            this.env.set(name, tail.cdr);
            if (name === '*ERROR*') this.errorFrameDepth = this.callStack.length;
            return sym(name);
          }
          case 'SETQ': {
            const pairs = listToArray(tail);
            if (pairs.length % 2 !== 0) {
              throw new LispError('syntax error: SETQ requires symbol-value pairs (odd number of arguments)', { file: loc.file, line: loc.line, stack: this._stackCopy() });
            }
            let last = NIL;
            for (let i = 0; i < pairs.length; i += 2) {
              const target = pairs[i];
              if (!target || target.tag !== 'SYM') {
                throw new LispError(`setq: expected symbol, got ${formatLisp(target)}`, { file: loc.file, line: loc.line, stack: this._stackCopy() });
              }
              const valExpr = pairs[i + 1];
              last = await this.evalNode(valExpr);
              this.env.set(target.name, last);
              if (target.name === '*ERROR*') this.errorFrameDepth = isNil(last) ? -1 : this.callStack.length;
            }
            return last;
          }
          case 'IF': {
            const parts = listToArray(tail);
            if (parts.length < 2) {
              throw new LispError('too few arguments: IF requires at least testexpr and thenexpr', { file: loc.file, line: loc.line, stack: this._stackCopy() });
            }
            if (parts.length > 3) {
              throw new LispError('too many arguments: IF accepts at most 3 arguments (testexpr thenexpr [elseexpr])', { file: loc.file, line: loc.line, stack: this._stackCopy() });
            }
            const cond = await this.evalNode(parts[0]);
            if (isTruthy(cond)) return this.evalNode(parts[1]);
            return parts.length === 3 ? this.evalNode(parts[2]) : NIL;
          }
          case 'PROGN': {
            let last = NIL;
            for (const expr of listToArray(tail)) last = await this.evalNode(expr);
            return last;
          }
          case 'COND': {
            for (const clause of listToArray(tail)) {
              const exprs = listToArray(clause);
              if (exprs.length === 0) continue;
              const test = await this.evalNode(exprs[0]);
              if (isTruthy(test)) {
                let last = test;
                for (let k = 1; k < exprs.length; k++) last = await this.evalNode(exprs[k]);
                return last;
              }
            }
            return NIL;
          }
          case 'AND': {
            for (const expr of listToArray(tail)) {
              if (isNil(await this.evalNode(expr))) return NIL;
            }
            return T_SYM;
          }
          case 'OR': {
            for (const expr of listToArray(tail)) {
              if (isTruthy(await this.evalNode(expr))) return T_SYM;
            }
            return NIL;
          }
          case 'WHILE': {
            const parts = listToArray(tail);
            if (parts.length < 1) {
              throw new LispError('too few arguments: WHILE requires testexpr', { file: loc.file, line: loc.line, stack: this._stackCopy() });
            }
            const testExpr = parts[0];
            const body = parts.slice(1);
            let last = NIL;
            while (isTruthy(await this.evalNode(testExpr))) {
              for (const b of body) last = await this.evalNode(b);
            }
            return last;
          }
          case 'REPEAT': {
            const parts = listToArray(tail);
            if (parts.length < 1) {
              throw new LispError('too few arguments: REPEAT requires count', { file: loc.file, line: loc.line, stack: this._stackCopy() });
            }
            const countVal = await this.evalNode(parts[0]);
            const count = intVal(countVal, 'repeat');
            const body = parts.slice(1);
            let last = NIL;
            for (let i = 0; i < count; i++) {
              for (const b of body) last = await this.evalNode(b);
            }
            return last;
          }
          case 'FOREACH': {
            const parts = listToArray(tail);
            if (parts.length < 2 || parts[0].tag !== 'SYM') {
              throw new LispError('foreach: expected symbol', { file: loc.file, line: loc.line, stack: this._stackCopy() });
            }
            const varName = parts[0].name;
            const listVal = await this.evalNode(parts[1]);
            const body = parts.slice(2);
            const items = isNil(listVal) ? [] : listToArray(listVal);
            const saved = this.env.pushLocals([varName]);
            let last = NIL;
            try {
              for (const it of items) {
                this.env.set(varName, it);
                for (const b of body) last = await this.evalNode(b);
              }
            } finally {
              this.env.popLocals(saved);
            }
            return last;
          }
          case 'VLAX-FOR': {
            const parts = listToArray(tail);
            if (parts.length < 2 || parts[0].tag !== 'SYM') {
              throw new LispError('vlax-for: expected symbol', { file: loc.file, line: loc.line, stack: this._stackCopy() });
            }
            const varName = parts[0].name;
            const colVal = await this.evalNode(parts[1]);
            const body = parts.slice(2);
            const items = getCollectionItems(this.session, colVal);
            const saved = this.env.pushLocals([varName]);
            let last = NIL;
            try {
              for (const it of items) {
                this.env.set(varName, it);
                for (const b of body) last = await this.evalNode(b);
              }
            } finally {
              this.env.popLocals(saved);
            }
            return last;
          }
        }
      }

      // Function call: evaluate head (or lookup symbol) and evaluate arguments
      let fn = null;
      let fnName = '<expr>';
      if (head && head.tag === 'SYM') {
        fnName = head.name;
        fn = this.env.get(fnName);
        if (isNil(fn) && fnName.startsWith('VLA-')) {
          fn = resolveVlaDynamicSubr(this.session, fnName);
        }
        if (isNil(fn)) {
          // Honest limits: unknown function stops run as UNSUPPORTED!
          throw new UnsupportedError(`FUNCTION:${fnName}`, `AutoLISP function "${fnName}" is not defined/implemented`, {
            file: loc.file, line: loc.line, stack: this._stackCopy()
          });
        }
      } else {
        fn = await this.evalNode(head);
      }

      const rawArgs = isNil(tail) ? [] : listToArray(tail);
      const evaledArgs = [];
      for (let i = 0; i < rawArgs.length; i++) {
        // Special handling for vla-GetBoundingBox output symbol arguments (passed quoted like 'minpt 'maxpt, already evaluates to SYM)
        evaledArgs.push(await this.evalNode(rawArgs[i]));
      }

      return this.applyFn(fn, evaledArgs, fnName, loc);
    }

    return node;
  }

  _parseParamList(node) {
    const params = [];
    const locals = [];
    if (isNil(node)) return { params, locals };
    const items = listToArray(node);
    let inLocals = false;
    for (const it of items) {
      if (it.tag !== 'SYM') continue;
      if (it.name === '/') { inLocals = true; continue; }
      if (inLocals) locals.push(it.name);
      else params.push(it.name);
    }
    return { params, locals };
  }

  _makeLambda(tail, loc) {
    const parts = listToArray(tail);
    const { params, locals } = this._parseParamList(parts[0] ?? NIL);
    return makeUsubr(null, params, locals, parts.slice(1), loc.file, loc.line);
  }

  resolveCallable(fn) {
    if (fn && fn.tag === 'SYM') {
      let resolved = this.env.get(fn.name);
      if (isNil(resolved)) {
        if (fn.name === 'AND') return { tag: 'SUBR', name: 'AND', fn: (args) => args.every(isTruthy) ? T_SYM : NIL };
        if (fn.name === 'OR') return { tag: 'SUBR', name: 'OR', fn: (args) => args.some(isTruthy) ? T_SYM : NIL };
        if (fn.name === 'PROGN') return { tag: 'SUBR', name: 'PROGN', fn: (args) => args.length ? args[args.length - 1] : NIL };
        if (fn.name.startsWith('VLA-')) resolved = resolveVlaDynamicSubr(this.session, fn.name);
      }
      return resolved ?? NIL;
    }
    return fn ?? NIL;
  }

  async applyFn(fn, args, fnName = '<fn>', callLoc = null) {
    if (fn && fn.tag === 'SYM') {
      fnName = fn.name;
      fn = this.resolveCallable(fn);
    }
    if (isNil(fn)) {
      throw new UnsupportedError(`FUNCTION:${fnName}`, `Function "${fnName}" is nil/undefined`, {
        file: callLoc?.file || '<eval>', line: callLoc?.line || 0, stack: this._stackCopy()
      });
    }
    // Support quoted lambda '(lambda (a b) ...) AND defun-q list functions '((a b / loc) body...)
    if (fn.tag === 'CONS') {
      if (fn.car?.tag === 'SYM' && fn.car.name === 'LAMBDA') {
        fn = this._makeLambda(fn.cdr, callLoc || { file: '<lambda>', line: 0 });
      } else if (isNil(fn.car) || (fn.car.tag === 'CONS' && fn.car.car?.tag === 'SYM')) {
        fn = this._makeLambda(fn, callLoc || { file: '<defun-q>', line: 0 });
        fn.name = fnName;
      }
    }

    if (fn.tag === 'SUBR') {
      try {
        return await fn.fn(args);
      } catch (err) {
        if (err instanceof LispError && !err.line && callLoc) {
          err.file = callLoc.file;
          err.line = callLoc.line;
          err.lispStack = this._stackCopy();
        }
        throw err;
      }
    }

    if (fn.tag === 'USUBR') {
      if (this.callStack.length >= 768) {
        throw new LispError(`Maximum call stack depth exceeded (768) in ${fn.name || fnName}`, {
          file: callLoc?.file || '<eval>', line: callLoc?.line || 0, stack: this._stackCopy()
        });
      }
      const frame = { name: fn.name || fnName, file: fn.file || callLoc?.file || '<eval>', line: fn.line || callLoc?.line || 0 };
      const prevErrDepth = this.errorFrameDepth;
      this.callStack.push(frame);
      const myDepth = this.callStack.length;
      // Autodesk AutoLISP Reference (defun): "If duplicate argument or symbol names are specified,
      // AutoLISP uses the first occurrence of each name and ignores the following occurrences."
      const seenBound = new Set();
      const allBound = [];
      for (const p of fn.params) {
        const up = p.toUpperCase();
        if (!seenBound.has(up)) { seenBound.add(up); allBound.push(up); }
      }
      for (const l of fn.locals) {
        const up = l.toUpperCase();
        if (!seenBound.has(up)) { seenBound.add(up); allBound.push(up); }
      }
      const hasLocalError = seenBound.has('*ERROR*');
      const saved = this.env.pushLocals(allBound);
      const seenParams = new Set();
      for (let i = 0; i < fn.params.length; i++) {
        const up = fn.params[i].toUpperCase();
        if (seenParams.has(up)) continue;
        seenParams.add(up);
        this.env.set(up, i < args.length ? args[i] : NIL);
      }
      let result = NIL;
      try {
        for (const expr of fn.body) {
          result = await this.evalNode(expr);
        }
        return result;
      } catch (err) {
        // Invoke *error* in the exact frame that installed it (whether localized via (/ *error*)
        // or installed via classic (setq old-error *error*) (defun *error* ...)) BEFORE locals are popped!
        const ownsErrorHandler = hasLocalError || this.errorFrameDepth === myDepth;
        if (ownsErrorHandler && !(err instanceof UnsupportedError) && !(err instanceof StepLimitError)) {
          const errFn = this.env.get('*ERROR*');
          const errCallable = errFn && (errFn.tag === 'USUBR' || errFn.tag === 'SUBR' || (errFn.tag === 'CONS' && (isNil(errFn.car) || (errFn.car.tag === 'CONS' && errFn.car.car?.tag === 'SYM'))));
          if (errCallable) {
            this.env.set('*ERROR*', NIL);
            this.errorFrameDepth = -1;
            this.inErrorHandler++;
            try {
              await this.applyFn(errFn, [makeStr(err.message || 'error')], '*ERROR*');
            } catch (err2) {
              const msg2 = err2?.message || String(err2);
              this.session.print(`\n; error: ${msg2}`);
              if (this.session.errorHandlerFaults) this.session.errorHandlerFaults.push(msg2);
              this.session.handledErrors.push({
                message: msg2,
                file: err2?.file || '<*error*>',
                line: err2?.line || 0,
                inErrorHandler: true
              });
            } finally {
              this.inErrorHandler--;
            }
            if (err instanceof CancelError || err instanceof ExitError) {
              return NIL;
            }
            this.session.handledErrors.push({
              message: err.message,
              file: err.file || frame.file,
              line: err.line || frame.line,
              userTriggered: !!err.userTriggered,
              stack: err.lispStack || this._stackCopy()
            });
            return NIL;
          }
        }
        throw err;
      } finally {
        this.env.popLocals(saved);
        this.callStack.pop();
        if (this.errorFrameDepth >= myDepth) this.errorFrameDepth = prevErrDepth;
      }
    }

    throw new LispError(`Not a function: ${formatLisp(fn)}`, {
      file: callLoc?.file || '<eval>', line: callLoc?.line || 0, stack: this._stackCopy()
    });
  }
}
