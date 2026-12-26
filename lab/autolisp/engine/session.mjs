/**
 * High-level AutoLISP runtime session connecting DrawingDatabase, VirtualFileSystem,
 * DclManager, Evaluator, Builtins, ActiveX, and interactive/scripted host.
 * Plain ES module, zero DOM or Node dependencies (runs identically in Node and Web Worker).
 */
import { DrawingDatabase } from './database.mjs';
import { VirtualFileSystem } from './vfs.mjs';
import { DclManager } from './dcl.mjs';
import { Evaluator } from './evaluator.mjs';
import { registerCoreBuiltins } from './builtins.mjs';
import { registerActiveXBuiltins } from './activex.mjs';
import { registerReactorBuiltins } from './reactors.mjs';
import { importDxf, exportDxf } from './dxf.mjs';
import { importDrawing, exportDwg } from './dwg-codec.mjs';
import { LispError, UnsupportedError, CancelError, StepLimitError } from './types.mjs';

export class ScriptedHost {
  constructor(answers = []) {
    this.answers = [...answers];
    this.cursor = 0;
    this.promptLog = [];
  }

  async prompt(req) {
    this.promptLog.push({ index: this.cursor, kind: req.kind, prompt: req.prompt || req.dialog?.title || '' });
    if (this.cursor >= this.answers.length) {
      // No scripted answer left: return cancel/empty depending on prompt kind
      if (req.kind === 'GRREAD') return { cancelled: true };
      return { empty: true };
    }
    const next = this.answers[this.cursor++];
    if (typeof next === 'function') return next(req);
    return next;
  }
}

export class AutoLispSession {
  constructor({
    db = null,
    dxf = null,
    vfs = null,
    host = null,
    stepLimit = 500000,
    timeoutMs = 0,
    clockMs = null,
    envVars = {},
    onPrint = null,
    onGraphics = null
  } = {}) {
    this.clockMs = clockMs;
    this.db = db || (dxf ? importDxf(dxf, { clockMs }) : new DrawingDatabase({ clockMs }));
    this.documents = [this.db];
    this.activeDocIndex = 0;
    this.dbxDocs = new Map();          // dbxId -> DrawingDatabase (ObjectDBX.AxDbDocument)
    this.nextDbxId = 1;
    this.adodbStreams = new Map();     // streamId -> AdodbStream
    this.nextStreamId = 1;
    this.recordedExternalCalls = [];   // sandboxed startapp / WScript.Shell audit log (never executed)
    this.vfs = vfs || new VirtualFileSystem({ clockMs });
    this.dcl = new DclManager();
    this.host = host || new ScriptedHost([]);
    // Synthetic sandboxed virtual environment defaults (zero host OS/user leakage)
    const defaultEnv = {
      HOME: 'C:\\SDS_VFS\\HOME',
      USERPROFILE: 'C:\\SDS_VFS\\HOME',
      USERNAME: 'caduser',
      COMPUTERNAME: 'SDS-CAD-HOST',
      WINDIR: 'C:\\SDS_VFS\\WINDOWS',
      SYSTEMROOT: 'C:\\SDS_VFS\\WINDOWS',
      COMSPEC: 'C:\\SDS_VFS\\WINDOWS\\system32\\cmd.exe',
      PROGRAMDATA: 'C:\\SDS_VFS\\PROGRAMDATA',
      PROGRAMFILES: 'C:\\SDS_VFS\\PROGRAMFILES',
      'PROGRAMFILES(X86)': 'C:\\SDS_VFS\\PROGRAMFILES86',
      TEMP: 'C:\\SDS_VFS\\TEMP',
      TMP: 'C:\\SDS_VFS\\TEMP',
      APPDATA: 'C:\\SDS_VFS\\APPDATA',
      LOCALAPPDATA: 'C:\\SDS_VFS\\APPDATA',
      PROCESSOR_ARCHITECTURE: 'AMD64',
      ACAD: 'C:\\SDS_VFS\\WORK;C:\\SDS_VFS\\SUPPORT',
      PRINTERSTYLESHEETDIR: 'C:\\SDS_VFS\\SUPPORT\\Plotters\\Plot Styles',
      PRINTERCONFIGDIR: 'C:\\SDS_VFS\\SUPPORT\\Plotters',
      PRINTERDESCDIR: 'C:\\SDS_VFS\\SUPPORT\\Plotters\\PMP Files',
      PROGRAMW6432: 'C:\\SDS_VFS\\PROGRAMFILES',
      ACADLOG: 'C:\\SDS_VFS\\TEMP',
      CMDHISTLINES: '400',
      SHOWFULLPATHINTITLE: '1',
      TEMPLATEPATH: 'C:\\SDS_VFS\\TEMPLATES',
      AUTOSAVEPATH: 'C:\\SDS_VFS\\TEMP\\',
      DEFAULTFORMATFORSAVE: '64',
      'LAYOUT AUTOSNAP COLOR': '2',
      'MODEL AUTOSNAP COLOR': '2',
      MAXHATCH: '100000',
      MAXARRAY: '100000',
      AUTOSNAPSIZE: '5'
    };
    this.envVars = new Map([
      ...Object.entries(defaultEnv),
      ...Object.entries(envVars).map(([k, v]) => [k.toUpperCase(), String(v)])
    ]);
    this.blackboard = new Map();       // vl-bb-set / vl-bb-ref
    this.virtualRegistry = new Map();  // isolated in-memory vl-registry-* (never touches host OS)
    this.cfgStore = new Map();         // getcfg / setcfg
    this.ldataStore = new Map();       // vlax-ldata-* keyed by dictKey -> Map<key, lispVal>
    this.dclImageTiles = new Map();    // start_image / fill_image / vector_image ops
    this.activeImageTile = null;
    this.namedSelectionSets = new Map();
    this.clipboardText = '';
    this.plotState = { numberOfCopies: 1, quietErrorMode: true, batchPlotProgress: false, layoutsToPlot: [] };
    this.acetErrorStack = [];
    const defaultMenus = ['&File', '&Edit', '&View', '&Insert', '&Format', '&Tools', '&Draw', '&Dimension', '&Modify', '&Help']
      .map(name => ({ name, items: [], menuGroup: 'ACAD', shortcutMenu: false, tagString: name }));
    this.menuGroups = new Map([['ACAD', { name: 'ACAD', fileName: 'acad.cuix', toolbars: new Map(), menus: new Map(defaultMenus.map(m => [m.name.toUpperCase(), m])) }]]);
    this.menuBar = [...defaultMenus];
    this.reactors = [];
    this.tracedFunctions = new Set();
    this.undefinedCommands = new Set();
    this.preferences = {
      files: {
        supportPath: 'C:\\SDS_VFS\\WORK;C:\\SDS_VFS\\LISP;C:\\SDS_VFS\\SUPPORT;C:\\SDS_VFS\\TEMP',
        tempFilePath: 'C:\\SDS_VFS\\TEMP\\',
        templateDwgPath: 'C:\\SDS_VFS\\TEMPLATES',
        qNewTemplateFile: 'C:\\SDS_VFS\\TEMPLATES\\acad.dwt',
        printerConfigPath: 'C:\\SDS_VFS\\PLOTTERS',
        printerDescPath: 'C:\\SDS_VFS\\PLOTTERS\\PMP Files',
        printerStyleSheetPath: 'C:\\SDS_VFS\\PLOTSTYLES',
        autoSavePath: 'C:\\SDS_VFS\\TEMP\\',
        logFilePath: 'C:\\SDS_VFS\\TEMP\\',
        plotLogFilePath: 'C:\\SDS_VFS\\TEMP\\',
        toolPalettePath: 'C:\\SDS_VFS\\SUPPORT\\ToolPalette',
        workspacePath: 'C:\\SDS_VFS\\SUPPORT',
        menuFile: 'C:\\SDS_VFS\\SUPPORT\\acad.cuix',
        enterpriseMenuFile: '',
        customDictionary: 'C:\\SDS_VFS\\SUPPORT\\sample.cus',
        mainDictionary: 'enu',
        altFontFile: 'simplex.shx',
        textEditor: 'Internal',
        postScriptPrologFile: '',
        tempXrefPath: 'C:\\SDS_VFS\\TEMP\\',
        textureMapPath: 'C:\\SDS_VFS\\TEXTURES',
        colorBookPath: 'C:\\SDS_VFS\\SUPPORT\\Color',
        pageSetupOverridesTemplateFile: '',
        driversPath: 'C:\\SDS_VFS\\DRV',
        helpFilePath: 'C:\\SDS_VFS\\HELP'
      },
      display: {
        graphicsWinModelBackgrndColor: 0,
        graphicsWinLayoutBackgrndColor: 16777215,
        modelCrosshairColor: 16777215,
        layoutCrosshairColor: 0,
        textWinBackgrndColor: 16777215,
        textWinTextColor: 0,
        cursorSize: 5,
        displayScrollBars: false,
        historyLines: 400,
        layoutCreateViewport: true,
        layoutDisplayPaper: true,
        layoutDisplayPaperShadow: true,
        layoutDisplayMargins: true,
        layoutShowPlotSetup: false,
        displayLayoutTabs: true,
        showRasterImage: true,
        maxAutoCADWindow: true,
        dockedVisibleLines: 3,
        autoTrackingVecColor: 16777215
      },
      openSave: {
        autoSaveInterval: 10,
        saveAsType: 64,
        createBackup: true,
        incrementalSavePercent: 50,
        fullCRCValidation: false,
        logFileOn: false,
        savePreviewThumbnail: true,
        proxyImage: 1,
        showProxyDialogBox: true,
        tempFileExtension: 'ac$',
        xrefDemandLoad: 2,
        MRUNumber: 9
      },
      profiles: { activeProfile: '<<Unnamed Profile>>', allProfiles: ['<<Unnamed Profile>>'] },
      selection: {
        pickFirst: true,
        pickAdd: true,
        gripSize: 5,
        gripColorSelected: 1,
        gripColorUnselected: 150,
        pickAuto: true,
        pickBoxSize: 5,
        pickDrag: false,
        pickGroup: true,
        displayGrips: true,
        displayGripsWithinBlocks: false
      },
      system: {
        singleDocumentMode: false,
        beepOnError: false,
        displayOLEScale: true,
        loadAcadLspInAllDocuments: false,
        showWarningMessages: true,
        storeSQLIndex: true,
        tablesReadOnly: false
      },
      drafting: {
        autoSnapApertureSize: 10,
        autoSnapMarkerSize: 5,
        autoSnapMarkerColor: 2,
        autoSnapMarker: true,
        autoSnapAperture: false,
        autoSnapMagnet: true,
        autoSnapTooltip: true,
        autoTrackTooltip: true,
        autoTrackingVecColor: 3,
        polarTrackingVector: true,
        fullScreenTrackingVector: true,
        alignmentPointAcquisition: 0
      },
      output: { defaultOutputDevice: 'DWG To PDF.pc3', defaultPlotStyleTable: 'acad.ctb', useLastPlotSettings: false },
      user: {
        shortcutMenuDisplay: true,
        hyperlinkDisplayCursor: true,
        keyboardAccelerator: 1,
        keyboardPriority: 2,
        scmCommandMode: 2,
        scmDefaultMode: 1,
        scmEditMode: 2,
        scmTimeMode: false,
        scmTimeValue: 250,
        adcInsertUnitsDefaultSource: 1,
        adcInsertUnitsDefaultTarget: 1
      }
    };
    this.initget = { bits: 0, keywords: '' };
    this.transcript = '';
    this.transientGraphics = [];
    this.unsupportedEncountered = [];
    this.handledErrors = [];
    this.errorHandlerFaults = [];
    this.onPrint = onPrint;
    this.onGraphics = onGraphics;

    this.evaluator = new Evaluator(this, { stepLimit, timeoutMs });
    registerCoreBuiltins(this.evaluator.env, this);
    registerActiveXBuiltins(this.evaluator.env, this);
    registerReactorBuiltins(this.evaluator.env, this);
  }

  print(text) {
    const s = String(text);
    if (this.transcript.length < 2000000) this.transcript += s;
    if (this.onPrint) this.onPrint(s);
  }

  emitGraphics() {
    if (this.onGraphics) this.onGraphics(this.transientGraphics);
  }

  addDocument(db) {
    this.documents.push(db);
    return this.documents.length - 1;
  }

  saveDrawingToVfs(targetDb = this.db) {
    const prefix = targetDb.getSysvar('DWGPREFIX') || 'C:\\SDS_VFS\\WORK\\';
    const name = targetDb.getSysvar('DWGNAME') || 'Drawing1.dwg';
    const outPath = (prefix.endsWith('\\') || prefix.endsWith('/') ? prefix : prefix + '\\') + name;
    if (this.vfs.isReadOnly(outPath)) {
      throw new LispError(`Automation Error. File is read-only: ${outPath}`);
    }
    if (outPath.toLowerCase().endsWith('.dwg')) {
      this.vfs.writeBytes(outPath, exportDwg(targetDb, { version: 'AC1015' }));
    } else {
      this.vfs.writeFile(outPath, exportDxf(targetDb));
    }
    targetDb.modified = false;
    targetDb.saved = true;
    return outPath;
  }

  exportDwg(targetDb = this.db, opts = {}) {
    return exportDwg(targetDb, opts);
  }

  async loadSource(source, file = '<buffer>') {
    // Stage loaded .lsp source in isolated virtual support search directory (per AutoCAD load-path semantics)
    // without polluting C:\SDS_VFS\LISP (user folder scanned by routines like LISPY).
    if (file && file !== '<buffer>' && !String(file).startsWith('<')) {
      const base = String(file).replace(/^.*[\\/]/, '');
      if (base && !this.vfs.findFile(base)) {
        this.vfs.writeFile('C:\\SDS_VFS\\SUPPORT\\' + base, String(source));
      }
    }
    if (this.evaluator.timeoutMs > 0) this.evaluator.deadlineMs = Date.now() + this.evaluator.timeoutMs;
    else this.evaluator.deadlineMs = 0;
    return this.evaluator.evalSource(source, file);
  }

  /**
   * Run a command cleanly, returning structured execution telemetry + before/after snapshot diff.
   */
  async runCommand(cmdName, answers = null) {
    if (answers !== null) {
      this.host = new ScriptedHost(answers);
    }
    this.evaluator.resetStats();
    if (this.evaluator.timeoutMs > 0) this.evaluator.deadlineMs = Date.now() + this.evaluator.timeoutMs;
    else this.evaluator.deadlineMs = 0;
    this.unsupportedEncountered = [];
    this.handledErrors = [];
    this.errorHandlerFaults = [];
    this.transientGraphics = [];
    const transcriptBefore = this.transcript.length;
    const beforeSnap = this.db.takeSnapshot();
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();

    let status = 'OK';
    let error = null;
    try {
      await this.evaluator.invokeCommand(cmdName);
    } catch (err) {
      if (err instanceof UnsupportedError) {
        status = 'UNSUPPORTED';
        error = {
          code: 'UNSUPPORTED',
          feature: err.feature,
          message: err.message,
          file: err.file,
          line: err.line,
          stack: err.lispStack || []
        };
      } else if (err instanceof StepLimitError) {
        status = 'STEP_LIMIT';
        error = { code: 'STEP_LIMIT', message: err.message, file: err.file, line: err.line, stack: err.lispStack || [] };
      } else if (err instanceof CancelError) {
        status = 'CANCELLED';
        error = { code: 'CANCEL', message: err.message };
      } else {
        status = 'ERROR';
        error = {
          code: err.code || 'LISP_ERROR',
          message: err.message || String(err),
          file: err.file || '<eval>',
          line: err.line || 0,
          stack: err.lispStack || []
        };
      }
    }

    const durationMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    const afterSnap = this.db.takeSnapshot();
    const diff = DrawingDatabase.diffSnapshots(beforeSnap, afterSnap);

    return {
      command: cmdName,
      status,
      error,
      handledErrors: [...this.handledErrors],
      errorHandlerFaults: [...this.errorHandlerFaults],
      unsupportedEncountered: [...this.unsupportedEncountered],
      steps: this.evaluator.steps,
      durationMs: Math.round(durationMs * 100) / 100,
      undoDepth: this.db.undoDepth,
      output: this.transcript.slice(transcriptBefore),
      prompts: this.host.promptLog ? [...this.host.promptLog] : [],
      diff,
      beforeSnap,
      afterSnap
    };
  }

  exportDxf() {
    return exportDxf(this.db);
  }
}
