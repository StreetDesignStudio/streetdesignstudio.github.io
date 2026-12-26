# SDS AutoLISP Corpus Inventory & Coverage Table

- **Repository commit:** `e44aeb9`
- **Tracked `.lsp` files:** 143 (130 single commands, 8 suites, 4 build tools, 1 acceptance script, 0 other)
- **Distinct `c:` commands & aliases across suites:** 238
- **Distinct `c:` commands & aliases across single files:** 222
- **Distinct `c:` commands in build tools:** 5
- **Distinct `c:` commands in acceptance harness:** 2
- **Parse errors across all 143 files:** 0
- **Files using DCL dialogs:** 9

## Core, Database, Selection & Interaction Built-ins (140 total)

| Name | Category | Single Cmd Files | All Files | Occurrences |
|---|---|---:|---:|---:|
| `SETQ` | core | 130 | 143 | 11653 |
| `IF` | core | 130 | 143 | 5052 |
| `PRINC` | interaction | 130 | 143 | 3162 |
| `STRCAT` | core | 130 | 143 | 2117 |
| `PROGN` | core | 129 | 142 | 2096 |
| `AND` | core | 128 | 141 | 1150 |
| `ITOA` | core | 114 | 127 | 816 |
| `CDR` | core | 112 | 125 | 1817 |
| `NOT` | core | 112 | 125 | 1194 |
| `1+` | core | 111 | 123 | 1122 |
| `=` | core | 109 | 122 | 2153 |
| `ASSOC` | core | 107 | 118 | 1258 |
| `>` | core | 106 | 116 | 633 |
| `CONS` | core | 105 | 117 | 1936 |
| `WHILE` | core | 105 | 117 | 680 |
| `SSGET` | selection | 102 | 112 | 314 |
| `ENTGET` | database | 98 | 109 | 476 |
| `CAR` | core | 96 | 109 | 1868 |
| `SSLENGTH` | selection | 93 | 102 | 486 |
| `LIST` | core | 91 | 104 | 2036 |
| `<` | core | 89 | 102 | 555 |
| `SSNAME` | selection | 86 | 96 | 221 |
| `/=` | core | 85 | 98 | 408 |
| `OR` | core | 83 | 93 | 423 |
| `FOREACH` | core | 80 | 92 | 781 |
| `MEMBER` | core | 80 | 91 | 292 |
| `+` | core | 72 | 85 | 891 |
| `STRCASE` | core | 71 | 84 | 455 |
| `GETVAR` | core | 71 | 84 | 436 |
| `LENGTH` | core | 69 | 81 | 498 |
| `SSSETFIRST` | selection | 69 | 75 | 181 |
| `-` | core | 66 | 77 | 718 |
| `APPEND` | core | 64 | 73 | 487 |
| `NULL` | core | 62 | 75 | 590 |
| `<=` | core | 58 | 70 | 338 |
| `SETVAR` | core | 58 | 69 | 598 |
| `>=` | core | 58 | 66 | 158 |
| `CADR` | core | 57 | 69 | 861 |
| `NTH` | core | 56 | 66 | 1006 |
| `LOGAND` | core | 56 | 66 | 154 |
| `COMMAND` | interaction | 54 | 66 | 316 |
| `WCMATCH` | core | 54 | 65 | 143 |
| `1-` | core | 51 | 61 | 237 |
| `INITGET` | interaction | 49 | 56 | 214 |
| `REVERSE` | core | 47 | 58 | 275 |
| `*` | core | 47 | 54 | 746 |
| `/` | core | 44 | 53 | 324 |
| `SUBSTR` | core | 43 | 54 | 415 |
| `STRLEN` | core | 43 | 52 | 230 |
| `SSADD` | selection | 42 | 50 | 214 |
| `GETKWORD` | interaction | 39 | 46 | 104 |
| `RTOS` | core | 38 | 48 | 367 |
| `GETSTRING` | interaction | 37 | 49 | 92 |
| `REPEAT` | core | 37 | 44 | 118 |
| `TBLSEARCH` | database | 35 | 47 | 82 |
| `MAPCAR` | core | 31 | 40 | 136 |
| `GETPOINT` | interaction | 29 | 36 | 116 |
| `CADDR` | core | 28 | 40 | 164 |
| `EQUAL` | core | 28 | 34 | 140 |
| `TRANS` | database | 28 | 33 | 121 |
| `ENTMAKEX` | database | 27 | 31 | 59 |
| `TBLOBJNAME` | database | 26 | 29 | 39 |
| `SUBST` | core | 23 | 27 | 78 |
| `APPLY` | core | 22 | 32 | 52 |
| `ABS` | core | 22 | 28 | 94 |
| `EQ` | core | 21 | 28 | 80 |
| `ENTDEL` | database | 21 | 28 | 61 |
| `DISTANCE` | core | 20 | 27 | 67 |
| `ENTMOD` | database | 20 | 23 | 51 |
| `ATOI` | core | 19 | 27 | 51 |
| `ATAN` | core | 18 | 23 | 68 |
| `SIN` | core | 18 | 23 | 60 |
| `TYPE` | core | 17 | 26 | 74 |
| `COMMAND-S` | interaction | 17 | 21 | 63 |
| `COS` | core | 17 | 21 | 63 |
| `ANGLE` | core | 16 | 23 | 46 |
| `GETREAL` | interaction | 16 | 22 | 41 |
| `FIX` | core | 16 | 21 | 68 |
| `BOUNDP` | core | 16 | 19 | 63 |
| `TBLNEXT` | database | 15 | 19 | 50 |
| `SQRT` | core | 15 | 18 | 50 |
| `ENTNEXT` | database | 14 | 20 | 77 |
| `GETDIST` | interaction | 14 | 18 | 53 |
| `WRITE-LINE` | core | 12 | 20 | 292 |
| `OPEN` | core | 12 | 20 | 34 |
| `CLOSE` | core | 12 | 20 | 32 |
| `EXIT` | core | 12 | 19 | 65 |
| `ASCII` | core | 12 | 15 | 34 |
| `LAST` | core | 11 | 13 | 34 |
| `ENTLAST` | database | 10 | 17 | 26 |
| `FLOAT` | core | 10 | 14 | 37 |
| `MAX` | core | 9 | 14 | 33 |
| `GETINT` | interaction | 9 | 14 | 14 |
| `ENTSEL` | interaction | 9 | 13 | 21 |
| `BOOLE` | core | 9 | 12 | 16 |
| `ENTUPD` | database | 8 | 11 | 16 |
| `PROMPT` | interaction | 8 | 10 | 68 |
| `TEXTBOX` | core | 8 | 9 | 11 |
| `MIN` | core | 7 | 12 | 24 |
| `POLAR` | core | 7 | 11 | 63 |
| `REM` | core | 7 | 10 | 35 |
| `GRREAD` | interaction | 7 | 10 | 15 |
| `GRDRAW` | interaction | 6 | 8 | 159 |
| `MENUCMD` | core | 5 | 9 | 12 |
| `CADDDR` | core | 5 | 8 | 19 |
| `CDDDR` | core | 5 | 8 | 8 |
| `LISTP` | core | 5 | 7 | 14 |
| `SNVALID` | database | 5 | 7 | 9 |
| `ATOF` | core | 4 | 8 | 10 |
| `~` | core | 4 | 6 | 7 |
| `LOGIOR` | core | 4 | 6 | 7 |
| `EVAL` | core | 3 | 14 | 23 |
| `FINDFILE` | core | 3 | 9 | 19 |
| `CHR` | core | 3 | 7 | 30 |
| `NUMBERP` | core | 3 | 7 | 20 |
| `GETFILED` | interaction | 3 | 7 | 11 |
| `SETENV` | core | 3 | 5 | 18 |
| `ANGTOS` | core | 3 | 5 | 10 |
| `GETENV` | core | 3 | 5 | 6 |
| `NENTSEL` | interaction | 3 | 5 | 6 |
| `SET` | core | 3 | 4 | 8 |
| `REGAPP` | database | 3 | 4 | 4 |
| `READ-LINE` | core | 2 | 5 | 7 |
| `CDAR` | core | 2 | 4 | 10 |
| `CDDR` | core | 2 | 3 | 12 |
| `ENTMAKE` | database | 1 | 5 | 7 |
| `LOAD` | core | 1 | 3 | 3 |
| `ERROR` | core | 1 | 2 | 50 |
| `CAAR` | core | 1 | 2 | 10 |
| `LSH` | core | 1 | 2 | 10 |
| `GRVECS` | interaction | 1 | 2 | 6 |
| `CDDDDR` | core | 1 | 2 | 2 |
| `DISTOF` | core | 1 | 2 | 2 |
| `GETANGLE` | interaction | 1 | 2 | 2 |
| `INTERS` | core | 1 | 2 | 2 |
| `LAYOUTLIST` | core | 1 | 2 | 2 |
| `STARTAPP` | core | 1 | 2 | 2 |
| `READ` | core | 0 | 8 | 8 |
| `DICTSEARCH` | database | 0 | 2 | 4 |
| `NAMEDOBJDICT` | database | 0 | 2 | 2 |

## Visual LISP (vl-*) Functions (31 total)

| Name | Category | Single Cmd Files | All Files | Occurrences |
|---|---|---:|---:|---:|
| `VL-LOAD-COM` | vl | 130 | 143 | 156 |
| `VL-CATCH-ALL-APPLY` | vl | 60 | 72 | 446 |
| `VL-CATCH-ALL-ERROR-P` | vl | 55 | 67 | 355 |
| `VL-CATCH-ALL-ERROR-MESSAGE` | vl | 29 | 37 | 102 |
| `VL-STRING-SEARCH` | vl | 24 | 31 | 129 |
| `VL-SORT` | vl | 24 | 29 | 63 |
| `VL-FILE-DELETE` | vl | 8 | 13 | 22 |
| `VL-PRINC-TO-STRING` | vl | 7 | 15 | 36 |
| `VL-REMOVE` | vl | 7 | 9 | 12 |
| `VL-PRIN1-TO-STRING` | vl | 7 | 8 | 20 |
| `VL-FILENAME-BASE` | vl | 6 | 10 | 20 |
| `VL-STRING-TRIM` | vl | 5 | 15 | 32 |
| `VL-REMOVE-IF-NOT` | vl | 4 | 8 | 11 |
| `VL-SOME` | vl | 4 | 7 | 15 |
| `VL-FILENAME-EXTENSION` | vl | 4 | 5 | 10 |
| `VL-REMOVE-IF` | vl | 3 | 5 | 5 |
| `VL-STRING-TRANSLATE` | vl | 3 | 4 | 6 |
| `VL-LIST->STRING` | vl | 2 | 5 | 12 |
| `VL-FILENAME-DIRECTORY` | vl | 2 | 4 | 5 |
| `VL-FILE-DIRECTORY-P` | vl | 2 | 3 | 6 |
| `VL-FILE-SIZE` | vl | 2 | 3 | 6 |
| `VL-STRING-LEFT-TRIM` | vl | 2 | 3 | 3 |
| `VL-STRING->LIST` | vl | 1 | 4 | 14 |
| `VL-CMDF` | vl | 1 | 4 | 6 |
| `VL-EVERY` | vl | 1 | 4 | 6 |
| `VL-STRING-SUBST` | vl | 1 | 4 | 4 |
| `VL-DIRECTORY-FILES` | vl | 1 | 2 | 4 |
| `VL-MKDIR` | vl | 1 | 2 | 2 |
| `VL-STRING-RIGHT-TRIM` | vl | 1 | 2 | 2 |
| `VL-FILENAME-MKTEMP` | vl | 0 | 1 | 1 |
| `VL-SYMBOL-NAME` | vl | 0 | 1 | 1 |

## ActiveX / COM (vlax-*, vlax-curve-*, vla-*, dynamic properties/methods) (156 total)

| Name | Category | Single Cmd Files | All Files | Occurrences |
|---|---|---:|---:|---:|
| `VLAX-ENAME->VLA-OBJECT` | vlax | 40 | 48 | 98 |
| `VLAX-GET-ACAD-OBJECT` | vlax | 18 | 27 | 56 |
| `VLA-GET-ACTIVEDOCUMENT` | vla-get | 17 | 25 | 51 |
| `VLA-GET-NAME` | vla-get | 14 | 21 | 65 |
| `VLAX-VARIANT-VALUE` | vlax | 12 | 20 | 30 |
| `VLAX-SAFEARRAY->LIST` | vlax | 11 | 17 | 28 |
| `VLAX-INVOKE` | vlax | 10 | 16 | 44 |
| `VLAX-CURVE-GETENDPARAM` | vlax-curve | 9 | 14 | 19 |
| `VLA-ITEM` | vla-method | 8 | 15 | 47 |
| `VLAX-GET` | vlax | 8 | 14 | 29 |
| `VLA-PUT-BACKGROUNDFILL` | vla-put | 8 | 10 | 12 |
| `VLAX-GET:ISDYNAMICBLOCK` | activex-dynamic | 7 | 10 | 15 |
| `VLA-GET-COUNT` | vla-get | 7 | 10 | 14 |
| `VLAX-INVOKE:GETDYNAMICBLOCKPROPERTIES` | activex-dynamic | 6 | 12 | 25 |
| `VLAX-CURVE-GETDISTATPARAM` | vlax-curve | 6 | 10 | 12 |
| `VLAX-PROPERTY-AVAILABLE-P` | vlax | 6 | 9 | 26 |
| `VLAX-CURVE-GETSTARTPOINT` | vlax-curve | 6 | 9 | 15 |
| `VLAX-CURVE-GETENDPOINT` | vlax-curve | 6 | 9 | 13 |
| `VLA-GET-PROPERTYNAME` | vla-get | 5 | 12 | 27 |
| `VLAX-FOR` | vlax | 5 | 11 | 28 |
| `VLA-GET-BLOCKS` | vla-get | 5 | 11 | 25 |
| `VLA-GET-EFFECTIVENAME` | vla-get | 5 | 9 | 13 |
| `VLA-GET-ISXREF` | vla-get | 5 | 9 | 11 |
| `VLAX-VLA-OBJECT->ENAME` | vlax | 5 | 8 | 13 |
| `VLA-PUT-DISPLAYLOCKED` | vla-put | 5 | 6 | 9 |
| `VLA-GET-MODELSPACE` | vla-get | 4 | 10 | 15 |
| `VLA-GET-VALUE` | vla-get | 4 | 10 | 15 |
| `VLA-GET-LAYERS` | vla-get | 4 | 9 | 10 |
| `VLAX-RELEASE-OBJECT` | vlax | 4 | 8 | 15 |
| `VLA-GET-DOCUMENTS` | vla-get | 4 | 6 | 9 |
| `VLAX-PROPERTY-AVAILABLE-P:EFFECTIVENAME` | activex-dynamic | 4 | 6 | 7 |
| `VLAX-GET:EFFECTIVENAME` | activex-dynamic | 4 | 6 | 6 |
| `VLA-PUT-LAYER` | vla-put | 3 | 9 | 11 |
| `VLA-DELETE` | vla-method | 3 | 8 | 20 |
| `VLAX-MAKE-SAFEARRAY` | vlax | 3 | 8 | 9 |
| `VLA-PUT-VALUE` | vla-put | 3 | 7 | 7 |
| `VLA-PUT-NAME` | vla-put | 3 | 6 | 10 |
| `VLA-COPYOBJECTS` | vla-method | 3 | 6 | 7 |
| `VLAX-CURVE-GETCLOSESTPOINTTO` | vlax-curve | 3 | 6 | 6 |
| `VLA-GET-TEXTSTRING` | vla-get | 3 | 5 | 12 |
| `VLA-GET-LAYOUTS` | vla-get | 3 | 5 | 8 |
| `VLAX-CURVE-GETPOINTATDIST` | vlax-curve | 3 | 5 | 8 |
| `VLAX-CURVE-GETPOINTATPARAM` | vlax-curve | 3 | 5 | 7 |
| `VLAX-PROPERTY-AVAILABLE-P:ISDYNAMICBLOCK` | activex-dynamic | 3 | 5 | 5 |
| `VLA-GET-FULLNAME` | vla-get | 3 | 4 | 14 |
| `VLA-GET-SAVED` | vla-get | 3 | 4 | 7 |
| `VLA-SAVE` | vla-method | 3 | 4 | 7 |
| `VLA-COPY` | vla-method | 3 | 4 | 5 |
| `VLA-INTERSECTWITH` | vla-method | 3 | 4 | 4 |
| `VLAX-CURVE-GETPARAMATPOINT` | vlax-curve | 3 | 4 | 4 |
| `VLAX-3D-POINT` | vlax | 2 | 8 | 22 |
| `VLA-INSERTBLOCK` | vla-method | 2 | 8 | 14 |
| `VLA-GET-LAYER` | vla-get | 2 | 8 | 12 |
| `VLA-GET-ISDYNAMICBLOCK` | vla-get | 2 | 7 | 7 |
| `VLA-ADD` | vla-method | 2 | 6 | 6 |
| `VLA-GET-XSCALEFACTOR` | vla-get | 2 | 6 | 6 |
| `VLA-GET-YSCALEFACTOR` | vla-get | 2 | 6 | 6 |
| `VLA-GET-ZSCALEFACTOR` | vla-get | 2 | 6 | 6 |
| `VLA-PUT-COLOR` | vla-put | 2 | 6 | 6 |
| `VLA-GETBOUNDINGBOX` | vla-method | 2 | 5 | 5 |
| `VLA-GETINTERFACEOBJECT` | vla-method | 2 | 5 | 5 |
| `VLAX-CURVE-GETFIRSTDERIV` | vlax-curve | 2 | 4 | 14 |
| `VLA-GET-OBJECTNAME` | vla-get | 2 | 4 | 8 |
| `VLA-GET-AREA` | vla-get | 2 | 4 | 4 |
| `VLA-GET-HASATTRIBUTES` | vla-get | 2 | 4 | 4 |
| `VLA-GET-PAPERSPACE` | vla-get | 2 | 4 | 4 |
| `VLAX-PROPERTY-AVAILABLE-P:HASATTRIBUTES` | activex-dynamic | 2 | 4 | 4 |
| `VLAX-INVOKE-METHOD` | vlax | 2 | 3 | 12 |
| `VLA-PUT-LOCK` | vla-put | 2 | 3 | 8 |
| `VLAX-INVOKE:COPYOBJECTS` | activex-dynamic | 2 | 3 | 6 |
| `VLAX-PUT-PROPERTY` | vlax | 2 | 3 | 6 |
| `VLAX-SAFEARRAY-TYPE` | vlax | 2 | 3 | 6 |
| `VLAX-CREATE-OBJECT` | vlax | 2 | 3 | 4 |
| `VLA-PUT-TEXTOVERRIDE` | vla-put | 2 | 3 | 3 |
| `VLA-RELOAD` | vla-method | 2 | 3 | 3 |
| `VLAX-SAFEARRAY-GET-ELEMENT` | vlax | 2 | 3 | 3 |
| `VLAX-SAFEARRAY-PUT-ELEMENT` | vlax | 2 | 3 | 3 |
| `VLAX-SAFEARRAY-FILL` | vlax | 1 | 6 | 6 |
| `VLA-GET-INSERTIONPOINT` | vla-get | 1 | 4 | 8 |
| `VLA-ENDUNDOMARK` | vla-method | 1 | 4 | 6 |
| `VLA-GET-COLOR` | vla-get | 1 | 4 | 4 |
| `VLA-GET-ISLAYOUT` | vla-get | 1 | 4 | 4 |
| `VLA-GET-PLOTTABLE` | vla-get | 1 | 4 | 4 |
| `VLA-GET-ROTATION` | vla-get | 1 | 4 | 4 |
| `VLA-MOVE` | vla-method | 1 | 4 | 4 |
| `VLA-STARTUNDOMARK` | vla-method | 1 | 4 | 4 |
| `VLAX-MAKE-VARIANT` | vlax | 1 | 4 | 4 |
| `VLA-PUT-ACTIVEDOCUMENT` | vla-put | 1 | 2 | 6 |
| `VLAX-ERASED-P` | vlax | 1 | 2 | 6 |
| `VLA-GET-BLOCK` | vla-get | 1 | 2 | 4 |
| `VLA-GET-LOCK` | vla-get | 1 | 2 | 4 |
| `VLAX-INVOKE-METHOD:CLOSE` | activex-dynamic | 1 | 2 | 4 |
| `VLAX-PROPERTY-AVAILABLE-P:TEXTBACKGROUNDSCALEFACTOR` | activex-dynamic | 1 | 2 | 4 |
| `VLA-CLOSE` | vla-method | 1 | 2 | 2 |
| `VLA-GET-CONTENTTYPE` | vla-get | 1 | 2 | 2 |
| `VLA-GET-DISPLAYLOCKED` | vla-get | 1 | 2 | 2 |
| `VLA-GET-DOGLEGLENGTH` | vla-get | 1 | 2 | 2 |
| `VLA-GET-HANDLE` | vla-get | 1 | 2 | 2 |
| `VLA-GET-LEADERLINECOUNT` | vla-get | 1 | 2 | 2 |
| `VLA-GET-MEASUREMENT` | vla-get | 1 | 2 | 2 |
| `VLA-GET-STYLENAME` | vla-get | 1 | 2 | 2 |
| `VLA-GET-TEXTBACKGROUNDFILL` | vla-get | 1 | 2 | 2 |
| `VLA-GET-TEXTBACKGROUNDSCALEFACTOR` | vla-get | 1 | 2 | 2 |
| `VLA-GET-TEXTROTATION` | vla-get | 1 | 2 | 2 |
| `VLA-GET-UNITSTYPE` | vla-get | 1 | 2 | 2 |
| `VLA-GET-USERCOORDINATESYSTEMS` | vla-get | 1 | 2 | 2 |
| `VLA-GET-VIEWS` | vla-get | 1 | 2 | 2 |
| `VLA-GETLEADERLINEVERTICES` | vla-method | 1 | 2 | 2 |
| `VLA-OFFSET` | vla-method | 1 | 2 | 2 |
| `VLA-PUT-ASSOCIATIVEHATCH` | vla-put | 1 | 2 | 2 |
| `VLA-PUT-HATCHOBJECTTYPE` | vla-put | 1 | 2 | 2 |
| `VLA-PUT-PATTERNSCALE` | vla-put | 1 | 2 | 2 |
| `VLA-PUT-PLOTTABLE` | vla-put | 1 | 2 | 2 |
| `VLA-PUT-STYLESHEET` | vla-put | 1 | 2 | 2 |
| `VLA-PUT-TEXTBACKGROUNDFILL` | vla-put | 1 | 2 | 2 |
| `VLA-PUT-TEXTBACKGROUNDSCALEFACTOR` | vla-put | 1 | 2 | 2 |
| `VLA-PUT-TEXTROTATION` | vla-put | 1 | 2 | 2 |
| `VLA-PUT-TEXTSTRING` | vla-put | 1 | 2 | 2 |
| `VLA-REGEN` | vla-method | 1 | 2 | 2 |
| `VLA-SETPATTERN` | vla-method | 1 | 2 | 2 |
| `VLAX-CURVE-GETAREA` | vlax-curve | 1 | 2 | 2 |
| `VLAX-CURVE-GETPARAMATDIST` | vlax-curve | 1 | 2 | 2 |
| `VLAX-GET-PROPERTY` | vlax | 1 | 2 | 2 |
| `VLAX-GET-PROPERTY:WORKBOOKS` | activex-dynamic | 1 | 2 | 2 |
| `VLAX-GET:CLOSED` | activex-dynamic | 1 | 2 | 2 |
| `VLAX-GET:VALUE` | activex-dynamic | 1 | 2 | 2 |
| `VLAX-INVOKE-METHOD:OPEN` | activex-dynamic | 1 | 2 | 2 |
| `VLAX-INVOKE-METHOD:QUIT` | activex-dynamic | 1 | 2 | 2 |
| `VLAX-INVOKE-METHOD:READ` | activex-dynamic | 1 | 2 | 2 |
| `VLAX-INVOKE-METHOD:SAVEAS` | activex-dynamic | 1 | 2 | 2 |
| `VLAX-INVOKE:LOADFROMFILE` | activex-dynamic | 1 | 2 | 2 |
| `VLAX-INVOKE:OPEN` | activex-dynamic | 1 | 2 | 2 |
| `VLAX-PROPERTY-AVAILABLE-P:PLOTTABLE` | activex-dynamic | 1 | 2 | 2 |
| `VLAX-PROPERTY-AVAILABLE-P:TEXTBACKGROUNDFILL` | activex-dynamic | 1 | 2 | 2 |
| `VLAX-PROPERTY-AVAILABLE-P:TEXTROTATION` | activex-dynamic | 1 | 2 | 2 |
| `VLAX-PUT-PROPERTY:DISPLAYALERTS` | activex-dynamic | 1 | 2 | 2 |
| `VLAX-PUT-PROPERTY:POSITION` | activex-dynamic | 1 | 2 | 2 |
| `VLAX-PUT-PROPERTY:TYPE` | activex-dynamic | 1 | 2 | 2 |
| `VLA-GET-READONLY` | vla-get | 0 | 4 | 4 |
| `VLA-PUT-COMMENTS` | vla-put | 0 | 2 | 4 |
| `VLAX-GET:ALLOWEDVALUES` | activex-dynamic | 0 | 2 | 4 |
| `VLA-ADDITEMS` | vla-method | 0 | 2 | 2 |
| `VLA-GET-ALLOWEDVALUES` | vla-get | 0 | 2 | 2 |
| `VLA-GET-OWNERID` | vla-get | 0 | 2 | 2 |
| `VLA-GET-SELECTIONSETS` | vla-get | 0 | 2 | 2 |
| `VLA-GETDYNAMICBLOCKPROPERTIES` | vla-method | 0 | 2 | 2 |
| `VLA-OBJECTIDTOOBJECT` | vla-method | 0 | 2 | 2 |
| `VLA-OPEN` | vla-method | 0 | 2 | 2 |
| `VLA-PUT-LINETYPE` | vla-put | 0 | 2 | 2 |
| `VLA-PUT-LINEWEIGHT` | vla-put | 0 | 2 | 2 |
| `VLA-PUT-XSCALEFACTOR` | vla-put | 0 | 2 | 2 |
| `VLA-PUT-YSCALEFACTOR` | vla-put | 0 | 2 | 2 |
| `VLA-PUT-ZSCALEFACTOR` | vla-put | 0 | 2 | 2 |
| `VLA-WBLOCK` | vla-method | 0 | 2 | 2 |
| `VLAX-SAFEARRAY-GET-U-BOUND` | vlax | 0 | 2 | 2 |
| `VLAX-VARIANT-TYPE` | vlax | 0 | 2 | 2 |

## DCL Dialog Functions (8 total)

| Name | Category | Single Cmd Files | All Files | Occurrences |
|---|---|---:|---:|---:|
| `ACTION_TILE` | dcl | 7 | 9 | 18 |
| `UNLOAD_DIALOG` | dcl | 7 | 9 | 18 |
| `ADD_LIST` | dcl | 7 | 9 | 9 |
| `END_LIST` | dcl | 7 | 9 | 9 |
| `LOAD_DIALOG` | dcl | 7 | 9 | 9 |
| `NEW_DIALOG` | dcl | 7 | 9 | 9 |
| `START_DIALOG` | dcl | 7 | 9 | 9 |
| `START_LIST` | dcl | 7 | 9 | 9 |

## Express Tools (acet-*) Functions (0 total)

| Name | Category | Single Cmd Files | All Files | Occurrences |
|---|---|---:|---:|---:|

## AutoCAD Commands Invoked via command / command-s / vl-cmdf (41 total)

| Name | Category | Single Cmd Files | All Files | Occurrences |
|---|---|---:|---:|---:|
| `UNDO` | core | 25 | 31 | 110 |
| `ZOOM` | core | 7 | 12 | 19 |
| `REGEN` | core | 6 | 8 | 11 |
| `<CANCEL/EMPTY>` | core | 5 | 8 | 15 |
| `PEDIT` | core | 5 | 7 | 9 |
| `BREAK` | core | 4 | 6 | 8 |
| `DRAWORDER` | core | 4 | 6 | 7 |
| `UCS` | core | 4 | 5 | 22 |
| `CHPROP` | core | 4 | 5 | 14 |
| `-BLOCK` | core | 4 | 5 | 8 |
| `-INSERT` | core | 4 | 5 | 8 |
| `-LAYER` | core | 3 | 4 | 6 |
| `-VPLAYER` | core | 3 | 4 | 6 |
| `PLAN` | core | 3 | 4 | 6 |
| `ROTATE` | core | 3 | 4 | 6 |
| `-XREF` | core | 3 | 4 | 5 |
| `SCALE` | core | 3 | 4 | 5 |
| `<DYNAMIC>` | core | 3 | 4 | 4 |
| `J` | core | 3 | 4 | 4 |
| `COPY` | core | 2 | 4 | 4 |
| `COPYBASE` | core | 2 | 4 | 4 |
| `-VIEW` | core | 2 | 3 | 16 |
| `INSERT` | core | 2 | 3 | 6 |
| `DIMALIGNED` | core | 2 | 3 | 3 |
| `PSPACE` | core | 1 | 2 | 6 |
| `-RENAME` | core | 1 | 2 | 2 |
| `BACTIONTOOL` | core | 1 | 2 | 2 |
| `BCLOSE` | core | 1 | 2 | 2 |
| `BEDIT` | core | 1 | 2 | 2 |
| `BPARAMETER` | core | 1 | 2 | 2 |
| `BSAVE` | core | 1 | 2 | 2 |
| `CHSPACE` | core | 1 | 2 | 2 |
| `EXPLODE` | core | 1 | 2 | 2 |
| `EXPORTLAYOUT` | core | 1 | 2 | 2 |
| `EXTEND` | core | 1 | 2 | 2 |
| `MLEADER` | core | 1 | 2 | 2 |
| `MOVE` | core | 1 | 2 | 2 |
| `MSPACE` | core | 1 | 2 | 2 |
| `QSAVE` | core | 1 | 2 | 2 |
| `REGENALL` | core | 1 | 2 | 2 |
| `DISCARD` | core | 0 | 2 | 2 |

## System Variables Read (getvar) (41 total)

| Name | Category | Single Cmd Files | All Files | Occurrences |
|---|---|---:|---:|---:|
| `CMDECHO` | core | 44 | 52 | 98 |
| `CLAYER` | core | 16 | 22 | 37 |
| `OSMODE` | core | 10 | 16 | 25 |
| `TEXTSTYLE` | core | 10 | 12 | 22 |
| `TEXTSIZE` | core | 10 | 12 | 18 |
| `TEMPPREFIX` | core | 8 | 12 | 12 |
| `SELECTIONCYCLING` | core | 7 | 10 | 13 |
| `DWGPREFIX` | core | 6 | 12 | 23 |
| `TILEMODE` | core | 6 | 10 | 12 |
| `CMDACTIVE` | core | 5 | 8 | 15 |
| `UCSXDIR` | core | 5 | 7 | 10 |
| `DWGNAME` | core | 4 | 10 | 13 |
| `VIEWSIZE` | core | 4 | 6 | 7 |
| `PEDITACCEPT` | core | 4 | 5 | 8 |
| `CVPORT` | core | 3 | 6 | 12 |
| `CTAB` | core | 3 | 5 | 6 |
| `FILEDIA` | core | 3 | 4 | 12 |
| `ACADVER` | core | 2 | 6 | 8 |
| `CDATE` | core | 2 | 6 | 7 |
| `INSUNITS` | core | 2 | 4 | 6 |
| `DYNPROMPT` | core | 2 | 3 | 4 |
| `DIMTIH` | core | 2 | 3 | 3 |
| `DIMTOH` | core | 2 | 3 | 3 |
| `ERRNO` | core | 2 | 3 | 3 |
| `VIEWCTR` | core | 2 | 3 | 3 |
| `EXPERT` | core | 1 | 2 | 2 |
| `LAYERNOTIFY` | core | 1 | 2 | 2 |
| `PICKBOX` | core | 1 | 2 | 2 |
| `PSTYLEMODE` | core | 1 | 2 | 2 |
| `SCREENSIZE` | core | 1 | 2 | 2 |
| `SSFOUND` | core | 1 | 2 | 2 |
| `UCSFOLLOW` | core | 1 | 2 | 2 |
| `UCSVIEW` | core | 1 | 2 | 2 |
| `VISRETAIN` | core | 1 | 2 | 2 |
| `XREFNOTIFY` | core | 1 | 2 | 2 |
| `BLOCKEDITOR` | core | 0 | 2 | 10 |
| `UNDOCTL` | core | 0 | 2 | 2 |
| `COPYMODE` | core | 0 | 1 | 2 |
| `PICKFIRST` | core | 0 | 1 | 2 |
| `DBMOD` | core | 0 | 1 | 1 |
| `DWGTITLED` | core | 0 | 1 | 1 |

## System Variables Written (setvar) (20 total)

| Name | Category | Single Cmd Files | All Files | Occurrences |
|---|---|---:|---:|---:|
| `CMDECHO` | core | 44 | 52 | 284 |
| `OSMODE` | core | 10 | 16 | 63 |
| `SELECTIONCYCLING` | core | 7 | 10 | 44 |
| `PEDITACCEPT` | core | 4 | 5 | 24 |
| `FILEDIA` | core | 3 | 4 | 37 |
| `CLAYER` | core | 2 | 5 | 14 |
| `DIMTIH` | core | 2 | 3 | 12 |
| `DIMTOH` | core | 2 | 3 | 12 |
| `DYNPROMPT` | core | 2 | 3 | 12 |
| `CTAB` | core | 2 | 3 | 8 |
| `ERRNO` | core | 2 | 3 | 3 |
| `EXPERT` | core | 1 | 2 | 6 |
| `LAYERNOTIFY` | core | 1 | 2 | 6 |
| `UCSFOLLOW` | core | 1 | 2 | 6 |
| `VISRETAIN` | core | 1 | 2 | 6 |
| `XREFNOTIFY` | core | 1 | 2 | 6 |
| `UCSVIEW` | core | 1 | 2 | 4 |
| `INSUNITS` | core | 0 | 2 | 4 |
| `PICKFIRST` | core | 0 | 1 | 2 |
| `COPYMODE` | core | 0 | 1 | 1 |

## DXF Entity Types Referenced (Group 0) (30 total)

| Name | Category | Single Cmd Files | All Files | Occurrences |
|---|---|---:|---:|---:|
| `LWPOLYLINE` | core | 27 | 32 | 77 |
| `MTEXT` | core | 23 | 27 | 65 |
| `TEXT` | core | 21 | 25 | 58 |
| `INSERT` | core | 16 | 24 | 41 |
| `MULTILEADER` | core | 14 | 17 | 38 |
| `ARC` | core | 12 | 15 | 30 |
| `DIMENSION` | core | 11 | 14 | 26 |
| `LINE` | core | 10 | 13 | 24 |
| `POLYLINE` | core | 9 | 11 | 20 |
| `VIEWPORT` | core | 6 | 8 | 10 |
| `HATCH` | core | 4 | 5 | 9 |
| `IMAGE` | core | 3 | 5 | 5 |
| `WIPEOUT` | core | 2 | 3 | 3 |
| `ATTRIB` | core | 1 | 2 | 4 |
| `ATTDEF` | core | 1 | 2 | 2 |
| `CIRCLE` | core | 1 | 2 | 2 |
| `DGNUNDERLAY` | core | 1 | 2 | 2 |
| `DWFUNDERLAY` | core | 1 | 2 | 2 |
| `ELLIPSE` | core | 1 | 2 | 2 |
| `LEADER` | core | 1 | 2 | 2 |
| `OLE2FRAME` | core | 1 | 2 | 2 |
| `PDFUNDERLAY` | core | 1 | 2 | 2 |
| `RAY` | core | 1 | 2 | 2 |
| `SPLINE` | core | 1 | 2 | 2 |
| `UNITLESS` | core | 1 | 2 | 2 |
| `XLINE` | core | 1 | 2 | 2 |
| `*ACTION*` | core | 0 | 2 | 2 |
| `*GRIP*` | core | 0 | 2 | 2 |
| `*PARAMETER*` | core | 0 | 2 | 2 |
| `LAYER` | core | 0 | 2 | 2 |

## COM External Objects (vlax-create-object / vlax-get-object) (1 total)

| Name | Category | Single Cmd Files | All Files | Occurrences |
|---|---|---:|---:|---:|
| `<LIST>` | core | 0 | 2 | 2 |

## Files Using DCL Dialogs

- `public/downloads/autolisp/EASYLAYER.lsp`
- `public/downloads/autolisp/EASYSELECT.lsp`
- `public/downloads/autolisp/commands/FLAYFREEZE.lsp`
- `public/downloads/autolisp/commands/FLAYRENAME.lsp`
- `public/downloads/autolisp/commands/FLAYTHAW.lsp`
- `public/downloads/autolisp/commands/LAYCB.lsp`
- `public/downloads/autolisp/commands/LQSEL.lsp`
- `public/downloads/autolisp/commands/VPLAYFRZ.lsp`
- `public/downloads/autolisp/commands/VPLAYTHW.lsp`
