/**
 * AutoCAD-compatible DXF Drawing Database:
 * Entities (ordered DXF group-code lists), symbol tables (LAYER, BLOCK, LTYPE, STYLE,
 * DIMSTYLE, APPID, UCS, VIEW, VPORT), Named Object Dictionary, Xdata, Layouts & Viewports,
 * UCS/OCS, System Variables, Undo groups & snapshots, Clipboard, and Multi-Document host.
 * Plain ES module, zero DOM or Node dependencies.
 */
import {
  NIL, cons, arrayToList, listToArray, makeInt, makeReal, makeStr, makeEname,
  dxfValToLisp, lispToDxfVal, isNil, isNum, LispError, StepLimitError
} from './types.mjs';
import { getDxfValue, getAllDxfValues, vNorm, vCross, dist3, normAngle } from './geometry.mjs';
import { wcmatch } from './selection.mjs';
import { createEmptyEvalGraph, cloneEvalGraph, buildDynamicPropsForBlock, evaluateInsertToWorldDxf } from './dynamic-blocks.mjs';

export function cloneDxfPairs(pairs) {
  return pairs.map(([c, v]) => [c, Array.isArray(v) ? [...v] : v]);
}

export class DrawingDatabase {
  constructor({ name = 'Drawing1.dwg', prefix = 'C:\\SDS_VFS\\WORK\\', titled = false, clockMs = null } = {}) {
    this.nextId = 1;
    this.nextHandle = 0x100;
    this.nextDrawOrder = 1;
    this.clockMs = clockMs;
    this.saved = !titled ? false : true;

    // Entities by numeric id (table objects also get numeric ids so tblobjname/entget/entmod work identically!)
    this.entities = []; // ordered list of graphical + subentity records
    this.entityMap = new Map(); // id -> record
    this.handleMap = new Map(); // uppercase hex handle -> record

    // Symbol tables: Map<UPPERCASE_NAME, tableRecord>
    this.tables = {
      LAYER: new Map(),
      BLOCK: new Map(),
      LTYPE: new Map(),
      STYLE: new Map(),
      DIMSTYLE: new Map(),
      APPID: new Map(),
      UCS: new Map(),
      VIEW: new Map(),
      VPORT: new Map()
    };
    this.tableIterators = new Map(); // tableName -> { keys, index }

    // Named Object Dictionary & sub-dictionaries
    this.dictionaries = new Map(); // id -> { id, handle, name, entries: Map<UPPER, { key, enameId }> }
    this.tableExtDicts = new Map(); // table/collection key -> dictId (for AcadObject.GetExtensionDictionary)
    this.namedObjDictId = this._createDictionary('NAMEDOBJDICT');
    this.layoutDictId = this._createDictionary('ACAD_LAYOUT');
    this.groupDictId = this._createDictionary('ACAD_GROUP');
    this.mleaderStyleDictId = this._createDictionary('ACAD_MLEADERSTYLE');
    this.tableStyleDictId = this._createDictionary('ACAD_TABLESTYLE', '20');
    this.mlineStyleDictId = this._createDictionary('ACAD_MLINESTYLE', '21');
    this.plotSettingsDictId = this._createDictionary('ACAD_PLOTSETTINGS', '22');
    this.plotStyleNameDictId = this._createDictionary('ACAD_PLOTSTYLENAME', '23');
    this.scaleListDictId = this._createDictionary('ACAD_SCALELIST', '24');
    this._dictSet(this.namedObjDictId, 'ACAD_LAYOUT', this.layoutDictId);
    this._dictSet(this.namedObjDictId, 'ACAD_GROUP', this.groupDictId);
    this._dictSet(this.namedObjDictId, 'ACAD_MLEADERSTYLE', this.mleaderStyleDictId);
    this._dictSet(this.namedObjDictId, 'ACAD_TABLESTYLE', this.tableStyleDictId);
    this._dictSet(this.namedObjDictId, 'ACAD_MLINESTYLE', this.mlineStyleDictId);
    this._dictSet(this.namedObjDictId, 'ACAD_PLOTSETTINGS', this.plotSettingsDictId);
    this._dictSet(this.namedObjDictId, 'ACAD_PLOTSTYLENAME', this.plotStyleNameDictId);
    this._dictSet(this.namedObjDictId, 'ACAD_SCALELIST', this.scaleListDictId);

    // Layouts ordered map: name -> { name, tabOrder, blockName, styleSheet, paperWidth, paperHeight, id }
    this.layouts = new Map();

    // Selection state
    this.impliedSelection = []; // pickfirst entity IDs
    this.previousSelection = []; // last selection set entity IDs
    this.clipboard = { basePoint: [0, 0, 0], entities: [] };

    // System Variables
    this.sysvars = new Map();
    this._initDefaultSysvars({ name, prefix, titled });

    // Standard default tables & layouts
    this._initDefaultTables();

    // Undo stack & group depth tracking
    this.undoGroups = []; // stack of snapshots for UNDO _Begin / _End
    this.undoMarks = [];  // stack of snapshots for UNDO _Mark / _Back
    this.undoHistory = []; // completed undoable snapshots
    this.redoHistory = []; // undone snapshots for REDO
    this.lastErasedIds = []; // entity IDs removed by most recent ERASE or -BLOCK (for OOPS)
    this.plotConfigurations = new Map(); // Document.PlotConfigurations
    this.undoDepth = 0; // must be 0 at end of clean command!
    this.unmatchedEndUndoCount = 0;
    this.blockEditor = null; // active BEDIT session state
    this.modified = false;
    this.summaryInfo = {
      author: '', comments: '', hyperlinkBase: '', keywords: '',
      lastSavedBy: 'caduser', revisionNumber: '', subject: '', title: '',
      custom: new Map()
    };
  }

  _allocId() { return this.nextId++; }
  _allocHandle() { return (this.nextHandle++).toString(16).toUpperCase(); }

  _initDefaultSysvars({ name, prefix, titled }) {
    const defaults = {
      CMDECHO: 1,
      CLAYER: '0',
      CECOLOR: 'BYLAYER',
      CELTYPE: 'BYLAYER',
      CELWEIGHT: -1,
      OSMODE: 4133,
      TEXTSTYLE: 'Standard',
      TEXTSIZE: 2.5,
      DIMSTYLE: 'Standard',
      DIMSCALE: 1.0,
      DIMTIH: 1,
      DIMTOH: 1,
      DIMCLRD: 0,
      DIMCLRE: 0,
      DIMCLRT: 0,
      DIMDEC: 4,
      DIMADEC: 0,
      DIMTAD: 0,
      DIMJUST: 0,
      DIMBLK: '',
      DIMBLK1: '',
      DIMBLK2: '',
      DIMLDRBLK: '',
      DIMRND: 0.0,
      DIMZIN: 0,
      DIMAZIN: 0,
      DIMPOST: '',
      DIMAPOST: '',
      DIMALT: 0,
      DIMALTF: 25.4,
      DIMTOFL: 0,
      DIMSOXD: 0,
      DIMSE1: 0,
      DIMSE2: 0,
      DIMSD1: 0,
      DIMSD2: 0,
      DIMTIX: 0,
      DIMTMOVE: 0,
      DIMUPT: 0,
      DIMATFIT: 3,
      DIMLUNIT: 2,
      DIMAUNIT: 0,
      DIMFRAC: 0,
      DIMDSEP: '.',
      SELECTSIMILARMODE: 130,
      BLIPMODE: 0,
      MENUECHO: 0,
      APERTURE: 10,
      DELOBJ: 3,
      TRIMMODE: 1,
      DRAGMODE: 2,
      COORDS: 1,
      WORLDVIEW: 1,
      SPLFRAME: 0,
      PDMODE: 0,
      PDSIZE: 0.0,
      DONUTID: 0.5,
      DONUTOD: 1.0,
      HPNAME: 'ANSI31',
      HPSCALE: 1.0,
      HPANG: 0.0,
      HPASSOC: 1,
      HPBOUND: 1,
      HPLAYER: '.',
      HPGAPTOL: 0.0,
      CELTSCALE: 1.0,
      INSBASE: [0.0, 0.0, 0.0],
      LIMMIN: [0.0, 0.0],
      LIMMAX: [12.0, 9.0],
      LIMCHECK: 0,
      GRIDUNIT: [0.5, 0.5],
      SNAPBASE: [0.0, 0.0],
      SNAPANG: 0.0,
      AUTOSNAP: 63,
      POLARMODE: 0,
      POLARANG: Math.PI / 2,
      DYNMODE: 3,
      ISAVEBAK: 1,
      MAXSORT: 1000,
      SORTENTS: 127,
      DIMASSOC: 2,
      DIMASO: 1,
      DIMSHO: 1,
      PICKADD: 2,
      PICKAUTO: 5,
      PICKDRAG: 2,
      ATTDIA: 1,
      LASTPOINT: [0.0, 0.0, 0.0],
      BACKGROUNDPLOT: 2,
      NOMUTT: 0,
      SECURELOAD: 1,
      GRIDMODE: 0,
      MODEMACRO: '',
      TRUSTEDPATHS: 'C:\\SDS_VFS\\WORK;C:\\SDS_VFS\\SUPPORT',
      QAFLAGS: 0,
      LASTPROMPT: '',
      PROXYNOTICE: 1,
      EDGEMODE: 0,
      CMDNAMES: '',
      VIEWDIR: [0.0, 0.0, 1.0],
      DIMLWD: -2,
      DIMLWE: -2,
      USERR1: 0.0, USERR2: 0.0, USERR3: 0.0, USERR4: 0.0, USERR5: 0.0,
      USERI1: 0, USERI2: 0, USERI3: 0, USERI4: 0, USERI5: 0,
      USERS1: '', USERS2: '', USERS3: '', USERS4: '', USERS5: '',
      PICKSTYLE: 1,
      PROXYSHOW: 1,
      FIELDDISPLAY: 1,
      DYNPICOORDS: 0,
      DIMTXSTY: 'Standard',
      DIMTFILL: 0,
      DIMTFILLCLR: 0,
      DIMDLI: 0.38,
      NAVVCUBEDISPLAY: 3,
      TARGET: [0.0, 0.0, 0.0],
      UCSICON: 3,
      UCSNAME: '',
      HPCOLOR: '.',
      FLATLAND: 0,
      VIEWMODE: 0,
      DWGCODEPAGE: 'ANSI_1252',
      SYSCODEPAGE: 'ANSI_1252',
      PUBLISHCOLLATE: 1,
      SDI: 0,
      CETRANSPARENCY: 'ByLayer',
      TPSTATE: 0,
      ADCSTATE: 0,
      CLEANSCREENSTATE: 0,
      RIBBONSTATE: 1,
      CLISTATE: 1,
      ERSTATE: 0,
      SSMSTATE: 0,
      LAYERDLGMODE: 1,
      XLOADCTL: 2,
      DEMANDLOAD: 3,
      OSNAPZ: 0,
      PLINETYPE: 2,
      LOGFILEPATH: 'C:\\SDS_VFS\\TEMP\\',
      FONTALT: 'simplex.shx',
      HPDRAWORDER: 3,
      XREFTYPE: 0,
      ANNOAUTOSCALE: -4,
      HPMAXLINES: 1000000,
      HPSEPARATE: 0,
      OSNAPNODELEGACY: 0,
      LAYERFILTERALERT: 2,
      REFEDITNAME: '',
      '3DOSMODE': 11,
      SOLIDHIST: 1,
      PAPERUPDATE: 0,
      FIELDEVAL: 31,
      WSAUTOSAVE: 0,
      TIMEZONE: -8000,
      PARAMETERCOPYMODE: 1,
      HPISLANDDETECTIONMODE: 1,
      NAVVCUBESIZE: 4,
      VIEWUPDATEAUTO: 1,
      GEOMAPMODE: 0,
      BLOCKCREATEMODE: 0,
      TEXTEDITMODE: 0,
      SAVEFILEPATH: 'C:\\SDS_VFS\\TEMP\\',
      RECOVERYMODE: 2,
      LAYLOCKFADECTL: 50,
      PUBLISHALLSHEETS: 1,
      LWUNITS: 1,
      HPANNOTATIVE: 0,
      OFFSETGAPTYPE: 0,
      CURSORSIZE: 5,
      SELECTIONPREVIEW: 3,
      PLINECONVERTMODE: 0,
      TDUSRTIMER: 0.0,
      UNITMODE: 0,
      OSOPTIONS: 3,
      DIMDLE: 0.0,
      DIMCEN: 0.09,
      ISAVEPERCENT: 50,
      SELECTIONEFFECT: 1,
      SELECTIONEFFECTCOLOR: 0,
      DIMLAYER: '.',
      PROJMODE: 1,
      WRITESTAT: 1,
      SURFTAB1: 6,
      SURFTAB2: 6,
      ISOLINES: 4,
      FACETRES: 0.5,
      VIEWTWIST: 0.0,
      LASTPT3D: [0.0, 0.0, 0.0],
      WSCURRENT: 'Drafting & Annotation',
      TDINDWG: 0.01,
      TDCREATE: 2461398.5,
      TDUPDATE: 2461398.5,
      LOGFILEMODE: 0,
      SRCHPATH: 'C:\\SDS_VFS\\WORK;C:\\SDS_VFS\\SUPPORT',
      PLOTID: '',
      STARTUP: 3,
      BINDTYPE: 0,
      SYSMON: 1,
      ANNOALLVISIBLE: 1,
      PERSPECTIVE: 0,
      GRIPBLOCK: 0,
      XDWGFADECTL: 50,
      EXPLMODE: 1,
      DYNMODE: 3,
      DYNPROMPT: 1,
      CLEANSCREENSTATE: 0,
      TOOLTIPS: 1,
      CHAMFERC: 0.0,
      CHAMFERD: 0.0,
      CHAMMODE: 0,
      RIBBONSTATE: 1,
      PICKBOX: 3,
      APERTURE: 10,
      GRIPSIZE: 5,
      GRIPS: 2,
      TRACEWID: 0.05,
      VERNUM: 'T.53.0.0',
      _VERNUM: 'T.53.0.0',
      REMEMBERFOLDERS: 1,
      ROLLOVERTIPS: 1,
      WHIPTHREAD: 1,
      NAVBARDISPLAY: 1,
      GRIDDISPLAY: 3,
      GRIDMAJOR: 5,
      GRIDSTYLE: 0,
      LENSLENGTH: 50.0,
      TEXTALLCAPS: 0,
      ZOOMWHEEL: 0,
      POPUPS: 1,
      MBUTTONPAN: 1,
      MEASUREINIT: 0,
      ONLINEUSERNAME: '',
      CMDLNTEXT: 'Command:',
      OPMSTATE: 0,
      HPORIGINMODE: 0,
      HPORIGIN: [0.0, 0.0],
      HPSPACE: 1.0,
      HPDOUBLE: 0,
      HPISLANDDETECTION: 1,
      TEXTEVAL: 0,
      MLEADERSCALE: 1.0,
      MENUBAR: 1,
      BLOCKEDITLOCK: 0,
      TRANSPARENCYDISPLAY: 1,
      PROMPTMENU: 0,
      SNAPSTYL: 0,
      SPLINETYPE: 6,
      SPLINESEGS: 8,
      DIMSAH: 0,
      DIMTOL: 0,
      DIMANNO: 0,
      DIMJOGANG: Math.PI / 4,
      DIMARCSYM: 0,
      DIMLIM: 0,
      DIMLTEX1: 'ByBlock',
      DIMLTEX2: 'ByBlock',
      DIMLTYPE: 'ByBlock',
      DIMTXTDIRECTION: 0,
      SELECTIONMODES: 3,
      HANDLES: 1,
      MENUNAME: 'acad',
      MENUCTL: 1,
      LISPINIT: 1,
      HPQUICKPREVIEW: 1,
      AFLAGS: 16,
      ZOOMFACTOR: 60,
      CROSSINGAREACOLOR: 3,
      WINDOWAREACOLOR: 5,
      SELECTIONAREAOPACITY: 25,
      INTELLIGENTUPDATE: 20,
      LAYERMANAGERSTATE: 0,
      LAYOUTREGENCTL: 2,
      LAYOUTCREATEVIEWPORT: 1,
      OSNAPHATCH: 0,
      OSNAPCOORD: 2,
      LOGFILENAME: 'C:\\SDS_VFS\\WORK\\acad.log',
      PLOTTRANSPARENCYOVERRIDE: 1,
      SAVENAME: 'C:\\SDS_VFS\\WORK\\drawing.dwg',
      MESHTYPE: 1,
      UCSDETECT: 1,
      PELLIPSE: 0,
      TRIMEXTENDMODE: 1,
      ACADLSPASDOC: 0,
      SETBYLAYERMODE: 127,
      QPMODE: 0,
      CPLOTSTYLE: 'ByLayer',
      SKPOLY: 0,
      CIRCLERAD: 0.0,
      PLIMMIN: [0.0, 0.0],
      PLIMMAX: [12.0, 9.0],
      EXTNAMES: 1,
      XFADECTL: 50,
      SNAPISOPAIR: 0,
      FONTMAP: 'acad.fmp',
      VPMAXSTATE: 0,
      DEFLPLSTYLE: 'ByColor',
      APPAUTOLOAD: 14,
      UNDOMARKS: 0,
      FINGERPRINTGUID: '{A1B2C3D4-E5F6-4708-9A0B-1C2D3E4F5A6B}',
      _PKSER: '000-00000000',
      PLOTSTYLEPATH: 'C:\\SDS_VFS\\SUPPORT',
      COLORBOOKPATH: 'C:\\SDS_VFS\\SUPPORT',
      TEMPLATEPATH: 'C:\\SDS_VFS\\SUPPORT',
      ANNOMONITOR: -2,
      SHORTCUTMENU: 11,
      DWGWRITE: 1,
      DIMTOLJ: 1,
      DIMALTD: 2,
      DIMFIT: 3,
      DIMTZIN: 0,
      DIMALTZ: 0,
      DIMALTTZ: 0,
      DIMUNIT: 2,
      DIMTDEC: 4,
      LIGHTINGUNITS: 2,
      TRUSTEDDOMAINS: '',
      SELECTIONOFFSCREEN: 1,
      POLARADDANG: '',
      STARTMODE: 1,
      INDEXCTL: 0,
      GRIPOBJLIMIT: 100,
      DYNPIFORMAT: 0,
      DYNPIVIS: 1,
      DYNDIGRIP: 31,
      DYNDIVIS: 1,
      PREVIEWFILTER: 7,
      BCONSTATUSMODE: 0,
      BDEPENDENCYHIGHLIGHT: 1,
      BTMARKDISPLAY: 1,
      BVMODE: 0,
      ATTIPE: 0,
      GRIPCONTOUR: 251,
      GRIPDYNCOLOR: 140,
      HPTRANSPARENCY: '.',
      HPINHERIT: 0,
      DIMALTU: 2,
      DIMALTTD: 2,
      DIMTP: 0.0,
      DIMTM: 0.0,
      DIMTSZ: 0.0,
      DIMTVP: 0.0,
      DIMTFAC: 1.0,
      DIMALTRND: 0.0,
      LOFTNORMALS: 1,
      LOFTPARAM: 7,
      PROXYGRAPHICS: 1,
      CGEOCS: '',
      USERS5: '',
      LTSCALE: 1.0,
      PSLTSCALE: 1,
      MSLTSCALE: 1,
      MEASUREMENT: 0,
      CANNOSCALE: '1:1',
      CANNOSCALEVALUE: 1.0,
      SAVETIME: 10,
      MIRRTEXT: 0,
      ATTMODE: 1,
      OLEFRAME: 2,
      OLEQUALITY: 3,
      OLEHIDE: 0,
      OLESTARTUP: 0,
      SHADEDGE: 3,
      SHADEDIF: 70,
      VSCURRENT: '2dWireframe',
      FILLMODE: 1,
      QTEXTMODE: 0,
      EPDFSHX: 0,
      PDFSHX: 1,
      PLINEWID: 0.0,
      PLINEGEN: 0,
      LWDISPLAY: 0,
      LWDEFAULT: 25,
      DRAWORDERCTL: 3,
      INSNAME: '',
      WIPEOUTFRAME: 1,
      IMAGEFRAME: 1,
      FRAME: 3,
      PDFFRAME: 1,
      XCLIPFRAME: 2,
      REGENMODE: 1,
      OBJECTISOLATIONMODE: 0,
      CMLSTYLE: 'STANDARD',
      CMLSCALE: 1.0,
      CMLJUST: 0,
      REVCLOUDMINARCLENGTH: 0.5,
      REVCLOUDMAXARCLENGTH: 0.5,
      TILEMODE: 1,
      CTAB: 'Model',
      CVPORT: 2,
      UCSORG: [0.0, 0.0, 0.0],
      UCSXDIR: [1.0, 0.0, 0.0],
      UCSYDIR: [0.0, 1.0, 0.0],
      UCSFOLLOW: 0,
      UCSVIEW: 1,
      PICKFIRST: 1,
      PICKBOX: 5,
      COPYMODE: 0,
      PEDITACCEPT: 0,
      FILEDIA: 1,
      EXPERT: 0,
      SELECTIONCYCLING: 2,
      DYNPROMPT: 1,
      VISRETAIN: 1,
      VISRETAINMODE: 0,
      LAYEREVALCTL: 1,
      FILETABPREVIEW: 1,
      FILETABTHUMBHOVER: 1,
      POLYSIDES: 4,
      SHPNAME: '',
      LAYERNOTIFY: 0,
      XREFNOTIFY: 2,
      PSTYLEMODE: 1,
      BLOCKEDITOR: 0,
      BACTIONBARMODE: 0,
      INSUNITSDEFSOURCE: 0,
      INSUNITSDEFTARGET: 0,
      CMDDIA: 1,
      ATTREQ: 1,
      CMDACTIVE: 0,
      ERRNO: 0,
      DWGTITLED: titled ? 1 : 0,
      MYDOCUMENTSPREFIX: 'C:\\SDS_VFS\\WORK\\',
      ROAMABLEROOTPREFIX: 'C:\\SDS_VFS\\SUPPORT\\',
      LOCALROOTPREFIX: 'C:\\SDS_VFS\\SUPPORT\\',
      TEMPPREFIX: 'C:\\SDS_VFS\\TEMP\\',
      ACADPREFIX: 'C:\\SDS_VFS\\WORK;C:\\SDS_VFS\\LISP;C:\\SDS_VFS\\SUPPORT;C:\\SDS_VFS\\TEMP',
      DBMOD: 0,
      UNDOCTL: 53,
      INSUNITS: 2, // Feet (standard US traffic engineering plans)
      LUNITS: 2,
      LUPREC: 4,
      AUNITS: 0,
      AUPREC: 4,
      ANGBASE: 0.0,
      ANGDIR: 0,
      FILLETRAD: 0.0,
      OFFSETDIST: -1.0,
      LISPSYS: 2,
      CHAMFERA: 0.0,
      CHAMFERB: 0.0,
      ELEVATION: 0.0,
      THICKNESS: 0.0,
      AREA: 0.0,
      PERIMETER: 0.0,
      DISTANCE: 0.0,
      LASTANGLE: 0.0,
      ORTHOMODE: 0,
      SNAPMODE: 0,
      SNAPUNIT: [0.5, 0.5],
      HIGHLIGHT: 1,
      APERTURE: 10,
      PICKBOX: 3,
      DIMTXT: 0.18,
      DIMASZ: 0.18,
      DIMEXO: 0.0625,
      DIMEXE: 0.18,
      DIMGAP: 0.09,
      DIMDEC: 4,
      DIMLUNIT: 2,
      DIMLFAC: 1.0,
      DIMSTYLE: 'Standard',
      DIMASSOC: 2,
      DIMUPT: 0,
      DIMTOFL: 0,
      DIMTIX: 0,
      DIMSOXD: 0,
      DIMSD1: 0,
      DIMSD2: 0,
      DIMSE1: 0,
      DIMSE2: 0,
      DIMPOST: '',
      DIMAPOST: '',
      DIMBLK: '',
      DIMBLK1: '',
      DIMBLK2: '',
      DIMLDRBLK: '',
      DIMTXSTY: 'Standard',
      DIMLWD: -2,
      DIMLWE: -2,
      DIMRND: 0.0,
      DIMFXL: 1.0,
      DIMFXLON: 0,
      DIMJUST: 0,
      DIMTAD: 0,
      DIMATFIT: 3,
      DIMTMOVE: 0,
      DIMADEC: 0,
      DIMAUNIT: 0,
      DIMAZIN: 0,
      DIMFRAC: 0,
      DIMDSEP: '.',
      MTEXTCOLUMN: 2,
      MTEXTED: 'Internal',
      MTJIGSTRING: 'abc',
      CTRANSPARENCY: 'ByLayer',
      DIMMZF: 100.0,
      SECUREREMOTEACCESS: 1,
      DRAGP1: 5000,
      DRAGP2: 10,
      PDFIMPORTFILTER: 15,
      PDFIMPORTMODE: 15,
      PDFIMPORTLAYERS: 0,
      DTEXTED: 2,
      LAYEREVAL: 0,
      VTDURATION: 750,
      VTFPS: 7,
      REVCLOUDLAYER: '',
      REVCLOUDSCALEMODE: 0,
      MYDOCUMENTS: 'C:\\SDS_VFS\\HOME\\Documents',
      BACKGROUNDCOLOR: 0,
      MIRRHATCH: 0,
      SKETCHINC: 0.1,
      TSTACKALIGN: 1,
      TSTACKSIZE: 70,
      WHIPARC: 0,
      DISPSILH: 0,
      PSVPSCALE: 0.0,
      TSPACETYPE: 1,
      TSPACEFAC: 1.0,
      MTEXTFIXED: 2,
      TEXTFILL: 1,
      TEXTQLTY: 50,
      CMLEADERSTYLE: 'Standard',
      CTABLESTYLE: 'Standard',
      VISUALSTYLE: '2dWireframe',
      PROGRAM: 'acad',
      PRODUCT: 'AutoCAD',
      PLATFORM: 'Microsoft Windows NT Version 10.0 (x64)',
      LOGINNAME: 'caduser',
      LOCALE: 'ENU',
      CPROFILE: '<<Unnamed Profile>>',
      VSMIN: [0.0, 0.0, 0.0],
      VSMAX: [200.0, 150.0, 0.0],
      EXTMIN: [0.0, 0.0, 0.0],
      EXTMAX: [120.0, 60.0, 0.0],
      LIMMIN: [0.0, 0.0],
      LIMMAX: [12.0, 9.0],
      VIEWSIZE: 200.0,
      VIEWCTR: [100.0, 50.0, 0.0],
      SCREENSIZE: [1200.0, 800.0],
      TEMPPREFIX: 'C:\\SDS_VFS\\TEMP\\',
      DWGPREFIX: prefix,
      DWGNAME: name,
      ACADVER: '24.3s (LMS Tech)',
      SSFOUND: ''
    };
    for (const [k, v] of Object.entries(defaults)) {
      this.sysvars.set(k, v);
    }
  }

  _initDefaultTables() {
    this.ensureLayer('0', { color: 7, linetype: 'Continuous', flags: 0, plottable: 1, lineweight: -3 });
    this.ensureLinetype('Continuous', { description: 'Solid line', pattern: [] });
    this.ensureLinetype('DASHED', { description: 'Dashed __ __ __', pattern: [0.5, -0.25] });
    this.ensureLinetype('CENTER', { description: 'Center ____ _ ____', pattern: [1.25, -0.25, 0.25, -0.25] });
    this.ensureLinetype('HIDDEN', { description: 'Hidden _ _ _ _', pattern: [0.25, -0.125] });
    this.ensureLinetype('PHANTOM', { description: 'Phantom _____ _ _', pattern: [1.25, -0.25, 0.25, -0.25, 0.25, -0.25] });
    this.ensureStyle('Standard', { font: 'txt.shx', height: 0.0, widthFactor: 1.0 });
    this.ensureDimStyle('Standard');
    this.registerAppId('ACAD');
    this.ensureBlock('*Model_Space', { isLayout: true, layoutName: 'Model' });
    this.ensureBlock('*Paper_Space', { isLayout: true, layoutName: 'Layout1' });
    this.ensureLayout('Model', { tabOrder: 0, blockName: '*Model_Space' });
    this.ensureLayout('Layout1', { tabOrder: 1, blockName: '*Paper_Space' });

    // Standard default dictionary style entries present in every fresh AutoCAD drawing (fixed low handles preserve nextHandle)
    const stdMl = this.addNonGraphical([[0, 'MLEADERSTYLE'], [100, 'AcDbMLeaderStyle'], [3, 'Standard'], [1, 'Standard'], [40, 0.18], [45, 0.18], [170, 2]], '25');
    stdMl.mleaderStyle = { name: 'Standard', description: '' };
    this._dictSet(this.mleaderStyleDictId, 'Standard', stdMl.id);
    const stdTs = this.addNonGraphical([[0, 'TABLESTYLE'], [100, 'AcDbTableStyle'], [3, 'Standard'], [1, 'Standard'], [40, 0.06], [41, 0.06]], '26');
    stdTs.tableStyle = { name: 'Standard', description: '', horzCellMargin: 0.06, vertCellMargin: 0.06 };
    this._dictSet(this.tableStyleDictId, 'Standard', stdTs.id);
    const stdMline = this.addNonGraphical([[0, 'MLINESTYLE'], [100, 'AcDbMlineStyle'], [2, 'Standard'], [3, ''], [70, 0], [71, 2]], '27');
    this._dictSet(this.mlineStyleDictId, 'Standard', stdMline.id);
    const stdPs = this.addNonGraphical([[0, 'ACDBPLACEHOLDER']], '28');
    this._dictSet(this.plotStyleNameDictId, 'Normal', stdPs.id);
    const stdScale = this.addNonGraphical([[0, 'SCALE'], [300, '1:1'], [140, 1.0], [141, 1.0], [290, 1]], '29');
    this._dictSet(this.scaleListDictId, 'A0', stdScale.id);
    this.modified = false;
  }

  _createDictionary(name, fixedHandle = null) {
    const id = this._allocId();
    const handle = fixedHandle ? String(fixedHandle).toUpperCase() : this._allocHandle();
    const dict = {
      id,
      handle,
      isDict: true,
      name,
      entries: new Map(),
      dxf: [[0, 'DICTIONARY'], [5, handle], [100, 'AcDbDictionary']]
    };
    this.dictionaries.set(id, dict);
    this.entityMap.set(id, dict);
    this.handleMap.set(handle, dict);
    return id;
  }

  _dictSet(dictId, key, targetId) {
    const dict = this.dictionaries.get(dictId);
    if (!dict) return;
    dict.entries.set(key.toUpperCase(), { key, enameId: targetId });
  }

  getOrCreateSubDictionary(name) {
    const nod = this.dictionaries.get(this.namedObjDictId);
    const key = String(name).toUpperCase();
    const existing = nod?.entries.get(key);
    if (existing && this.dictionaries.has(existing.enameId)) {
      return this.dictionaries.get(existing.enameId);
    }
    const id = this._createDictionary(String(name));
    this._dictSet(this.namedObjDictId, String(name), id);
    return this.dictionaries.get(id);
  }

  addNonGraphical(pairs, fixedHandle = null) {
    const type = String(getDxfValue(pairs, 0) || 'XRECORD').toUpperCase();
    const id = this._allocId();
    const handle = fixedHandle ? String(fixedHandle).toUpperCase() : this._allocHandle();
    const rec = {
      id, handle, isNonGraphical: true, deleted: false,
      dxf: [[0, type], [5, handle], ...pairs.filter(([c]) => c !== 0 && c !== 5)],
      xdata: new Map()
    };
    this.entityMap.set(id, rec);
    this.handleMap.set(handle, rec);
    this.modified = true;
    return rec;
  }

  dictAdd(dictId, key, targetId) {
    const dict = this.dictionaries.get(Number(dictId));
    if (!dict) return null;
    const k = String(key);
    if (dict.entries.has(k.toUpperCase())) return null;
    dict.entries.set(k.toUpperCase(), { key: k, enameId: Number(targetId) });
    this.modified = true;
    return Number(targetId);
  }

  dictRemove(dictId, key) {
    const dict = this.dictionaries.get(Number(dictId));
    if (!dict) return null;
    const rec = dict.entries.get(String(key).toUpperCase());
    if (!rec) return null;
    dict.entries.delete(String(key).toUpperCase());
    this.modified = true;
    return rec.enameId;
  }

  dictRename(dictId, oldKey, newKey) {
    const dict = this.dictionaries.get(Number(dictId));
    if (!dict) return null;
    const ok = String(oldKey).toUpperCase();
    const nk = String(newKey);
    const rec = dict.entries.get(ok);
    if (!rec || dict.entries.has(nk.toUpperCase())) return null;
    dict.entries.delete(ok);
    dict.entries.set(nk.toUpperCase(), { key: nk, enameId: rec.enameId });
    this.modified = true;
    return nk;
  }

  // ---- System Variables ----

  getSysvar(name) {
    const k = String(name).toUpperCase();
    if (k === 'CDATE') return this._computeCdate();
    if (k === 'DATE') return this._computeJulianDate();
    if (k === 'MILLISECS') return ((this.clockMs ?? Date.now()) >>> 0) & 0x7fffffff;
    if (k === 'CPUTICKS') {
      this._cpuTickOffset = (this._cpuTickOffset || 0) + 137;
      if (this.clockMs != null) return this.clockMs * 1000.0 + this._cpuTickOffset;
      return Date.now() * 1000.0 + this._cpuTickOffset;
    }
    if (k === 'WORLDUCS') {
      const o = this.sysvars.get('UCSORG') || [0, 0, 0];
      const x = this.sysvars.get('UCSXDIR') || [1, 0, 0];
      const y = this.sysvars.get('UCSYDIR') || [0, 1, 0];
      const isW = Math.hypot(o[0] || 0, o[1] || 0, o[2] || 0) < 1e-9 &&
                  Math.abs((x[0] ?? 1) - 1) < 1e-9 && Math.abs(x[1] || 0) < 1e-9 && Math.abs(x[2] || 0) < 1e-9 &&
                  Math.abs(y[0] || 0) < 1e-9 && Math.abs((y[1] ?? 1) - 1) < 1e-9 && Math.abs(y[2] || 0) < 1e-9;
      return isW ? 1 : 0;
    }
    if (k === 'DBMOD') return this.modified ? 1 : 0;
    if (k === 'UNDOCTL') {
      const base = Number(this.sysvars.get('UNDOCTL') ?? 53) & ~8;
      return this.undoDepth > 0 ? (base | 8) : base;
    }
    if (this.sysvars.has(k)) {
      const v = this.sysvars.get(k);
      return Array.isArray(v) ? [...v] : v;
    }
    return undefined;
  }

  setSysvar(name, value) {
    const k = String(name).toUpperCase();
    if (k === 'CLAYER') {
      const s = String(value);
      if (!this.tables.LAYER.has(s.toUpperCase())) {
        throw new LispError(`AutoCAD variable setting rejected: "CLAYER" "${s}" (layer does not exist)`);
      }
      this.sysvars.set('CLAYER', this.tables.LAYER.get(s.toUpperCase()).name);
      return this.sysvars.get('CLAYER');
    }
    if (k === 'CTAB') {
      const s = String(value);
      const found = [...this.layouts.values()].find(l => l.name.toUpperCase() === s.toUpperCase());
      if (!found) throw new LispError(`AutoCAD variable setting rejected: "CTAB" "${s}"`);
      this.sysvars.set('CTAB', found.name);
      this.sysvars.set('TILEMODE', found.name.toUpperCase() === 'MODEL' ? 1 : 0);
      this.sysvars.set('CVPORT', found.name.toUpperCase() === 'MODEL' ? 2 : 1);
      return found.name;
    }
    if (k === 'TILEMODE') {
      const n = Number(value) ? 1 : 0;
      this.sysvars.set('TILEMODE', n);
      if (n === 1) {
        this.sysvars.set('CTAB', 'Model');
        this.sysvars.set('CVPORT', 2);
      } else {
        const ps = [...this.layouts.values()].find(l => l.name.toUpperCase() !== 'MODEL');
        if (ps) this.sysvars.set('CTAB', ps.name);
        this.sysvars.set('CVPORT', 1);
      }
      return n;
    }
    if (k === 'CVPORT') {
      const n = Math.trunc(Number(value));
      this.sysvars.set('CVPORT', n);
      if (this.getSysvar('TILEMODE') === 0 && n > 1) {
        const ctab = String(this.getSysvar('CTAB') || '').toUpperCase();
        const vp = this.getTopLevelEntities().find(e =>
          getDxfValue(e.dxf, 0) === 'VIEWPORT' &&
          String(e.space || '').toUpperCase() === ctab &&
          Number(getDxfValue(e.dxf, 69)) === n
        );
        if (vp) {
          const ctr = getDxfValue(vp.dxf, 12);
          const vh = getDxfValue(vp.dxf, 45);
          const tw = getDxfValue(vp.dxf, 51);
          if (Array.isArray(ctr)) this.sysvars.set('VIEWCTR', [ctr[0] ?? 0, ctr[1] ?? 0, ctr[2] ?? 0]);
          if (typeof vh === 'number' && vh > 0) this.sysvars.set('VIEWSIZE', vh);
          if (typeof tw === 'number') this.sysvars.set('VIEWTWIST', tw);
        }
      }
      return n;
    }
    this.sysvars.set(k, Array.isArray(value) ? [...value] : value);
    return value;
  }

  getUcs() {
    const org = this.sysvars.get('UCSORG') || [0, 0, 0];
    const xdir = vNorm(this.sysvars.get('UCSXDIR') || [1, 0, 0]);
    const ydir = vNorm(this.sysvars.get('UCSYDIR') || [0, 1, 0]);
    const zdir = vNorm(vCross(xdir, ydir));
    return { org, xdir, ydir, zdir };
  }

  setUcs(org, xdir, ydir) {
    const xn = vNorm(xdir);
    const zn = vNorm(vCross(xn, ydir));
    const yn = vNorm(vCross(zn, xn));
    this.sysvars.set('UCSORG', [org[0], org[1], org[2] || 0]);
    this.sysvars.set('UCSXDIR', xn);
    this.sysvars.set('UCSYDIR', yn);
  }

  _nowDate() {
    if (typeof this.clockMs === 'function') return new Date(this.clockMs());
    if (typeof this.clockMs === 'number') return new Date(this.clockMs);
    return new Date();
  }

  _computeCdate() {
    const d = this._nowDate();
    const y = d.getFullYear();
    const mo = d.getMonth() + 1;
    const da = d.getDate();
    const h = d.getHours();
    const mi = d.getMinutes();
    const s = d.getSeconds();
    const datePart = y * 10000 + mo * 100 + da;
    const timePart = (h * 10000 + mi * 100 + s) / 1e6;
    return datePart + timePart;
  }

  _computeJulianDate() {
    const d = this._nowDate();
    return (d.getTime() / 86400000) + 2440587.5;
  }

  // ---- Symbol Tables ----

  ensureLayer(name, opts = {}) {
    const key = String(name).toUpperCase();
    let rec = this.tables.LAYER.get(key);
    if (rec) {
      if (opts.color !== undefined) this._setTableCode(rec, 62, opts.color);
      if (opts.flags !== undefined) this._setTableCode(rec, 70, opts.flags);
      if (opts.linetype !== undefined) this._setTableCode(rec, 6, opts.linetype);
      if (opts.plottable !== undefined) this._setTableCode(rec, 290, opts.plottable ? 1 : 0);
      if (opts.lineweight !== undefined) this._setTableCode(rec, 370, opts.lineweight);
      return rec;
    }
    const id = this._allocId();
    const handle = this._allocHandle();
    const dxf = [
      [0, 'LAYER'],
      [5, handle],
      [100, 'AcDbSymbolTableRecord'],
      [100, 'AcDbLayerTableRecord'],
      [2, String(name)],
      [70, opts.flags ?? 0],
      [62, opts.color ?? 7],
      [6, opts.linetype ?? 'Continuous'],
      [290, opts.plottable !== undefined ? (opts.plottable ? 1 : 0) : 1],
      [370, opts.lineweight ?? -3]
    ];
    rec = { id, handle, isTableRecord: true, tableType: 'LAYER', name: String(name), dxf, xdata: new Map() };
    this.tables.LAYER.set(key, rec);
    this.entityMap.set(id, rec);
    this.handleMap.set(handle, rec);
    return rec;
  }

  ensureLinetype(name, opts = {}) {
    const key = String(name).toUpperCase();
    let rec = this.tables.LTYPE.get(key);
    if (rec) return rec;
    const id = this._allocId();
    const handle = this._allocHandle();
    const dxf = [
      [0, 'LTYPE'], [5, handle], [2, String(name)], [70, 0],
      [3, opts.description ?? ''], [72, 65], [73, (opts.pattern || []).length], [40, 0.0]
    ];
    rec = { id, handle, isTableRecord: true, tableType: 'LTYPE', name: String(name), pattern: opts.pattern || [], dxf, xdata: new Map() };
    this.tables.LTYPE.set(key, rec);
    this.entityMap.set(id, rec);
    this.handleMap.set(handle, rec);
    return rec;
  }

  ensureStyle(name, opts = {}) {
    const key = String(name).toUpperCase();
    let rec = this.tables.STYLE.get(key);
    if (rec) return rec;
    const id = this._allocId();
    const handle = this._allocHandle();
    const dxf = [
      [0, 'STYLE'], [5, handle], [2, String(name)], [70, 0],
      [40, opts.height ?? 0.0], [41, opts.widthFactor ?? opts.width ?? 1.0],
      [50, opts.oblique ?? 0.0], [71, 0], [42, 2.5], [3, opts.font ?? 'txt.shx'], [4, '']
    ];
    rec = { id, handle, isTableRecord: true, tableType: 'STYLE', name: String(name), dxf, xdata: new Map() };
    this.tables.STYLE.set(key, rec);
    this.entityMap.set(id, rec);
    this.handleMap.set(handle, rec);
    return rec;
  }

  ensureDimStyle(name) {
    const key = String(name).toUpperCase();
    let rec = this.tables.DIMSTYLE.get(key);
    if (rec) return rec;
    const id = this._allocId();
    const handle = this._allocHandle();
    const dxf = [[0, 'DIMSTYLE'], [5, handle], [2, String(name)], [70, 0]];
    rec = { id, handle, isTableRecord: true, tableType: 'DIMSTYLE', name: String(name), dxf, xdata: new Map() };
    this.tables.DIMSTYLE.set(key, rec);
    this.entityMap.set(id, rec);
    this.handleMap.set(handle, rec);
    return rec;
  }

  registerAppId(name) {
    const key = String(name).toUpperCase();
    let rec = this.tables.APPID.get(key);
    if (rec) return rec;
    const id = this._allocId();
    const handle = this._allocHandle();
    const dxf = [[0, 'APPID'], [5, handle], [2, String(name)], [70, 0]];
    rec = { id, handle, isTableRecord: true, tableType: 'APPID', name: String(name), dxf, xdata: new Map() };
    this.tables.APPID.set(key, rec);
    this.entityMap.set(id, rec);
    this.handleMap.set(handle, rec);
    return rec;
  }

  ensureBlock(name, opts = {}) {
    const key = String(name).toUpperCase();
    let rec = this.tables.BLOCK.get(key);
    if (rec) {
      if (opts.entities) rec.entities = opts.entities;
      if (opts.flags !== undefined) this._setTableCode(rec, 70, opts.flags);
      if (opts.isXref !== undefined) rec.isXref = opts.isXref;
      if (opts.isDynamic !== undefined) rec.isDynamic = opts.isDynamic;
      if (opts.evalGraph !== undefined) rec.evalGraph = opts.evalGraph ? cloneEvalGraph(opts.evalGraph) : null;
      if (opts.visibilityStates !== undefined) rec.visibilityStates = opts.visibilityStates;
      if (opts.comments !== undefined) rec.comments = opts.comments;
      if (rec.isDynamic && rec.evalGraph) this.syncDynamicBlockExtDict(rec);
      return rec;
    }
    const id = this._allocId();
    const handle = this._allocHandle();
    let flags = opts.flags ?? 0;
    if (opts.isXref) flags |= 4;
    if (String(name).startsWith('*') && !opts.isLayout) flags |= 1;
    const basePt = opts.basePoint || [0, 0, 0];
    const dxf = [
      [0, 'BLOCK'], [5, handle], [2, String(name)], [70, flags],
      [10, basePt]
    ];
    if (opts.isXref || opts.xrefPath || (flags & 4) === 4 || (flags & 8) === 8) {
      dxf.push([1, opts.xrefPath || '']);
    }
    rec = {
      id, handle, isTableRecord: true, tableType: 'BLOCK',
      name: String(name),
      basePoint: basePt,
      isLayout: !!opts.isLayout,
      layoutName: opts.layoutName || null,
      isXref: !!opts.isXref || (flags & 4) === 4 || (flags & 8) === 8,
      isOverlay: !!opts.isOverlay || (flags & 8) === 8,
      isUnloaded: !!opts.isUnloaded,
      xrefPath: opts.xrefPath || '',
      xrefState: opts.xrefState || (opts.isXref ? 'UNRESOLVED' : null),
      isDynamic: !!opts.isDynamic,
      evalGraph: opts.evalGraph ? cloneEvalGraph(opts.evalGraph) : null,
      visibilityStates: opts.visibilityStates || null,
      comments: opts.comments || '',
      insunits: opts.insunits ?? this.getSysvar('INSUNITS') ?? 0,
      entities: opts.entities || [], // array of internal entity records inside block definition
      dxf, xdata: new Map()
    };
    this.tables.BLOCK.set(key, rec);
    this.entityMap.set(id, rec);
    this.handleMap.set(handle, rec);
    if (rec.isDynamic && rec.evalGraph) this.syncDynamicBlockExtDict(rec);
    return rec;
  }

  /**
   * Populate authentic AutoCAD Extension Dictionary -> ACAD_ENHANCEDBLOCK -> BLOCK*PARAMETER
   * DXF objects on a dynamic block table record so (dictsearch (vla-getextensiondictionary blk) "ACAD_ENHANCEDBLOCK")
   * and standard visibility-parameter lookups (e.g. DXF 360 -> BLOCKVISIBILITYPARAMETER -> DXF 301) work natively.
   */
  syncDynamicBlockExtDict(blk) {
    if (!blk || !blk.isDynamic || !blk.evalGraph) return;
    const extKey = `BLOCK:${String(blk.name).toUpperCase()}`;
    let extDictId = this.tableExtDicts.get(extKey);
    if (extDictId === undefined || !this.dictionaries.has(extDictId)) {
      extDictId = this._createDictionary(`EXTDICT_${extKey}`);
      this.tableExtDicts.set(extKey, extDictId);
    }
    const typeMap = {
      VISIBILITY: 'BLOCKVISIBILITYPARAMETER',
      ROTATION: 'BLOCKROTATIONPARAMETER',
      LINEAR: 'BLOCKLINEARPARAMETER',
      FLIP: 'BLOCKFLIPPARAMETER',
      POINT: 'BLOCKPOINTPARAMETER',
      LOOKUP: 'BLOCKLOOKUPPARAMETER'
    };
    const graphPairs = [
      [0, 'ACAD_EVALUATION_GRAPH'],
      [100, 'AcDbEvalGraph']
    ];
    const params = Array.isArray(blk.evalGraph.parameters) ? blk.evalGraph.parameters : [];
    const hasVisParam = params.some(p => p && p.type === 'VISIBILITY');
    const allParams = [...params];
    if (!hasVisParam && blk.evalGraph.visibility) {
      allParams.push({
        type: 'VISIBILITY',
        name: blk.evalGraph.visibility.paramName || 'Visibility1',
        gripPoint: blk.evalGraph.visibility.gripPoint || [0, 0, 0]
      });
    }
    for (const p of allParams) {
      const pType = typeMap[String(p.type || '').toUpperCase()] || 'BLOCKPARAMETER';
      const pId = this._allocId();
      const pHandle = this._allocHandle();
      const pDxf = [
        [0, pType],
        [5, pHandle],
        [301, String(p.name || 'Parameter1')],
        [1010, p.gripPoint || p.basePoint || p.p1 || [0, 0, 0]]
      ];
      if (pType === 'BLOCKVISIBILITYPARAMETER' && blk.evalGraph.visibility?.states) {
        for (const st of blk.evalGraph.visibility.states) {
          pDxf.push([303, String(st.name || '')]);
        }
      }
      const pRec = { id: pId, handle: pHandle, deleted: false, isObjectRecord: true, dxf: pDxf, xdata: new Map() };
      this.entityMap.set(pId, pRec);
      this.handleMap.set(pHandle, pRec);
      graphPairs.push([360, pId]);
    }
    const gId = this._allocId();
    const gHandle = this._allocHandle();
    graphPairs.splice(1, 0, [5, gHandle]);
    const gRec = { id: gId, handle: gHandle, deleted: false, isObjectRecord: true, dxf: graphPairs, xdata: new Map() };
    this.entityMap.set(gId, gRec);
    this.handleMap.set(gHandle, gRec);
    this._dictSet(extDictId, 'ACAD_ENHANCEDBLOCK', gId);
  }

  ensureLayout(name, opts = {}) {
    const existing = [...this.layouts.values()].find(l => l.name.toUpperCase() === String(name).toUpperCase());
    if (existing) return existing;
    const id = this._allocId();
    const handle = this._allocHandle();
    const blockName = opts.blockName || (String(name).toUpperCase() === 'MODEL' ? '*Model_Space' : `*Paper_Space${this.layouts.size}`);
    this.ensureBlock(blockName, { isLayout: true, layoutName: String(name) });
    const rec = {
      id, handle, isLayoutRecord: true,
      name: String(name),
      tabOrder: opts.tabOrder ?? this.layouts.size,
      blockName,
      plotType: opts.plotType ?? (String(name).toUpperCase() === 'MODEL' ? 1 : 5),
      styleSheet: opts.styleSheet ?? 'monochrome.ctb',
      dxf: [[0, 'LAYOUT'], [5, handle], [1, String(name)], [71, opts.tabOrder ?? this.layouts.size]]
    };
    this.layouts.set(rec.name, rec);
    this.entityMap.set(id, rec);
    this.handleMap.set(handle, rec);
    this._dictSet(this.layoutDictId, rec.name, id);
    return rec;
  }

  ensureUcsRecord(name, org = [0, 0, 0], xdir = [1, 0, 0], ydir = [0, 1, 0]) {
    const key = String(name).toUpperCase();
    const id = this._allocId();
    const handle = this._allocHandle();
    const rec = {
      id, handle, isTableRecord: true, tableType: 'UCS', name: String(name),
      org: [...org], xdir: [...xdir], ydir: [...ydir],
      dxf: [[0, 'UCS'], [5, handle], [2, String(name)], [70, 0], [10, [...org]], [11, [...xdir]], [12, [...ydir]]],
      xdata: new Map()
    };
    this.tables.UCS.set(key, rec);
    this.entityMap.set(id, rec);
    this.handleMap.set(handle, rec);
    return rec;
  }

  ensureViewRecord(name, center = [0, 0, 0], height = 100, width = 150) {
    const key = String(name).toUpperCase();
    const id = this._allocId();
    const handle = this._allocHandle();
    const rec = {
      id, handle, isTableRecord: true, tableType: 'VIEW', name: String(name),
      center: [...center], height, width,
      dxf: [[0, 'VIEW'], [5, handle], [2, String(name)], [70, 0], [40, height], [41, width], [10, [center[0], center[1]]]],
      xdata: new Map()
    };
    this.tables.VIEW.set(key, rec);
    this.entityMap.set(id, rec);
    this.handleMap.set(handle, rec);
    return rec;
  }

  _setTableCode(rec, code, val) {
    const pair = rec.dxf.find(p => p[0] === code);
    if (pair) pair[1] = val;
    else rec.dxf.push([code, val]);
  }

  isLayerLocked(layerName) {
    const rec = this.tables.LAYER.get(String(layerName || '0').toUpperCase());
    if (!rec) return false;
    const flags = getDxfValue(rec.dxf, 70) || 0;
    return (flags & 4) === 4;
  }

  isLayerFrozen(layerName) {
    const rec = this.tables.LAYER.get(String(layerName || '0').toUpperCase());
    if (!rec) return false;
    const flags = getDxfValue(rec.dxf, 70) || 0;
    return (flags & 1) === 1;
  }

  isLayerOff(layerName) {
    const rec = this.tables.LAYER.get(String(layerName || '0').toUpperCase());
    if (!rec) return false;
    const color = getDxfValue(rec.dxf, 62);
    return color !== undefined && color < 0;
  }

  isLayerVisible(layerName) {
    return !this.isLayerFrozen(layerName) && !this.isLayerOff(layerName);
  }

  // ---- Entity CRUD ----

  /**
   * Add a new DXF entity from ordered [[code, val], ...] pairs.
   * Returns the created entity record.
   */
  addEntity(dxfPairs, opts = {}) {
    const maxEnts = this.maxEntities || 50000;
    if (this.entities.length >= maxEnts) {
      throw new StepLimitError(maxEnts, { file: '<db>', line: 0, stack: [] });
    }
    const pairs = cloneDxfPairs(dxfPairs);
    const type = String(getDxfValue(pairs, 0) || '').toUpperCase();
    if (!type) throw new LispError('entmake: missing DXF group 0 (entity type)');

    // Strip any incoming -1 / 5 / 330 so fresh ones are assigned (unless restoring snapshot)
    const clean = pairs.filter(([c]) => c !== -1 && c !== 5);
    const id = opts.id ?? this._allocId();
    const handle = opts.handle ?? this._allocHandle();

    // Ensure group 0 uppercase
    const p0 = clean.find(p => p[0] === 0);
    if (p0) p0[1] = type; else clean.unshift([0, type]);

    // Ensure handle (5) right after 0
    clean.splice(1, 0, [5, handle]);

    // Ensure layer (8)
    let layer = getDxfValue(clean, 8);
    if (!layer) {
      layer = this.getSysvar('CLAYER') || '0';
      clean.push([8, layer]);
    } else {
      // Auto-create layer if DXF import or entmake names a new layer
      this.ensureLayer(layer);
    }

    // Ensure space (67 / 410)
    const curSpace = opts.space || (this.getSysvar('TILEMODE') === 1 ? 'Model' : (this.getSysvar('CTAB') || 'Layout1'));
    const has67 = clean.some(p => p[0] === 67);
    const has410 = clean.some(p => p[0] === 410);
    const inPaper = curSpace.toUpperCase() !== 'MODEL';
    if (!has67) clean.push([67, inPaper ? 1 : 0]);
    if (!has410) clean.push([410, curSpace]);

    // Type-specific DXF defaults so AutoLISP commands reading standard groups never see missing required groups
    this._ensureTypeDefaults(type, clean);

    const initVpFrozen = opts.vpFrozenLayers
      ? new Set(opts.vpFrozenLayers)
      : (type === 'VIEWPORT' ? new Set() : null);
    if (initVpFrozen) {
      for (const [c, v] of clean) {
        if ((c === 331 || c === 341) && v != null) {
          if (typeof v === 'number') {
            const lyrRec = this.entityMap.get(v);
            if (lyrRec?.name) initVpFrozen.add(lyrRec.name);
          } else if (typeof v === 'string' && v.trim()) {
            initVpFrozen.add(v.trim());
          }
        }
      }
    }

    const record = {
      id,
      handle,
      deleted: false,
      drawOrder: opts.drawOrder ?? this.nextDrawOrder++,
      space: getDxfValue(clean, 410) || curSpace,
      dxf: clean,
      xdata: opts.xdata ? new Map(opts.xdata) : new Map(),
      dynamicProps: opts.dynamicProps ? opts.dynamicProps.map(p => ({ ...p })) : null,
      effectiveName: opts.effectiveName || null,
      subentities: opts.subentities ? [...opts.subentities] : null,
      parentId: opts.parentId ?? null,
      vpFrozenLayers: initVpFrozen
    };

    // If entity is created inside active Block Editor (or explicitly inBlockDef), attach to block definition
    if (opts.inBlockDef) {
      record.inBlockDef = true;
    } else if (this.isInBlockEditor() && !opts.forceModelSpace) {
      record.inBlockDef = true;
      this.blockEditor.block.entities.push(record);
    } else {
      this.entities.push(record);
    }
    this.entityMap.set(id, record);
    this.handleMap.set(handle, record);
    this.modified = true;
    return record;
  }

  _ensureTypeDefaults(type, pairs) {
    const has = c => pairs.some(p => p[0] === c);
    if (type === 'LINE') {
      if (!has(10)) pairs.push([10, [0, 0, 0]]);
      if (!has(11)) pairs.push([11, [0, 0, 0]]);
      if (!has(210)) pairs.push([210, [0, 0, 1]]);
    } else if (type === 'CIRCLE') {
      if (!has(10)) pairs.push([10, [0, 0, 0]]);
      if (!has(40)) pairs.push([40, 1.0]);
      if (!has(210)) pairs.push([210, [0, 0, 1]]);
    } else if (type === 'ARC') {
      if (!has(10)) pairs.push([10, [0, 0, 0]]);
      if (!has(40)) pairs.push([40, 1.0]);
      if (!has(50)) pairs.push([50, 0.0]);
      if (!has(51)) pairs.push([51, Math.PI]);
      // Per AutoCAD AcDbArc invariant: normalize StartAngle (50) and EndAngle (51) into [0, 2*PI)
      const TWO_PI = Math.PI * 2;
      const normA = (a) => { const m = Number(a) % TWO_PI; return m < 0 ? m + TWO_PI : m; };
      for (const p of pairs) {
        if (p[0] === 50 || p[0] === 51) p[1] = normA(p[1]);
      }
      if (!has(210)) pairs.push([210, [0, 0, 1]]);
    } else if (type === 'LWPOLYLINE') {
      const vcount = pairs.filter(p => p[0] === 10).length;
      // Per AutoCAD DXF spec, LWPOLYLINE header codes (90, 70, 43, 38, 39) MUST precede the first (10 . pt) vertex
      const firstVtx = pairs.findIndex(p => p[0] === 10);
      const insertAt = firstVtx >= 0 ? firstVtx : pairs.length;
      const missingHdr = [];
      if (!has(90)) missingHdr.push([90, vcount]);
      if (!has(70)) missingHdr.push([70, 0]);
      if (!has(43)) missingHdr.push([43, 0.0]);
      if (!has(38)) missingHdr.push([38, 0.0]);
      if (!has(39)) missingHdr.push([39, 0.0]);
      if (missingHdr.length > 0) pairs.splice(insertAt, 0, ...missingHdr);
      // Ensure every (10 . pt) vertex block carries (40 . sw) (41 . ew) (42 . bulge) per AutoCAD entget invariant
      for (let i = 0; i < pairs.length; i++) {
        if (pairs[i][0] !== 10) continue;
        let j = i + 1;
        let has40 = false, has41 = false, has42 = false;
        while (j < pairs.length && [40, 41, 42, 91].includes(pairs[j][0])) {
          if (pairs[j][0] === 40) has40 = true;
          else if (pairs[j][0] === 41) has41 = true;
          else if (pairs[j][0] === 42) has42 = true;
          j++;
        }
        const addV = [];
        if (!has40) addV.push([40, 0.0]);
        if (!has41) addV.push([41, 0.0]);
        if (!has42) addV.push([42, 0.0]);
        if (addV.length > 0) {
          pairs.splice(j, 0, ...addV);
          i = j + addV.length - 1;
        }
      }
      if (!has(210)) pairs.push([210, [0, 0, 1]]);
    } else if (type === 'POLYLINE') {
      if (!has(66)) pairs.push([66, 1]);
      if (!has(70)) pairs.push([70, 0]);
      if (!has(210)) pairs.push([210, [0, 0, 1]]);
    } else if (type === 'SPLINE') {
      const firstPt = pairs.findIndex(p => p[0] === 10 || p[0] === 11);
      const insertAt = firstPt >= 0 ? firstPt : pairs.length;
      const missingHdr = [];
      if (!has(70)) missingHdr.push([70, 0]);
      if (!has(71)) missingHdr.push([71, 3]);
      if (missingHdr.length > 0) pairs.splice(insertAt, 0, ...missingHdr);
      if (!has(210)) pairs.push([210, [0, 0, 1]]);
    } else if (type === 'TEXT') {
      if (!has(10)) pairs.push([10, [0, 0, 0]]);
      if (!has(11)) pairs.push([11, [0, 0, 0]]);
      if (!has(40)) pairs.push([40, this.getSysvar('TEXTSIZE') || 2.5]);
      if (!has(1)) pairs.push([1, '']);
      if (!has(50)) pairs.push([50, 0.0]);
      if (!has(41)) pairs.push([41, 1.0]);
      if (!has(7)) pairs.push([7, this.getSysvar('TEXTSTYLE') || 'Standard']);
      if (!has(71)) pairs.push([71, 0]);
      if (!has(72)) pairs.push([72, 0]);
      if (!has(73)) pairs.push([73, 0]);
      if (!has(210)) pairs.push([210, [0, 0, 1]]);
    } else if (type === 'MTEXT') {
      if (!has(10)) pairs.push([10, [0, 0, 0]]);
      if (!has(40)) pairs.push([40, this.getSysvar('TEXTSIZE') || 2.5]);
      if (!has(41)) pairs.push([41, 0.0]);
      if (!has(71)) pairs.push([71, 1]);
      if (!has(72)) pairs.push([72, 5]);
      if (!has(1)) pairs.push([1, '']);
      if (!has(3)) {
        const p1Idx = pairs.findIndex(([c]) => c === 1);
        if (p1Idx >= 0 && typeof pairs[p1Idx][1] === 'string' && pairs[p1Idx][1].length > 250) {
          const full = pairs[p1Idx][1];
          const chunks = [];
          let off = 0;
          while (full.length - off > 250) { chunks.push([3, full.slice(off, off + 250)]); off += 250; }
          chunks.push([1, full.slice(off)]);
          pairs.splice(p1Idx, 1, ...chunks);
        }
      }
      if (!has(7)) pairs.push([7, this.getSysvar('TEXTSTYLE') || 'Standard']);
      if (!has(50)) pairs.push([50, 0.0]);
      if (!has(90)) pairs.push([90, 0]);
      if (!has(45)) pairs.push([45, 1.5]);
      if (!has(210)) pairs.push([210, [0, 0, 1]]);
    } else if (type === 'INSERT') {
      if (!has(2)) pairs.push([2, '']);
      if (!has(10)) pairs.push([10, [0, 0, 0]]);
      if (!has(41)) pairs.push([41, 1.0]);
      if (!has(42)) pairs.push([42, 1.0]);
      if (!has(43)) pairs.push([43, 1.0]);
      if (!has(50)) pairs.push([50, 0.0]);
      if (!has(66)) pairs.push([66, 0]);
      if (!has(210)) pairs.push([210, [0, 0, 1]]);
    } else if (type === 'VIEWPORT') {
      if (!has(10)) pairs.push([10, [5, 5, 0]]);
      if (!has(40)) pairs.push([40, 10.0]);
      if (!has(41)) pairs.push([41, 8.0]);
      if (!has(69)) pairs.push([69, 2]);
      if (!has(90)) pairs.push([90, 0]); // bit 16384 = DisplayLocked
      if (!has(12)) pairs.push([12, [0, 0, 0]]);
      if (!has(45)) pairs.push([45, 100.0]);
    } else if (type === 'MULTILEADER') {
      if (!has(304)) pairs.push([304, '']);
      if (!has(40)) pairs.push([40, this.getSysvar('TEXTSIZE') || 2.5]);
      if (!has(42)) pairs.push([42, 0.0]); // text rotation
      if (!has(10)) pairs.push([10, [0, 0, 0]]); // arrow tip
      if (!has(12)) pairs.push([12, [10, 10, 0]]); // text location
      if (!has(292)) pairs.push([292, 0]); // background fill
    } else if (type === 'DIMENSION') {
      if (!has(1)) pairs.push([1, '']);
      if (!has(70)) pairs.push([70, 1]); // aligned
      if (!has(42)) {
        const flags = getDxfValue(pairs, 70) || 0;
        const dType = flags & 7;
        let meas = 0.0;
        if (dType === 3 || dType === 4) {
          const p10 = getDxfValue(pairs, 10), p15 = getDxfValue(pairs, 15);
          if (p10 && p15) meas = dist3(p10, p15);
        } else if (dType === 6) {
          const p13 = getDxfValue(pairs, 13) || [0, 0, 0];
          meas = Math.abs((flags & 64) ? p13[0] : p13[1]);
        } else if (dType === 2 || dType === 5) {
          const p13 = getDxfValue(pairs, 13), p14 = getDxfValue(pairs, 14), p15 = getDxfValue(pairs, 15);
          if (p13 && p14 && p15) {
            meas = normAngle(Math.atan2(p14[1] - p15[1], p14[0] - p15[0]) - Math.atan2(p13[1] - p15[1], p13[0] - p15[0]));
          }
        } else {
          const p13 = getDxfValue(pairs, 13), p14 = getDxfValue(pairs, 14);
          if (p13 && p14) {
            if (dType === 0) {
              const rot = getDxfValue(pairs, 50) || 0.0;
              meas = Math.abs((p14[0] - p13[0]) * Math.cos(rot) + (p14[1] - p13[1]) * Math.sin(rot));
            } else {
              meas = dist3(p13, p14);
            }
          }
        }
        pairs.push([42, meas]);
      }
    } else if (type === 'HATCH') {
      if (!has(2)) pairs.push([2, 'SOLID']);
      if (!has(70)) pairs.push([70, getDxfValue(pairs, 2) === 'SOLID' ? 1 : 0]);
      if (!has(41)) pairs.push([41, 1.0]);
      if (!has(52)) pairs.push([52, 0.0]);
      if (!has(71)) pairs.push([71, 0]); // associative
    }
  }

  getEntityById(id) {
    return this.entityMap.get(Number(id)) || null;
  }

  getEntityByHandle(handle) {
    return this.handleMap.get(String(handle).toUpperCase()) || null;
  }

  getActiveEntities() {
    return this.entities.filter(e => !e.deleted);
  }

  getTopLevelEntities() {
    return this.entities.filter(e => !e.deleted && !e.parentId);
  }

  entnext(afterId = null) {
    if (afterId === null || afterId === undefined) {
      for (const e of this.entities) {
        if (!e.deleted && !e.parentId) return e;
      }
      return null;
    }
    const cur = this.entityMap.get(Number(afterId));
    if (!cur) return null;
    // Block header entity (from tblobjname "BLOCK" name) -> traverse block definition entities!
    if (cur.isTableRecord && cur.tableType === 'BLOCK') {
      if (cur.isLayout) {
        const bUpper = String(cur.name || '').toUpperCase();
        const wantSpace = bUpper === '*MODEL_SPACE' ? 'MODEL' : (() => {
          const lay = [...this.layouts.values()].find(l => String(l.blockName || '').toUpperCase() === bUpper);
          return lay ? lay.name : null;
        })();
        for (const e of this.entities) {
          if (!e.deleted && !e.parentId && !e.inBlockDef && (!wantSpace || String(e.space || 'MODEL').toUpperCase() === String(wantSpace).toUpperCase())) return e;
        }
        return null;
      }
      if (cur.entities && cur.entities.length > 0) {
        for (const be of cur.entities) {
          if (!be.deleted) return be;
        }
      }
      return null;
    }
    // Entity inside a block definition -> advance to next entity in the same block definition (ends with nil at ENDBLK)
    if (cur.inBlockDef) {
      for (const blk of this.tables.BLOCK.values()) {
        const bidx = blk.entities.indexOf(cur);
        if (bidx >= 0) {
          for (let k = bidx + 1; k < blk.entities.length; k++) {
            if (!blk.entities[k].deleted) return blk.entities[k];
          }
          return null;
        }
      }
      return null;
    }
    // If cur has subentities (INSERT with ATTRIB or POLYLINE with VERTEX), step into first subentity!
    if (cur.subentities && cur.subentities.length > 0) {
      for (const sid of cur.subentities) {
        const sub = this.entityMap.get(sid);
        if (sub && !sub.deleted) return sub;
      }
    }
    // If cur is a subentity, step to next sibling subentity, else next top-level after parent!
    if (cur.parentId) {
      const parent = this.entityMap.get(cur.parentId);
      if (parent && parent.subentities) {
        const sidx = parent.subentities.indexOf(cur.id);
        for (let k = sidx + 1; k < parent.subentities.length; k++) {
          const sib = this.entityMap.get(parent.subentities[k]);
          if (sib && !sib.deleted) return sib;
        }
        // After SEQEND, continue with top-level entity after parent
        const pidx = this.entities.indexOf(parent);
        for (let i = pidx + 1; i < this.entities.length; i++) {
          const e = this.entities[i];
          if (!e.deleted && !e.parentId) return e;
        }
        return null;
      }
    }
    const idx = this.entities.indexOf(cur);
    if (idx < 0) return null;
    for (let i = idx + 1; i < this.entities.length; i++) {
      const e = this.entities[i];
      if (!e.deleted && !e.parentId) return e;
    }
    return null;
  }

  isInBlockEditor() {
    return !!(this.blockEditor && this.blockEditor.active);
  }

  _evalInsertWorld(insEnt) {
    return evaluateInsertToWorldDxf(this, insEnt);
  }

  getBlockEditorEntities() {
    if (!this.isInBlockEditor()) return [];
    return (this.blockEditor.block.entities || []).filter(e => e && !e.deleted);
  }

  enterBlockEditor(blockName) {
    const blk = this.tables.BLOCK.get(String(blockName || '').toUpperCase());
    if (!blk || blk.isLayout) return null;
    const savedEntities = (blk.entities || []).map(e => ({
      id: e.id, handle: e.handle, deleted: e.deleted, dxf: cloneDxfPairs(e.dxf),
      xdata: [...e.xdata.entries()].map(([k, v]) => [k, cloneDxfPairs(v)])
    }));
    const savedEvalGraph = cloneEvalGraph(blk.evalGraph);
    const evalGraph = cloneEvalGraph(blk.evalGraph) || createEmptyEvalGraph();
    this.blockEditor = {
      active: true,
      blockName: blk.name,
      block: blk,
      savedEntities,
      savedEvalGraph,
      evalGraph,
      paramEntityMap: new Map() // entityId -> param object
    };
    this.sysvars.set('BLOCKEDITOR', 1);
    return this.blockEditor;
  }

  addBlockEditorParamEntity(dxfType, paramObj, location = [0, 0, 0]) {
    if (!this.isInBlockEditor()) return null;
    const rec = this.addEntity([
      [0, dxfType],
      [8, '0'],
      [10, location],
      [300, paramObj.name || '']
    ], { inBlockDef: true });
    rec.isBlockParamEntity = true;
    rec.paramName = paramObj.name;
    this.blockEditor.block.entities.push(rec);
    this.blockEditor.paramEntityMap.set(rec.id, paramObj);
    return rec;
  }

  saveBlockEditor(targetBlockName = null) {
    if (!this.isInBlockEditor()) return null;
    const be = this.blockEditor;
    const srcBlk = be.block;
    const cleanEnts = (srcBlk.entities || []).filter(e => e && !e.deleted && !e.isBlockParamEntity);
    const graph = cloneEvalGraph(be.evalGraph);
    const isDynamic = !!(graph && graph.parameters && graph.parameters.length > 0);
    const visStates = graph?.visibility?.states?.map(s => s.name) || null;

    const curUnits = this.getSysvar('INSUNITS') ?? 0;
    let dstBlk = srcBlk;
    if (targetBlockName && targetBlockName.toUpperCase() !== srcBlk.name.toUpperCase()) {
      const clonedEnts = cleanEnts.map(e => this.addEntity(cloneDxfPairs(e.dxf), { inBlockDef: true, xdata: e.xdata }));
      dstBlk = this.ensureBlock(targetBlockName, {
        basePoint: [...(srcBlk.basePoint || [0, 0, 0])],
        entities: clonedEnts,
        isDynamic,
        evalGraph: graph,
        visibilityStates: visStates,
        insunits: curUnits
      });
    } else {
      srcBlk.entities = cleanEnts;
      srcBlk.isDynamic = isDynamic;
      srcBlk.evalGraph = graph;
      srcBlk.visibilityStates = visStates;
      srcBlk.insunits = curUnits;
    }
    if (dstBlk.isDynamic && dstBlk.evalGraph) this.syncDynamicBlockExtDict(dstBlk);

    // Re-add parameter helper entities while still in Block Editor until BCLOSE
    if (dstBlk === srcBlk) {
      for (const [eid, pObj] of be.paramEntityMap.entries()) {
        const pe = this.entityMap.get(eid);
        if (pe && !pe.deleted) srcBlk.entities.push(pe);
      }
    }

    // Refresh saved rollback state
    be.savedEntities = cleanEnts.map(e => ({
      id: e.id, handle: e.handle, deleted: e.deleted, dxf: cloneDxfPairs(e.dxf),
      xdata: [...e.xdata.entries()].map(([k, v]) => [k, cloneDxfPairs(v)])
    }));
    be.savedEvalGraph = cloneEvalGraph(graph);

    // Refresh dynamicProps on all existing INSERT references of dstBlk
    for (const ent of this.entities) {
      if (ent.deleted || getDxfValue(ent.dxf, 0) !== 'INSERT') continue;
      const bn = (ent.effectiveName || getDxfValue(ent.dxf, 2) || '').toUpperCase();
      if (bn === dstBlk.name.toUpperCase()) {
        ent.effectiveName = dstBlk.name;
        ent.dynamicProps = dstBlk.isDynamic ? buildDynamicPropsForBlock(dstBlk, ent.dynamicProps) : null;
      }
    }
    this.modified = true;
    return dstBlk;
  }

  closeBlockEditor(discard = false) {
    if (!this.isInBlockEditor()) {
      this.sysvars.set('BLOCKEDITOR', 0);
      return;
    }
    const be = this.blockEditor;
    const blk = be.block;
    if (discard) {
      blk.entities = be.savedEntities.map(s => {
        const rec = {
          id: s.id, handle: s.handle, deleted: s.deleted, inBlockDef: true,
          dxf: cloneDxfPairs(s.dxf),
          xdata: new Map(s.xdata.map(([k, v]) => [k, cloneDxfPairs(v)]))
        };
        this.entityMap.set(rec.id, rec);
        this.handleMap.set(rec.handle, rec);
        return rec;
      });
      blk.evalGraph = cloneEvalGraph(be.savedEvalGraph);
      blk.isDynamic = !!(blk.evalGraph && blk.evalGraph.parameters && blk.evalGraph.parameters.length > 0);
      blk.visibilityStates = blk.evalGraph?.visibility?.states?.map(s => s.name) || null;
    } else {
      // Strip temporary Block Editor *PARAMETER* helper entities on exit
      blk.entities = (blk.entities || []).filter(e => e && !e.deleted && !e.isBlockParamEntity);
    }
    this.blockEditor = null;
    this.sysvars.set('BLOCKEDITOR', 0);
  }

  entlast() {
    if (this.isInBlockEditor()) {
      const list = this.blockEditor.block.entities || [];
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i] && !list[i].deleted) return list[i];
      }
      return null;
    }
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const e = this.entities[i];
      if (!e.deleted && !e.parentId) return e;
    }
    return null;
  }

  entdel(id, ignoreLock = false) {
    const rec = this.entityMap.get(Number(id));
    if (!rec || rec.isTableRecord || rec.isDict) return null;
    if (!ignoreLock && !rec.deleted) {
      const layer = getDxfValue(rec.dxf, 8);
      if (this.isLayerLocked(layer)) return null;
    }
    rec.deleted = !rec.deleted;
    if (rec.subentities) {
      for (const sid of rec.subentities) {
        const sub = this.entityMap.get(sid);
        if (sub) sub.deleted = rec.deleted;
      }
    }
    this.modified = true;
    return rec;
  }

  /**
   * Convert an entity or table record to an AutoLISP DXF association list (for entget).
   */
  entgetLisp(id, appList = null) {
    const rec = this.entityMap.get(Number(id));
    if (!rec || rec.deleted) return NIL;

    if (rec.isDict) {
      const pairs = [
        cons(makeInt(-1), makeEname(rec.id)),
        cons(makeInt(0), makeStr('DICTIONARY')),
        cons(makeInt(5), makeStr(rec.handle)),
        cons(makeInt(100), makeStr('AcDbDictionary'))
      ];
      for (const entry of rec.entries.values()) {
        pairs.push(cons(makeInt(3), makeStr(entry.key)));
        pairs.push(cons(makeInt(350), makeEname(entry.enameId)));
      }
      return arrayToList(pairs);
    }

    const getSubclassMarkers = (r) => {
      if (r.isTableRecord) {
        const tblMap = {
          LAYER: 'AcDbLayerTableRecord',
          BLOCK: 'AcDbBlockTableRecord',
          STYLE: 'AcDbTextStyleTableRecord',
          LTYPE: 'AcDbLinetypeTableRecord',
          DIMSTYLE: 'AcDbDimStyleTableRecord',
          UCS: 'AcDbUCSTableRecord',
          VIEW: 'AcDbViewTableRecord',
          VPORT: 'AcDbViewportTableRecord',
          APPID: 'AcDbRegAppTableRecord'
        };
        const sub = tblMap[r.tableType];
        return sub ? ['AcDbSymbolTableRecord', sub] : null;
      }
      const et = String(getDxfValue(r.dxf, 0) || '').toUpperCase();
      if (et === 'POLYLINE') {
        const fl = getDxfValue(r.dxf, 70) || 0;
        const sub = (fl & 64) ? 'AcDbPolyFaceMesh' : (fl & 16) ? 'AcDbPolygonMesh' : (fl & 8) ? 'AcDb3dPolyline' : 'AcDb2dPolyline';
        return ['AcDbEntity', sub];
      }
      if (et === 'VERTEX') {
        const fl = getDxfValue(r.dxf, 70) || 0;
        return ['AcDbEntity', 'AcDbVertex', (fl & 32) ? 'AcDb3dPolylineVertex' : 'AcDb2dVertex'];
      }
      if (et === 'INSERT') {
        const isMi = (getDxfValue(r.dxf, 70) || 1) > 1 || (getDxfValue(r.dxf, 71) || 1) > 1;
        return ['AcDbEntity', isMi ? 'AcDbMInsertBlock' : 'AcDbBlockReference'];
      }
      const map = {
        LINE: ['AcDbEntity', 'AcDbLine'],
        CIRCLE: ['AcDbEntity', 'AcDbCircle'],
        ARC: ['AcDbEntity', 'AcDbCircle', 'AcDbArc'],
        LWPOLYLINE: ['AcDbEntity', 'AcDbPolyline'],
        SPLINE: ['AcDbEntity', 'AcDbSpline'],
        ELLIPSE: ['AcDbEntity', 'AcDbEllipse'],
        POINT: ['AcDbEntity', 'AcDbPoint'],
        RAY: ['AcDbEntity', 'AcDbRay'],
        XLINE: ['AcDbEntity', 'AcDbXline'],
        TEXT: ['AcDbEntity', 'AcDbText'],
        MTEXT: ['AcDbEntity', 'AcDbMText'],
        ATTRIB: ['AcDbEntity', 'AcDbText', 'AcDbAttribute'],
        ATTDEF: ['AcDbEntity', 'AcDbText', 'AcDbAttributeDefinition'],
        DIMENSION: ['AcDbEntity', 'AcDbDimension'],
        ARC_DIMENSION: ['AcDbEntity', 'AcDbDimension', 'AcDbArcDimension'],
        LEADER: ['AcDbEntity', 'AcDbLeader'],
        MULTILEADER: ['AcDbEntity', 'AcDbMLeader'],
        HATCH: ['AcDbEntity', 'AcDbHatch'],
        VIEWPORT: ['AcDbEntity', 'AcDbViewport'],
        SOLID: ['AcDbEntity', 'AcDbTrace'],
        TRACE: ['AcDbEntity', 'AcDbTrace'],
        '3DFACE': ['AcDbEntity', 'AcDbFace'],
        WIPEOUT: ['AcDbEntity', 'AcDbWipeout'],
        IMAGE: ['AcDbEntity', 'AcDbRasterImage'],
        REGION: ['AcDbEntity', 'AcDbModelerGeometry', 'AcDbRegion'],
        ACAD_TABLE: ['AcDbEntity', 'AcDbBlockReference', 'AcDbTable'],
        XRECORD: ['AcDbXrecord'],
        GROUP: ['AcDbGroup'],
        LAYOUT: ['AcDbPlotSettings', 'AcDbLayout']
      };
      return map[et] || null;
    };

    const has100 = rec.dxf.some(([c]) => c === 100);
    const markers = !has100 ? getSubclassMarkers(rec) : null;
    const ENTITY_COMMON = new Set([67, 410, 8, 6, 48, 60, 62, 370, 420, 430, 440, 284]);
    let emittedBase = false;
    let emittedSub = false;

    const has330InDxf = rec.dxf.some(([c]) => c === 330);
    let computedOwnerId = null;
    if (!rec.isTableRecord && !rec.isDict && !has330InDxf) {
      if (rec.parentId) {
        computedOwnerId = rec.parentId;
      } else if (rec.inBlockDef) {
        for (const blk of this.tables.BLOCK.values()) {
          if (blk.entities && blk.entities.includes(rec)) { computedOwnerId = blk.id; break; }
        }
      } else {
        const sp = String(rec.space || 'MODEL').toUpperCase();
        if (sp === 'MODEL') {
          computedOwnerId = this.tables.BLOCK.get('*MODEL_SPACE')?.id || null;
        } else {
          const lay = [...this.layouts.values()].find(l => String(l.name).toUpperCase() === sp);
          const bn = lay?.blockName ? String(lay.blockName).toUpperCase() : '*PAPER_SPACE';
          computedOwnerId = this.tables.BLOCK.get(bn)?.id || this.tables.BLOCK.get('*PAPER_SPACE')?.id || null;
        }
      }
    }
    let emittedOwner330 = !computedOwnerId;
    const pairs = [cons(makeInt(-1), makeEname(rec.id))];
    for (const [code, val] of rec.dxf) {
      if (code === -1) continue;
      if (rec.isTableRecord && rec.tableType === 'BLOCK' && code === 1 && !rec.isXref && !rec.xrefPath && !String(val || '').trim()) continue;
      if (!emittedOwner330 && code !== 0 && code !== 5 && code !== 330) {
        pairs.push(cons(makeInt(330), makeEname(computedOwnerId)));
        emittedOwner330 = true;
      }
      if (markers) {
        if (!emittedBase && code !== 0 && code !== 5 && code !== 330 && code !== 102) {
          pairs.push(cons(makeInt(100), makeStr(markers[0])));
          emittedBase = true;
        }
        if (emittedBase && !emittedSub && markers.length > 1 && (rec.isTableRecord || !ENTITY_COMMON.has(code))) {
          for (let mi = 1; mi < markers.length; mi++) pairs.push(cons(makeInt(100), makeStr(markers[mi])));
          emittedSub = true;
        }
      }
      if (Array.isArray(val)) {
        // AutoLISP DXF points are proper lists (10 x y z) or (10 x y) where car=10, cdr=(x y z)
        pairs.push(cons(makeInt(code), arrayToList(val.map(n => makeReal(n)))));
      } else {
        pairs.push(cons(makeInt(code), dxfValToLisp(code, val)));
      }
    }
    if (!emittedOwner330) {
      pairs.push(cons(makeInt(330), makeEname(computedOwnerId)));
      emittedOwner330 = true;
    }
    if (markers) {
      if (!emittedBase) pairs.push(cons(makeInt(100), makeStr(markers[0])));
      if (!emittedSub && markers.length > 1) {
        for (let mi = 1; mi < markers.length; mi++) pairs.push(cons(makeInt(100), makeStr(markers[mi])));
      }
    }
    if (rec.isTableRecord && rec.tableType === 'BLOCK') {
      let firstEnt = Array.isArray(rec.entities) ? rec.entities.find(be => be && !be.deleted) : null;
      if (!firstEnt && rec.isLayout) {
        const bUpper = String(rec.name || '').toUpperCase();
        const wantSpace = bUpper === '*MODEL_SPACE' ? 'MODEL' : (() => {
          const lay = [...this.layouts.values()].find(l => String(l.blockName || '').toUpperCase() === bUpper);
          return lay ? lay.name : null;
        })();
        firstEnt = this.entities.find(e => !e.deleted && !e.parentId && !e.inBlockDef && (!wantSpace || String(e.space || 'MODEL').toUpperCase() === String(wantSpace).toUpperCase())) || null;
      }
      if (firstEnt) pairs.push(cons(makeInt(-2), makeEname(firstEnt.id)));
    }
    // Autodesk DXF Reference: emit canonical default group codes always returned by AutoCAD (entget)
    // when omitted in compact DXF fixtures or minimal entmake lists
    const presentCodes = new Set(rec.dxf.map(([c]) => c));
    if (computedOwnerId) presentCodes.add(330);
    const pushDefault = (code, val) => {
      if (presentCodes.has(code)) return;
      presentCodes.add(code);
      if (Array.isArray(val)) pairs.push(cons(makeInt(code), arrayToList(val.map(n => makeReal(n)))));
      else pairs.push(cons(makeInt(code), dxfValToLisp(code, val)));
    };
    if (rec.isTableRecord) {
      if (rec.tableType === 'BLOCK') {
        pushDefault(70, 0);
        pushDefault(10, [0.0, 0.0, 0.0]);
      } else if (rec.tableType === 'LAYER') {
        pushDefault(70, 0);
        pushDefault(62, 7);
        pushDefault(6, 'Continuous');
      }
    } else {
      const et = String(getDxfValue(rec.dxf, 0) || '').toUpperCase();
      if (et === 'MTEXT') {
        const rot = Number(getDxfValue(rec.dxf, 50) || 0);
        pushDefault(7, this.getSysvar('TEXTSTYLE') || 'Standard');
        pushDefault(71, 1);
        pushDefault(72, 5);
        pushDefault(50, rot);
        pushDefault(11, [Math.cos(rot), Math.sin(rot), 0.0]);
        pushDefault(210, [0.0, 0.0, 1.0]);
      } else if (et === 'ATTRIB' || et === 'ATTDEF') {
        const parentEnt = rec.parentId ? this.entityMap.get(rec.parentId) : null;
        const defLay = (parentEnt && getDxfValue(parentEnt.dxf, 8)) || '0';
        pushDefault(8, defLay);
        pushDefault(70, 0);
        pushDefault(50, 0.0);
        pushDefault(41, 1.0);
        pushDefault(51, 0.0);
        pushDefault(7, this.getSysvar('TEXTSTYLE') || 'Standard');
        pushDefault(72, 0);
        pushDefault(74, 0);
        pushDefault(210, [0.0, 0.0, 1.0]);
      } else if (et === 'TEXT') {
        pushDefault(50, 0.0);
        pushDefault(41, 1.0);
        pushDefault(51, 0.0);
        pushDefault(7, this.getSysvar('TEXTSTYLE') || 'Standard');
        pushDefault(71, 0);
        pushDefault(72, 0);
        pushDefault(73, 0);
        pushDefault(210, [0.0, 0.0, 1.0]);
      } else if (et === 'INSERT') {
        pushDefault(41, 1.0);
        pushDefault(42, 1.0);
        pushDefault(43, 1.0);
        pushDefault(50, 0.0);
        pushDefault(70, 0);
        pushDefault(71, 0);
        pushDefault(44, 0.0);
        pushDefault(45, 0.0);
        pushDefault(210, [0.0, 0.0, 1.0]);
      } else if (et === 'LWPOLYLINE') {
        pushDefault(70, 0);
        pushDefault(38, 0.0);
        pushDefault(39, 0.0);
        pushDefault(43, 0.0);
        pushDefault(210, [0.0, 0.0, 1.0]);
      } else if (et === 'VERTEX') {
        pushDefault(70, 0);
        pushDefault(40, 0.0);
        pushDefault(41, 0.0);
        pushDefault(42, 0.0);
        pushDefault(50, 0.0);
      } else if (et === 'POLYLINE') {
        pushDefault(70, 0);
        pushDefault(40, 0.0);
        pushDefault(41, 0.0);
        pushDefault(210, [0.0, 0.0, 1.0]);
      } else if (et === 'SEQEND') {
        const parentEnt = rec.parentId ? this.entityMap.get(rec.parentId) : null;
        if (rec.parentId) {
          pairs.push(cons(makeInt(-2), makeEname(rec.parentId)));
          pushDefault(330, rec.parentId);
        }
        pushDefault(8, (parentEnt && getDxfValue(parentEnt.dxf, 8)) || '0');
      } else if (et === 'DIMENSION') {
        pushDefault(3, this.getSysvar('DIMSTYLE') || 'Standard');
        pushDefault(71, 5);
        pushDefault(50, 0.0);
        pushDefault(51, 0.0);
        pushDefault(52, 0.0);
        pushDefault(53, 0.0);
        pushDefault(210, [0.0, 0.0, 1.0]);
      } else if (et === 'VIEWPORT') {
        pushDefault(12, [0.0, 0.0, 0.0]);
        pushDefault(16, [0.0, 0.0, 1.0]);
        pushDefault(17, [0.0, 0.0, 0.0]);
        pushDefault(40, 10.0);
        pushDefault(41, 10.0);
        pushDefault(45, 100.0);
        pushDefault(51, 0.0);
        pushDefault(68, 2);
        pushDefault(69, 2);
        pushDefault(90, 0);
      } else if (et === 'HATCH') {
        pushDefault(210, [0.0, 0.0, 1.0]);
        pushDefault(75, 0);
        pushDefault(76, 1);
        pushDefault(52, 0.0);
        pushDefault(41, 1.0);
        pushDefault(43, 0.0);
        pushDefault(44, 0.0);
        pushDefault(77, 0);
        pushDefault(78, 0);
        if (!presentCodes.has(98)) {
          presentCodes.add(98);
          pairs.push(cons(makeInt(98), makeInt(1)));
          const seed = getDxfValue(rec.dxf, 10) || [0.0, 0.0, 0.0];
          pairs.push(cons(makeInt(10), arrayToList([makeReal(seed[0] || 0), makeReal(seed[1] || 0), makeReal(seed[2] || 0)])));
        }
      } else if (et === 'MULTILEADER') {
        pushDefault(11, [1.0, 0.0, 0.0]);
        pushDefault(210, [0.0, 0.0, 1.0]);
      } else if (['LINE', 'ARC', 'CIRCLE', 'ELLIPSE', 'POINT', 'SOLID', 'TRACE', 'POLYLINE'].includes(et)) {
        pushDefault(210, [0.0, 0.0, 1.0]);
      }
    }
    // Autodesk DXF Reference: MTEXT entget always includes read-only computed DXF 42 (actual width) and 43 (actual height)
    if (!rec.isTableRecord && getDxfValue(rec.dxf, 0) === 'MTEXT') {
      const has42 = rec.dxf.some(([c]) => c === 42);
      const has43 = rec.dxf.some(([c]) => c === 43);
      if (!has42 || !has43) {
        const rawTxt = rec.dxf.filter(([c]) => c === 3 || c === 1).map(([, v]) => String(v || '')).join('');
        const cleanTxt = rawTxt
          .replace(/\\P/gi, '\n')
          .replace(/\\[A-Za-z][^;]*;/g, '')
          .replace(/\\[LlOo~]/g, '')
          .replace(/[{}]/g, '');
        const h = Number(getDxfValue(rec.dxf, 40) || 2.5);
        const refW = Number(getDxfValue(rec.dxf, 41) || 0);
        const stName = String(getDxfValue(rec.dxf, 7) || this.getSysvar('TEXTSTYLE') || 'Standard').toUpperCase();
        const stRec = this.tables.STYLE?.get(stName);
        const wfac = stRec ? (Number(getDxfValue(stRec.dxf, 41)) || 1.0) : 1.0;
        const measureLine = (str) => {
          let w = 0;
          for (const ch of str) {
            if ('iIl1.,;:\'!| '.includes(ch)) w += h * 0.42 * wfac;
            else if ('mMwW@%'.includes(ch)) w += h * 0.85 * wfac;
            else w += h * 0.667 * wfac;
          }
          return w;
        };
        const rawLines = cleanTxt.split('\n');
        let maxW = 0;
        let totalLines = 0;
        for (const ln of rawLines) {
          const lw = measureLine(ln);
          if (refW > 1e-6 && lw > refW) {
            const wrapped = Math.max(1, Math.ceil(lw / refW));
            totalLines += wrapped;
            maxW = Math.max(maxW, refW);
          } else {
            totalLines += 1;
            maxW = Math.max(maxW, lw);
          }
        }
        const actualW = Math.max(0, maxW);
        const actualH = totalLines <= 1 ? h : h * (1 + (totalLines - 1) * (5 / 3));
        if (!has42) pairs.push(cons(makeInt(42), makeReal(actualW)));
        if (!has43) pairs.push(cons(makeInt(43), makeReal(actualH)));
      }
    }

    // Include requested Xdata (-3 ((app1 (1000 . "val") ...) ...))
    if (appList) {
      const xdOut = [];
      let hasAcad = false;
      if (rec.xdata && rec.xdata.size > 0) {
        for (const [appName, xdPairs] of rec.xdata.entries()) {
          if (appName.toUpperCase() === 'ACAD') hasAcad = true;
          const match = appList.some(pat => pat === '*' || pat.toUpperCase() === appName.toUpperCase() || wcmatch(appName.toUpperCase(), pat.toUpperCase()));
          if (match) {
            const appItems = [makeStr(appName), ...xdPairs.map(([c, v]) => cons(makeInt(c), dxfValToLisp(c, v)))];
            xdOut.push(arrayToList(appItems));
          }
        }
      }
      if (!hasAcad && !rec.isTableRecord && getDxfValue(rec.dxf, 0) === 'VIEWPORT') {
        const wantAcad = appList.some(pat => pat === '*' || pat.toUpperCase() === 'ACAD' || wcmatch('ACAD', pat.toUpperCase()));
        if (wantAcad) {
          const vpPairs = this.getViewportAcadXdata(rec);
          xdOut.push(arrayToList([makeStr('ACAD'), ...vpPairs.map(([c, v]) => cons(makeInt(c), dxfValToLisp(c, v)))]));
        }
      }
      if (xdOut.length > 0) {
        pairs.push(cons(makeInt(-3), arrayToList(xdOut)));
      }
    }

    return arrayToList(pairs);
  }

  /**
   * Autodesk AutoLISP Reference (tblsearch / tblnext):
   * Symbol table lookup returns the legacy DXF alist starting directly with
   * (0 . tableType) and (2 . name) — omitting (-1 . ename), (5 . handle),
   * (100 . subclass), (330 . owner), (102 . ...), (360 . ...), so classic
   * AutoLISP idioms such as (cdadr (tblnext "BLOCK")) return the symbol name.
   * Full entity data including -1/5/100/330 remains available via (entget (tblobjname ...)).
   */
  tblRecordLisp(id) {
    const full = this.entgetLisp(id);
    if (isNil(full)) return NIL;
    const items = listToArray(full);
    const SKIP = new Set([-1, 5, 100, 102, 330, 360]);
    const filtered = items.filter(pair => {
      if (!pair || pair.tag !== 'CONS' || !isNum(pair.car)) return true;
      return !SKIP.has(pair.car.value);
    });
    const p0 = filtered.find(p => p.car?.value === 0);
    const p2 = filtered.find(p => p.car?.value === 2);
    const rest = filtered.filter(p => p !== p0 && p !== p2);
    const ordered = [];
    if (p0) ordered.push(p0);
    if (p2) ordered.push(p2);
    ordered.push(...rest);
    return arrayToList(ordered);
  }

  /**
   * Build authentic AutoCAD "ACAD" MVIEW XData for a Paper Space VIEWPORT,
   * exposing its per-viewport frozen layers (DXF 1003) inside the inner { ... } list.
   */
  getViewportAcadXdata(rec) {
    const frozen = [...(rec.vpFrozenLayers || [])];
    return [
      [1000, 'MVIEW'],
      [1002, '{'],
      [1070, 16],
      [1002, '{'],
      ...frozen.map(name => [1003, name]),
      [1002, '}'],
      [1002, '}']
    ];
  }

  syncViewportFrozenFromXdata(rec) {
    if (!rec || rec.isTableRecord || getDxfValue(rec.dxf, 0) !== 'VIEWPORT') return;
    let acadPairs = null;
    for (const [k, v] of (rec.xdata || new Map()).entries()) {
      if (k.toUpperCase() === 'ACAD') { acadPairs = v; break; }
    }
    if (!acadPairs) return;
    const next = new Set();
    for (const [code, val] of acadPairs) {
      if (code === 1003 && typeof val === 'string' && val.trim()) {
        next.add(val.trim().toUpperCase());
      }
    }
    rec.vpFrozenLayers = next;
  }

  _applyXdataToRec(rec, newXdata) {
    if (!newXdata || isNil(newXdata)) return;
    const appLists = listToArray(newXdata);
    for (const appEntry of appLists) {
      const parts = listToArray(appEntry);
      if (parts.length === 0 || parts[0].tag !== 'STR') continue;
      const appName = parts[0].value;
      if (!this.tables.APPID.has(appName.toUpperCase())) {
        throw new LispError(`Unregistered application ID in Xdata: ${appName}`);
      }
      const pairs = [];
      for (let k = 1; k < parts.length; k++) {
        const p = parts[k];
        if (p && p.tag === 'CONS' && isNum(p.car)) {
          pairs.push([p.car.value, lispToDxfVal(p.cdr)]);
        }
      }
      if (pairs.length === 0) {
        for (const k of [...rec.xdata.keys()]) {
          if (k.toUpperCase() === appName.toUpperCase()) rec.xdata.delete(k);
        }
      } else {
        rec.xdata.set(appName, pairs);
      }
      if (appName.toUpperCase() === 'ACAD') this.syncViewportFrozenFromXdata(rec);
    }
  }

  /**
   * Apply AutoLISP (entmod elist) to update entity DXF pairs and/or Xdata.
   * Respects locked layers (returns null on locked entity, matching AutoCAD!).
   */
  entmodLisp(elist) {
    const items = listToArray(elist);
    let targetId = null;
    const newPairs = [];
    let newXdata = null;

    for (const item of items) {
      if (!item || item.tag !== 'CONS' || !isNum(item.car)) continue;
      const code = item.car.value;
      if (code === -1) {
        if (item.cdr && item.cdr.tag === 'ENAME') targetId = item.cdr.id;
        continue;
      }
      if (code === -3) {
        newXdata = item.cdr;
        continue;
      }
      newPairs.push([code, lispToDxfVal(item.cdr)]);
    }

    if (targetId === null) return null;
    const rec = this.entityMap.get(targetId);
    if (!rec || rec.deleted) return null;

    // Autodesk AutoLISP Reference (entmod):
    // 1. "You cannot use the entmod function to modify a viewport entity." -> return null (nil).
    if (!rec.isTableRecord && !rec.isDict && getDxfValue(rec.dxf, 0) === 'VIEWPORT') {
      return null;
    }

    // 2. BLOCK symbol table records: real AutoCAD refuses entmod modifications to Xref path (DXF 1),
    //    Xref/block flags (DXF 70), and renaming protected layout blocks (*MODEL_SPACE / *PAPER_SPACE).
    if (rec.isTableRecord && rec.tableType === 'BLOCK' && newPairs.length > 0) {
      const oldPath = String(getDxfValue(rec.dxf, 1) || rec.xrefPath || '');
      const hasNew1 = newPairs.some(([c]) => c === 1);
      const newPath = hasNew1 ? String(getDxfValue(newPairs, 1) || '') : oldPath;
      const oldFlags = getDxfValue(rec.dxf, 70) || 0;
      const hasNew70 = newPairs.some(([c]) => c === 70);
      const newFlags = hasNew70 ? (getDxfValue(newPairs, 70) || 0) : oldFlags;
      const isXrefRec = !!rec.isXref || (oldFlags & 4) !== 0 || (newFlags & 4) !== 0;
      if (isXrefRec && (newPath !== oldPath || newFlags !== oldFlags)) {
        return null;
      }
      if (hasNew1 && newPath !== oldPath) {
        return null;
      }
      if (hasNew70 && (newFlags & (4 | 8 | 16 | 32)) !== (oldFlags & (4 | 8 | 16 | 32))) {
        return null;
      }
      const newBlkName = getDxfValue(newPairs, 2);
      const oldUpper = String(rec.name || '').toUpperCase();
      if (newBlkName && newBlkName.toUpperCase() !== oldUpper && (oldUpper === '*MODEL_SPACE' || oldUpper.startsWith('*PAPER_SPACE'))) {
        return null;
      }
    }

    // Locked layer check for graphical entities
    if (!rec.isTableRecord && !rec.isDict) {
      const curLayer = getDxfValue(rec.dxf, 8);
      if (this.isLayerLocked(curLayer)) return null;
    }

    // If only Xdata (-3) and (-1 . ename) were passed (like RC:tag in TXTMRG.lsp!), preserve existing DXF pairs!
    if (newPairs.length > 0) {
      const hasGroup0 = newPairs.some(([c]) => c === 0);
      let filtered;
      if (!hasGroup0) {
        // Partial entmod (e.g. (entmod (list (cons -1 ent) (cons 8 lyr))) in MTEXT2MLEADER):
        // update only the provided DXF group codes in-place and preserve all other existing pairs!
        filtered = cloneDxfPairs(rec.dxf);
        for (const [c, v] of newPairs) {
          if (c === 5) continue;
          const idx = filtered.findIndex(([ec]) => ec === c);
          if (idx >= 0) filtered[idx][1] = v;
          else filtered.push([c, v]);
        }
      } else {
        // Full entmod list (from (entget ent)): preserve handle (5)
        const old5 = rec.handle;
        filtered = newPairs.filter(([c]) => c !== 5);
        filtered.splice(1, 0, [5, old5]);
      }

      // MTEXT DXF 42/43 are read-only computed extents in AutoCAD: strip stale 42/43 when text/size/width changes
      if (!rec.isTableRecord && getDxfValue(rec.dxf, 0) === 'MTEXT') {
        const oldTxt = rec.dxf.filter(([c]) => c === 3 || c === 1).map(([, v]) => String(v || '')).join('');
        const newTxt = filtered.filter(([c]) => c === 3 || c === 1).map(([, v]) => String(v || '')).join('');
        if (oldTxt !== newTxt || getDxfValue(rec.dxf, 40) !== getDxfValue(filtered, 40) || getDxfValue(rec.dxf, 41) !== getDxfValue(filtered, 41)) {
          filtered = filtered.filter(([c]) => c !== 42 && c !== 43);
        }
      }

      // If layer changed, ensure target layer exists
      const newLyr = getDxfValue(filtered, 8);
      if (newLyr && !rec.isTableRecord) {
        this.ensureLayer(newLyr);
      }

      // If table record renamed via group 2
      if (rec.isTableRecord && rec.tableType) {
        const newName = getDxfValue(filtered, 2);
        const oldUpper = rec.name.toUpperCase();
        if (newName && newName.toUpperCase() !== oldUpper) {
          const tbl = this.tables[rec.tableType];
          tbl.delete(oldUpper);
          rec.name = newName;
          tbl.set(newName.toUpperCase(), rec);
          if (rec.tableType === 'LAYER') {
            for (const e of this.entities) {
              const l = getDxfValue(e.dxf, 8);
              if (l && l.toUpperCase() === oldUpper) this._setTableCode(e, 8, newName);
            }
            if ((this.getSysvar('CLAYER') || '').toUpperCase() === oldUpper) this.sysvars.set('CLAYER', newName);
          } else if (rec.tableType === 'STYLE') {
            for (const e of this.entities) {
              const st = getDxfValue(e.dxf, 7);
              if (st && st.toUpperCase() === oldUpper) this._setTableCode(e, 7, newName);
            }
            if ((this.getSysvar('TEXTSTYLE') || '').toUpperCase() === oldUpper) this.sysvars.set('TEXTSTYLE', newName);
          } else if (rec.tableType === 'LTYPE') {
            for (const e of this.entities) {
              const lt = getDxfValue(e.dxf, 6);
              if (lt && lt.toUpperCase() === oldUpper) this._setTableCode(e, 6, newName);
            }
            if ((this.getSysvar('CELTYPE') || '').toUpperCase() === oldUpper) this.sysvars.set('CELTYPE', newName);
          } else if (rec.tableType === 'BLOCK') {
            for (const e of this.entities) {
              if (getDxfValue(e.dxf, 0) === 'INSERT' && (getDxfValue(e.dxf, 2) || '').toUpperCase() === oldUpper) {
                this._setTableCode(e, 2, newName);
              }
            }
          } else if (rec.tableType === 'DIMSTYLE') {
            for (const e of this.entities) {
              if (getDxfValue(e.dxf, 0) === 'DIMENSION' && (getDxfValue(e.dxf, 3) || '').toUpperCase() === oldUpper) {
                this._setTableCode(e, 3, newName);
              }
            }
            if ((this.getSysvar('DIMSTYLE') || '').toUpperCase() === oldUpper) this.sysvars.set('DIMSTYLE', newName);
          }
        }
      }

      rec.dxf = filtered;
      const sp = getDxfValue(filtered, 410);
      if (sp) rec.space = sp;
    }

    if (newXdata && !isNil(newXdata)) {
      this._applyXdataToRec(rec, newXdata);
    }

    this.modified = true;
    return rec;
  }

  /**
   * Create a new entity from AutoLISP (entmake elist) / (entmakex elist).
   */
  entmakeLisp(elist) {
    const items = listToArray(elist);
    const pairs = [];
    let xdataNode = null;
    for (const item of items) {
      if (!item || item.tag !== 'CONS' || !isNum(item.car)) continue;
      const code = item.car.value;
      if (code === -1 || code === 5) continue;
      if (code === -3) { xdataNode = item.cdr; continue; }
      pairs.push([code, lispToDxfVal(item.cdr)]);
    }
    const type = String(getDxfValue(pairs, 0) || '').toUpperCase();
    if (!type) return null;

    // Support entmake on DICTIONARY and XRECORD non-graphical objects
    if (type === 'DICTIONARY') {
      const id = this._createDictionary(getDxfValue(pairs, 2) || 'DICT');
      const d = this.dictionaries.get(id);
      d.dxf = [[0, 'DICTIONARY'], [5, d.handle], ...pairs.filter(([c]) => c !== 0 && c !== 5)];
      return d;
    }
    if (type === 'XRECORD' || type === 'GROUP') {
      return this.addNonGraphical(pairs);
    }

    // Support entmake on LAYER, STYLE, and LTYPE table records
    if (type === 'LAYER') {
      const name = getDxfValue(pairs, 2);
      if (!name) return null;
      return this.ensureLayer(name, {
        flags: getDxfValue(pairs, 70) ?? 0,
        color: getDxfValue(pairs, 62) ?? 7,
        linetype: getDxfValue(pairs, 6) ?? 'Continuous',
        plottable: getDxfValue(pairs, 290) ?? 1,
        lineweight: getDxfValue(pairs, 370) ?? -3
      });
    }
    if (type === 'STYLE') {
      const name = getDxfValue(pairs, 2);
      if (!name) return null;
      const st = this.ensureStyle(name, {
        font: getDxfValue(pairs, 3) || 'txt.shx',
        height: getDxfValue(pairs, 40) ?? 0.0,
        width: getDxfValue(pairs, 41) ?? 1.0,
        oblique: getDxfValue(pairs, 50) ?? 0.0
      });
      const setCode = (code, v) => {
        if (v === undefined) return;
        const p = st.dxf.find(x => x[0] === code);
        if (p) p[1] = v; else st.dxf.push([code, v]);
      };
      setCode(70, getDxfValue(pairs, 70));
      setCode(71, getDxfValue(pairs, 71));
      setCode(42, getDxfValue(pairs, 42));
      setCode(4, getDxfValue(pairs, 4));
      return st;
    }
    if (type === 'LTYPE') {
      const name = getDxfValue(pairs, 2);
      if (!name) return null;
      const pat = pairs.filter(([c]) => c === 49).map(([, v]) => Number(v) || 0);
      return this.ensureLinetype(name, {
        description: getDxfValue(pairs, 3) || '',
        pattern: pat
      });
    }
    if (type === 'BLOCK') {
      let name = getDxfValue(pairs, 2);
      if (!name) return null;
      const flags = getDxfValue(pairs, 70) ?? 0;
      // Per Autodesk AutoLISP Reference: (entmake '((0 . "BLOCK") (2 . "*U") (70 . 1) ...))
      // auto-generates a unique sequential anonymous block name (*U1, *U2, ...).
      if (String(name).toUpperCase() === '*U' || ((flags & 1) !== 0 && /^\*[A-Z]$/i.test(String(name)))) {
        const prefix = String(name).toUpperCase();
        let n = 1;
        while (this.tables.BLOCK.has(`${prefix}${n}`)) n++;
        name = `${prefix}${n}`;
      }
      const preExisted = this.tables.BLOCK.has(String(name).toUpperCase());
      this._pendingBlock = this.ensureBlock(name, {
        flags,
        basePoint: getDxfValue(pairs, 10) || [0, 0, 0],
        entities: []
      });
      this._pendingBlock._preExisted = preExisted;
      return this._pendingBlock;
    }
    if (type === 'ENDBLK') {
      const blk = this._pendingBlock;
      this._pendingBlock = null;
      if (blk) return { ...blk, endblkName: blk.name };
      return { id: 0, handle: '0', dxf: [[0, 'ENDBLK']], endblkName: '' };
    }
    if (this._pendingBlock) {
      const rec = this.addEntity(pairs, { inBlockDef: true });
      this._pendingBlock.entities.push(rec);
      return rec;
    }

    // Handle SEQEND / ATTRIB / VERTEX subentities attached to open INSERT or POLYLINE
    if (type === 'POLYLINE') {
      const rec = this.addEntity(pairs);
      rec.subentities = [];
      this._pendingComplex = rec;
      return rec;
    }
    if (type === 'INSERT' && (getDxfValue(pairs, 66) === 1)) {
      const rec = this.addEntity(pairs);
      rec.subentities = [];
      this._pendingComplex = rec;
      return rec;
    }
    if ((type === 'VERTEX' || type === 'ATTRIB') && this._pendingComplex) {
      const sub = this.addEntity(pairs, { parentId: this._pendingComplex.id });
      this._pendingComplex.subentities.push(sub.id);
      return sub;
    }
    if (type === 'SEQEND' && this._pendingComplex) {
      const sub = this.addEntity(pairs, { parentId: this._pendingComplex.id });
      this._pendingComplex.subentities.push(sub.id);
      this._pendingComplex = null;
      return sub;
    }

    const rec = this.addEntity(pairs);
    if (xdataNode && !isNil(xdataNode)) {
      this._applyXdataToRec(rec, xdataNode);
    }
    return rec;
  }

  /**
   * Clone an existing entity (including subentities & xdata) into the database.
   */
  cloneEntity(srcId, { dx = 0, dy = 0, dz = 0, space = null } = {}) {
    const src = this.entityMap.get(Number(srcId));
    if (!src || src.deleted || src.isTableRecord || src.isDict) return null;
    const newPairs = cloneDxfPairs(src.dxf);
    if (dx !== 0 || dy !== 0 || dz !== 0) {
      this._translateDxfPairs(newPairs, dx, dy, dz);
    }
    if (space) {
      const p410 = newPairs.find(p => p[0] === 410);
      if (p410) p410[1] = space; else newPairs.push([410, space]);
      const p67 = newPairs.find(p => p[0] === 67);
      if (p67) p67[1] = space.toUpperCase() === 'MODEL' ? 0 : 1;
    }
    const copy = this.addEntity(newPairs, {
      space: space || src.space,
      xdata: src.xdata,
      dynamicProps: src.dynamicProps,
      effectiveName: src.effectiveName,
      vpFrozenLayers: src.vpFrozenLayers
    });
    if (src.subentities && src.subentities.length > 0) {
      copy.subentities = [];
      for (const sid of src.subentities) {
        const sub = this.entityMap.get(sid);
        if (!sub || sub.deleted) continue;
        const sp = cloneDxfPairs(sub.dxf);
        if (dx !== 0 || dy !== 0 || dz !== 0) this._translateDxfPairs(sp, dx, dy, dz);
        const subCopy = this.addEntity(sp, { parentId: copy.id, space: copy.space });
        copy.subentities.push(subCopy.id);
      }
    }
    return copy;
  }

  _translateDxfPairs(pairs, dx, dy, dz) {
    const type = getDxfValue(pairs, 0);
    for (const pair of pairs) {
      const c = pair[0];
      const v = pair[1];
      if (!Array.isArray(v)) continue;
      // Coordinate group codes (exclude normal 210, direction vectors: 11 on RAY/XLINE/ELLIPSE/MTEXT/IMAGE, 12 on IMAGE/SPLINE, 13 on SPLINE)
      const isDirVec = (c === 11 && (type === 'RAY' || type === 'XLINE' || type === 'ELLIPSE' || type === 'MTEXT' || type === 'IMAGE'))
        || (c === 12 && (type === 'IMAGE' || type === 'SPLINE'))
        || (c === 13 && type === 'SPLINE');
      if (!isDirVec && (c === 10 || c === 11 || c === 12 || c === 13 || c === 14 || c === 15 || c === 16)) {
        pair[1] = v.length === 2 ? [v[0] + dx, v[1] + dy] : [v[0] + dx, v[1] + dy, (v[2] || 0) + dz];
      }
    }
  }

  /**
   * Apply a 4x4 affine transformation matrix [[m00..m03], [m10..m13], [m20..m23], [0,0,0,1]]
   * to an entity (and its subentities), updating points, directions, angles, radii, and scales.
   */
  transformEntityByMatrix(ent, mat) {
    if (!ent || ent.deleted) return;
    const applyPt = (p) => {
      const x = p[0], y = p[1], z = p[2] || 0;
      const nx = mat[0][0] * x + mat[0][1] * y + mat[0][2] * z + mat[0][3];
      const ny = mat[1][0] * x + mat[1][1] * y + mat[1][2] * z + mat[1][3];
      const nz = mat[2][0] * x + mat[2][1] * y + mat[2][2] * z + mat[2][3];
      return p.length === 2 ? [nx, ny] : [nx, ny, nz];
    };
    const applyVec = (v) => {
      const x = v[0], y = v[1], z = v[2] || 0;
      return [
        mat[0][0] * x + mat[0][1] * y + mat[0][2] * z,
        mat[1][0] * x + mat[1][1] * y + mat[1][2] * z,
        mat[2][0] * x + mat[2][1] * y + mat[2][2] * z
      ];
    };
    const sx = Math.hypot(mat[0][0], mat[1][0], mat[2][0]) || 1;
    const rot = Math.atan2(mat[1][0], mat[0][0]);
    const det2 = mat[0][0] * mat[1][1] - mat[0][1] * mat[1][0];
    const reflected = det2 < 0;

    const transformPairs = (pairs) => {
      const type = getDxfValue(pairs, 0);
      for (const pair of pairs) {
        const c = pair[0], v = pair[1];
        if (Array.isArray(v)) {
          const isDirVec = (c === 11 && (type === 'RAY' || type === 'XLINE' || type === 'ELLIPSE' || type === 'MTEXT' || type === 'IMAGE'))
            || (c === 12 && (type === 'IMAGE' || type === 'SPLINE'))
            || (c === 13 && type === 'SPLINE');
          if (isDirVec) {
            const nv = applyVec(v);
            if (type === 'RAY' || type === 'XLINE') pair[1] = vNorm(nv);
            else if (type === 'SPLINE') pair[1] = sx > 1e-12 ? [nv[0] / sx, nv[1] / sx, nv[2] / sx] : nv;
            else pair[1] = nv;
          }
          else if (c === 10 || c === 11 || c === 12 || c === 13 || c === 14 || c === 15 || c === 16) pair[1] = applyPt(v);
        } else if (typeof v === 'number') {
          if (c === 40 && (type === 'CIRCLE' || type === 'ARC' || type === 'TEXT' || type === 'MTEXT' || type === 'ATTRIB')) {
            pair[1] = v * sx;
          } else if (c === 42 && (type === 'LWPOLYLINE' || type === 'VERTEX') && reflected) {
            pair[1] = -v;
          } else if (c === 41 && type === 'INSERT') {
            pair[1] = reflected ? -v * sx : v * sx;
          } else if ((c === 42 || c === 43) && type === 'INSERT') {
            pair[1] = v * sx;
          } else if (c === 50 && (type === 'TEXT' || type === 'MTEXT' || type === 'INSERT' || type === 'ATTRIB')) {
            pair[1] = normAngle(reflected ? (rot - v) : (v + rot));
          }
        }
      }
      if (type === 'ARC') {
        const saP = pairs.find(p => p[0] === 50);
        const eaP = pairs.find(p => p[0] === 51);
        if (saP && eaP) {
          const d0 = applyVec([Math.cos(saP[1]), Math.sin(saP[1]), 0]);
          const d1 = applyVec([Math.cos(eaP[1]), Math.sin(eaP[1]), 0]);
          const a0 = normAngle(Math.atan2(d0[1], d0[0]));
          const a1 = normAngle(Math.atan2(d1[1], d1[0]));
          if (reflected) { saP[1] = a1; eaP[1] = a0; }
          else { saP[1] = a0; eaP[1] = a1; }
        }
      }
    };

    transformPairs(ent.dxf);
    if (ent.subentities) {
      for (const sid of ent.subentities) {
        const sub = this.entityMap.get(sid);
        if (sub && !sub.deleted) transformPairs(sub.dxf);
      }
    }
    this.modified = true;
  }

  /**
   * Mirror an entity across 2D line p1 -> p2, returning the new mirrored entity (or replacing in place if deleteSrc).
   */
  mirrorEntity(srcId, p1, p2, deleteSrc = false) {
    const dx = p2[0] - p1[0], dy = p2[1] - p1[1];
    const len2 = dx * dx + dy * dy;
    if (len2 < 1e-15) return null;
    const ux = dx / Math.sqrt(len2), uy = dy / Math.sqrt(len2);
    // 2D reflection matrix across line through p1 along unit vector (ux, uy):
    // R = [[2*ux^2 - 1, 2*ux*uy], [2*ux*uy, 2*uy^2 - 1]], t = p1 - R*p1
    const r00 = 2 * ux * ux - 1;
    const r01 = 2 * ux * uy;
    const r10 = r01;
    const r11 = 2 * uy * uy - 1;
    const tx = p1[0] - (r00 * p1[0] + r01 * p1[1]);
    const ty = p1[1] - (r10 * p1[0] + r11 * p1[1]);
    const mat = [
      [r00, r01, 0, tx],
      [r10, r11, 0, ty],
      [0,   0,   1, 0],
      [0,   0,   0, 1]
    ];
    const target = deleteSrc ? this.entityMap.get(Number(srcId)) : this.cloneEntity(srcId);
    if (!target) return null;
    this.transformEntityByMatrix(target, mat);
    const tType = getDxfValue(target.dxf, 0);
    if (tType === 'TEXT' || tType === 'MTEXT' || tType === 'ATTRIB') {
      if (Number(this.getSysvar('MIRRTEXT') || 0) !== 0) {
        if (tType === 'TEXT' || tType === 'ATTRIB') {
          const p71 = target.dxf.find(p => p[0] === 71);
          if (p71) p71[1] = (p71[1] || 0) ^ 2;
          else target.dxf.push([71, 2]);
        }
      } else {
        // MIRRTEXT=0: keep text readable (rotate +PI to counteract reflection flip across mirror line)
        const p50 = target.dxf.find(p => p[0] === 50);
        if (p50) p50[1] = normAngle(p50[1] + Math.PI);
        if (tType === 'MTEXT') {
          const p11 = target.dxf.find(p => p[0] === 11);
          if (p11 && Array.isArray(p11[1])) p11[1] = [-p11[1][0], -p11[1][1], p11[1][2] || 0];
        }
      }
    }
    return target;
  }

  // ---- Undo Snapshots ----

  takeSnapshot() {
    const snapEntities = this.entities.map(e => ({
      id: e.id,
      handle: e.handle,
      deleted: e.deleted,
      drawOrder: e.drawOrder,
      space: e.space,
      dxf: cloneDxfPairs(e.dxf),
      xdata: [...e.xdata.entries()].map(([k, v]) => [k, cloneDxfPairs(v)]),
      dynamicProps: e.dynamicProps ? e.dynamicProps.map(p => ({ ...p })) : null,
      effectiveName: e.effectiveName,
      subentities: e.subentities ? [...e.subentities] : null,
      parentId: e.parentId,
      vpFrozenLayers: e.vpFrozenLayers ? [...e.vpFrozenLayers] : null
    }));
    const snapLayers = [...this.tables.LAYER.values()].map(l => ({
      id: l.id, handle: l.handle, name: l.name, dxf: cloneDxfPairs(l.dxf)
    }));
    const snapBlocks = [...this.tables.BLOCK.values()].map(b => ({
      id: b.id, handle: b.handle, name: b.name,
      basePoint: [...(b.basePoint || [0, 0, 0])],
      isLayout: b.isLayout, layoutName: b.layoutName,
      isXref: b.isXref, isOverlay: b.isOverlay, isUnloaded: b.isUnloaded,
      xrefPath: b.xrefPath, xrefState: b.xrefState,
      isDynamic: b.isDynamic, evalGraph: cloneEvalGraph(b.evalGraph),
      visibilityStates: b.visibilityStates ? [...b.visibilityStates] : null,
      comments: b.comments || '',
      dxf: cloneDxfPairs(b.dxf),
      entities: (b.entities || []).map(be => ({
        id: be.id, handle: be.handle, deleted: be.deleted, dxf: cloneDxfPairs(be.dxf),
        xdata: [...(be.xdata?.entries() || [])].map(([k, v]) => [k, cloneDxfPairs(v)])
      }))
    }));
    const snapSysvars = new Map();
    for (const [k, v] of this.sysvars.entries()) {
      snapSysvars.set(k, Array.isArray(v) ? [...v] : v);
    }
    return {
      nextId: this.nextId,
      nextHandle: this.nextHandle,
      nextDrawOrder: this.nextDrawOrder,
      entities: snapEntities,
      layers: snapLayers,
      blocks: snapBlocks,
      sysvars: snapSysvars,
      modified: this.modified
    };
  }

  restoreSnapshot(snap) {
    this.nextId = snap.nextId;
    this.nextHandle = snap.nextHandle;
    this.nextDrawOrder = snap.nextDrawOrder;
    this.modified = snap.modified;

    // Remove graphical entities from entityMap/handleMap and restore
    for (const e of this.entities) {
      this.entityMap.delete(e.id);
      this.handleMap.delete(e.handle);
    }
    this.entities = snap.entities.map(s => {
      const rec = {
        id: s.id, handle: s.handle, deleted: s.deleted, drawOrder: s.drawOrder, space: s.space,
        dxf: cloneDxfPairs(s.dxf),
        xdata: new Map(s.xdata.map(([k, v]) => [k, cloneDxfPairs(v)])),
        dynamicProps: s.dynamicProps ? s.dynamicProps.map(p => ({ ...p })) : null,
        effectiveName: s.effectiveName,
        subentities: s.subentities ? [...s.subentities] : null,
        parentId: s.parentId,
        vpFrozenLayers: s.vpFrozenLayers ? new Set(s.vpFrozenLayers) : null
      };
      this.entityMap.set(rec.id, rec);
      this.handleMap.set(rec.handle, rec);
      return rec;
    });

    this.tables.LAYER.clear();
    for (const l of snap.layers) {
      const rec = {
        id: l.id, handle: l.handle, isTableRecord: true, tableType: 'LAYER',
        name: l.name, dxf: cloneDxfPairs(l.dxf), xdata: new Map()
      };
      this.tables.LAYER.set(l.name.toUpperCase(), rec);
      this.entityMap.set(rec.id, rec);
      this.handleMap.set(rec.handle, rec);
    }

    if (Array.isArray(snap.blocks)) {
      this.tables.BLOCK.clear();
      for (const b of snap.blocks) {
        const blkEnts = b.entities.map(be => {
          const er = {
            id: be.id, handle: be.handle, deleted: be.deleted, inBlockDef: true,
            dxf: cloneDxfPairs(be.dxf),
            xdata: new Map(be.xdata.map(([k, v]) => [k, cloneDxfPairs(v)]))
          };
          this.entityMap.set(er.id, er);
          this.handleMap.set(er.handle, er);
          return er;
        });
        const rec = {
          id: b.id, handle: b.handle, isTableRecord: true, tableType: 'BLOCK',
          name: b.name, basePoint: [...b.basePoint], isLayout: b.isLayout, layoutName: b.layoutName,
          isXref: b.isXref, isOverlay: b.isOverlay, isUnloaded: b.isUnloaded,
          xrefPath: b.xrefPath, xrefState: b.xrefState,
          isDynamic: b.isDynamic, evalGraph: cloneEvalGraph(b.evalGraph),
          visibilityStates: b.visibilityStates ? [...b.visibilityStates] : null,
          comments: b.comments, entities: blkEnts, dxf: cloneDxfPairs(b.dxf), xdata: new Map()
        };
        this.tables.BLOCK.set(b.name.toUpperCase(), rec);
        this.entityMap.set(rec.id, rec);
        this.handleMap.set(rec.handle, rec);
      }
    }

    this.sysvars = new Map();
    for (const [k, v] of snap.sysvars.entries()) {
      this.sysvars.set(k, Array.isArray(v) ? [...v] : v);
    }
  }

  beginUndoGroup() {
    this.undoGroups.push(this.takeSnapshot());
    this.undoDepth++;
  }

  endUndoGroup() {
    if (this.undoDepth > 0) {
      const snap = this.undoGroups.pop();
      this.undoHistory.push(snap);
      this.redoHistory = [];
      this.undoDepth--;
    } else {
      // Match AutoCAD vla-EndUndoMark (no-op at depth 0), while recording unmatched EndUndo calls for auditing
      this.unmatchedEndUndoCount++;
    }
  }

  markUndo() {
    this.undoMarks.push(this.takeSnapshot());
  }

  undoToMark() {
    let snap = this.undoMarks.pop() || this.undoHistory.pop();
    if (!snap && this.undoGroups.length > 0) {
      snap = this.undoGroups.pop();
      if (this.undoDepth > 0) this.undoDepth--;
    }
    if (snap) {
      (this.redoHistory ||= []).push(this.takeSnapshot());
      this.restoreSnapshot(snap);
    }
  }

  undoLast() {
    let snap = this.undoHistory.pop();
    if (!snap && this.undoGroups.length > 0) {
      snap = this.undoGroups.pop();
      if (this.undoDepth > 0) this.undoDepth--;
    }
    if (snap) {
      (this.redoHistory ||= []).push(this.takeSnapshot());
      this.restoreSnapshot(snap);
    }
  }

  /**
   * Compute structured before/after diff between two database snapshots (for UI highlights & assertions).
   */
  static diffSnapshots(before, after) {
    const bMap = new Map(before.entities.filter(e => !e.deleted && !e.parentId).map(e => [e.id, e]));
    const aMap = new Map(after.entities.filter(e => !e.deleted && !e.parentId).map(e => [e.id, e]));
    const added = [];
    const deleted = [];
    const modified = [];

    for (const [id, ent] of aMap.entries()) {
      if (!bMap.has(id)) {
        added.push({ id, handle: ent.handle, type: getDxfValue(ent.dxf, 0), layer: getDxfValue(ent.dxf, 8) });
      } else {
        const old = bMap.get(id);
        const sameDxf = JSON.stringify(old.dxf) === JSON.stringify(ent.dxf);
        const sameOrder = old.drawOrder === ent.drawOrder;
        const sameVp = JSON.stringify(old.vpFrozenLayers) === JSON.stringify(ent.vpFrozenLayers);
        const sameXd = JSON.stringify(old.xdata) === JSON.stringify(ent.xdata);
        if (!sameDxf || !sameOrder || !sameVp || !sameXd) {
          modified.push({
            id, handle: ent.handle,
            type: getDxfValue(ent.dxf, 0),
            layer: getDxfValue(ent.dxf, 8),
            drawOrderChanged: !sameOrder,
            dxfChanged: !sameDxf
          });
        }
      }
    }
    for (const [id, ent] of bMap.entries()) {
      if (!aMap.has(id)) {
        deleted.push({ id, handle: ent.handle, type: getDxfValue(ent.dxf, 0), layer: getDxfValue(ent.dxf, 8) });
      }
    }

    const layerChanges = [];
    const bLay = new Map(before.layers.map(l => [l.name.toUpperCase(), l]));
    const aLay = new Map(after.layers.map(l => [l.name.toUpperCase(), l]));
    for (const [k, l] of aLay.entries()) {
      if (!bLay.has(k)) layerChanges.push({ name: l.name, change: 'added' });
      else if (JSON.stringify(bLay.get(k).dxf) !== JSON.stringify(l.dxf)) layerChanges.push({ name: l.name, change: 'modified' });
    }
    for (const [k, l] of bLay.entries()) {
      if (!aLay.has(k)) layerChanges.push({ name: l.name, change: 'deleted' });
    }

    const sysvarChanges = [];
    const trackVars = ['CMDECHO', 'OSMODE', 'CLAYER', 'SELECTIONCYCLING', 'PEDITACCEPT', 'FILEDIA', 'EXPERT', 'DIMTIH', 'DIMTOH', 'DYNPROMPT', 'PICKFIRST', 'COPYMODE', 'CTAB', 'TILEMODE'];
    for (const k of trackVars) {
      const bv = before.sysvars.get(k);
      const av = after.sysvars.get(k);
      if (JSON.stringify(bv) !== JSON.stringify(av)) {
        sysvarChanges.push({ name: k, before: bv, after: av });
      }
    }

    return { added, deleted, modified, layerChanges, sysvarChanges };
  }

  /**
   * Serialize lightweight visual scene for Canvas rendering (works in Web Worker postMessage!).
   */
  toRenderScene() {
    const layers = {};
    for (const l of this.tables.LAYER.values()) {
      const flags = getDxfValue(l.dxf, 70) || 0;
      const color = getDxfValue(l.dxf, 62) ?? 7;
      layers[l.name] = {
        name: l.name,
        color: Math.abs(color),
        off: color < 0,
        frozen: (flags & 1) === 1,
        locked: (flags & 4) === 4,
        plottable: (getDxfValue(l.dxf, 290) ?? 1) !== 0,
        linetype: getDxfValue(l.dxf, 6) || 'Continuous'
      };
    }

    const blocks = {};
    for (const b of this.tables.BLOCK.values()) {
      if (b.isLayout) continue;
      blocks[b.name] = {
        name: b.name,
        basePoint: b.basePoint,
        isXref: b.isXref,
        xrefPath: b.xrefPath,
        xrefState: b.xrefState,
        isDynamic: b.isDynamic,
        visibilityStates: b.visibilityStates ? [...b.visibilityStates] : null,
        evalGraph: cloneEvalGraph(b.evalGraph),
        entities: b.entities.filter(e => !e.deleted && !e.isBlockParamEntity).map(e => ({ id: e.id, handle: e.handle, dxf: cloneDxfPairs(e.dxf) }))
      };
    }

    const activeEnts = this.entities
      .filter(e => !e.deleted && !e.parentId)
      .sort((a, b) => a.drawOrder - b.drawOrder)
      .map(e => {
        const isInsert = getDxfValue(e.dxf, 0) === 'INSERT';
        const blk = isInsert ? this.tables.BLOCK.get((e.effectiveName || getDxfValue(e.dxf, 2) || '').toUpperCase()) : null;
        const evalRes = (isInsert && blk && blk.isDynamic) ? evaluateInsertToWorldDxf(this, e) : null;
        return {
          id: e.id,
          handle: e.handle,
          space: e.space,
          drawOrder: e.drawOrder,
          dxf: cloneDxfPairs(e.dxf),
          effectiveName: e.effectiveName,
          dynamicProps: e.dynamicProps ? e.dynamicProps.map(p => ({ ...p })) : (blk?.isDynamic ? buildDynamicPropsForBlock(blk) : null),
          evaluatedEntities: evalRes ? evalRes.entities : null,
          grips: evalRes ? evalRes.grips : null,
          subentities: e.subentities ? e.subentities.map(sid => {
            const s = this.entityMap.get(sid);
            return s && !s.deleted ? { id: s.id, dxf: cloneDxfPairs(s.dxf) } : null;
          }).filter(Boolean) : null
        };
      });

    return {
      space: this.getSysvar('TILEMODE') === 1 ? 'Model' : (this.getSysvar('CTAB') || 'Layout1'),
      clayer: this.getSysvar('CLAYER'),
      ucs: this.getUcs(),
      selectedIds: [...this.impliedSelection],
      layouts: [...this.layouts.keys()],
      layers,
      blocks,
      entities: activeEnts
    };
  }
}
