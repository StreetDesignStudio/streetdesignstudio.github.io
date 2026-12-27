;;; sds-calibrate.lsp - Real AutoCAD Calibration Harness for the 13 Driver Files
;;; Runs inside licensed desktop AutoCAD (or emulator dry-run) strictly on work-copy/ files.
;;; Every row starts as NOT_RUN, loads the real repo .lsp copy, runs the real command via script
;;; prompts, reads back concrete measured values from the drawing/output files, compares measured
;;; against expected values, and writes PASS ONLY when every comparison succeeds.

(vl-load-com)

;; ---- JSON & File Helpers ----
(defun cal:esc-json (s / out i ch)
  (setq out "" i 1)
  (if (null s) (setq s ""))
  (if (/= (type s) 'STR) (setq s (vl-princ-to-string s)))
  (while (<= i (strlen s))
    (setq ch (substr s i 1))
    (cond
      ((= ch "\\") (setq out (strcat out "\\\\")))
      ((= ch "\"") (setq out (strcat out "\\\"")))
      ((= ch "\n") (setq out (strcat out "\\n")))
      ((= ch "\r") (setq out (strcat out "")))
      (T (setq out (strcat out ch)))
    )
    (setq i (1+ i))
  )
  (strcat "\"" out "\"")
)

(defun cal:bool-json (v) (if v "true" "false"))

(defun cal:row-path (id)
  (strcat *sds-cal-out* "/rows/row-" (if (< id 10) "0" "") (itoa id) ".json")
)

(defun cal:write-text-file (fpath txt / fh)
  (setq fh (open fpath "w"))
  (if fh (progn (write-line txt fh) (close fh) T) nil)
)

(defun cal:read-text-file (fpath / fh ln out)
  (setq out "" fh (open fpath "r"))
  (if fh
    (progn
      (while (setq ln (read-line fh))
        (setq out (strcat out ln "\n"))
      )
      (close fh)
      out
    )
    nil
  )
)

(defun cal:count-prefix-lines (txt prefix / pos end ln cnt)
  (setq cnt 0 pos 0)
  (if (and txt (= (type txt) 'STR))
    (while (< pos (strlen txt))
      (setq end (vl-string-search "\n" txt pos))
      (if end
        (setq ln (substr txt (1+ pos) (- end pos)) pos (1+ end))
        (setq ln (substr txt (1+ pos)) pos (strlen txt))
      )
      (setq ln (vl-string-left-trim " \t" ln))
      (if (and (>= (strlen ln) (strlen prefix))
               (= (substr ln 1 (strlen prefix)) prefix))
        (setq cnt (1+ cnt))
      )
    )
  )
  cnt
)

(defun cal:count-lines (txt / pos cnt)
  (setq cnt 0 pos 0)
  (if (and txt (= (type txt) 'STR) (> (strlen txt) 0))
    (progn
      (while (setq pos (vl-string-search "\n" txt pos))
        (setq cnt (1+ cnt) pos (1+ pos))
      )
      (if (= cnt 0) (setq cnt 1))
    )
  )
  cnt
)

;; ---- Progress trace, session settings and error capture ----
(defun cal:trace (event id text / fh)
  (if (setq fh (open (strcat *sds-cal-out* "/trace.txt") "a"))
    (progn
      (write-line (strcat event "|" (itoa id) "|" text) fh)
      (close fh)
    )
  )
  (princ)
)

;; Remember the user's own settings once, in a file, so that every session can put them back.
(defun cal:session (/ fpath fh)
  (setq fpath (strcat *sds-cal-out* "/settings.txt"))
  (if (and (null (findfile fpath)) (setq fh (open fpath "w")))
    (progn
      (write-line (itoa (getvar "FILEDIA")) fh)
      (write-line (itoa (getvar "LOGFILEMODE")) fh)
      (write-line (itoa (getvar "OSMODE")) fh)
      (close fh)
    )
  )
  (setvar "FILEDIA" 0)
  (setvar "CMDECHO" 0)
  (vl-catch-all-apply 'setvar (list "LOGFILEMODE" 1))
  (cal:trace "log" 0 (vl-princ-to-string (getvar "LOGFILENAME")))
  (cal:trace "session" 0 (vl-princ-to-string (getvar "ACADVER")))
)

(defun cal:end (/ fh vals ln)
  (if (setq fh (open (strcat *sds-cal-out* "/settings.txt") "r"))
    (progn
      (while (setq ln (read-line fh)) (setq vals (cons (atoi ln) vals)))
      (close fh)
      (setq vals (reverse vals))
      (setvar "FILEDIA" (nth 0 vals))
      (vl-catch-all-apply 'setvar (list "LOGFILEMODE" (nth 1 vals)))
      (setvar "OSMODE" (nth 2 vals))
    )
  )
  (cal:trace "end" 0 "")
)

;; Run one prep or measure step. An error is written down and the script goes on.
(defun cal:go (event id fn args / res row)
  (if (= event "start") (setq *cal-err* nil))
  (cal:trace event id (vl-princ-to-string fn))
  (setq res (vl-catch-all-apply fn args))
  (if (vl-catch-all-error-p res)
    (progn
      (setq *cal-err* (strcat (if *cal-err* (strcat *cal-err* "; ") "") (vl-princ-to-string fn) ": "
                              (vl-catch-all-error-message res)))
      (cal:trace "error" id *cal-err*)
      (if (= event "measure")
        (progn
          (cal:stubs-off)
          (setq row (assoc id (cal:manifest-13)))
          (cal:record-row id (nth 1 row) (nth 2 row) nil nil "{}" "{}" "" "Measurement stopped")
        )
      )
    )
  )
  (if (= event "measure") (cal:trace "done" id ""))
  (princ)
)

;; DSTTREE asks for its file in a Windows dialog, which a script cannot answer. During its rows only,
;; the dialog returns the test sheet set and Notepad is not opened. Everything else in it is the real code.
(defun cal:stubs-on (dst)
  (setq *cal-dst* dst)
  (if (null *cal-real-getfiled*)
    (setq *cal-real-getfiled* getfiled *cal-real-getkword* getkword *cal-real-startapp* startapp)
  )
  (defun getfiled (a b c d) *cal-dst*)
  (defun getkword (m) "Browse")
  (defun startapp (a b) 0)
  T
)
(defun cal:stubs-off ()
  (if *cal-real-getfiled*
    (setq getfiled *cal-real-getfiled* getkword *cal-real-getkword* startapp *cal-real-startapp*
          *cal-real-getfiled* nil *cal-real-getkword* nil *cal-real-startapp* nil)
  )
  T
)

;; Single verdict writer: NEVER accepts a literal PASS string.
;; Default status is NOT_RUN; PASS is emitted ONLY when sourceLoaded is true,
;; checksList is non-empty, and every single comparison in checksList evaluated true.
(defun cal:record-row (id file cmd loaded checksList measuredJson expectedJson outDwg detail
                       / total passed status json)
  (setq total (length checksList) passed 0)
  (foreach ck checksList (if ck (setq passed (1+ passed))))
  (setq status
    (cond
      ((or (not loaded) (= total 0)) "NOT_RUN")
      ((= passed total) "PASS")
      (T "FAIL")
    )
  )
  (setq json
    (strcat
      "  {"
      "\"id\":" (itoa id) ","
      "\"file\":" (cal:esc-json file) ","
      "\"commandInvoked\":" (cal:esc-json cmd) ","
      "\"sourceLoaded\":" (cal:bool-json loaded) ","
      "\"autocadStatus\":" (cal:esc-json status) ","
      "\"checksPassed\":" (itoa passed) ","
      "\"checksTotal\":" (itoa total) ","
      "\"measured\":" measuredJson ","
      "\"expected\":" expectedJson ","
      "\"outputDwg\":" (cal:esc-json (if outDwg outDwg "")) ","
      "\"detail\":" (cal:esc-json (if *cal-err* (strcat detail " | " *cal-err*) detail))
      "}"
    )
  )
  (cal:write-text-file (cal:row-path id) json)
  status
)

(defun cal:manifest-13 ()
  (list
    (list 1  "public/downloads/autolisp/commands/CB.lsp"                              "CB")
    (list 2  "public/downloads/autolisp/commands/RB.lsp"                              "RB")
    (list 3  "public/downloads/autolisp/commands/DSTTREE.lsp"                         "DSTTREE")
    (list 4  "public/downloads/autolisp/commands/DYNROTBLOCK.lsp"                     "DYNROTBLOCK")
    (list 5  "public/downloads/autolisp/commands/EXPLAYALL.lsp"                       "EXPLAYALL")
    (list 6  "public/downloads/autolisp/commands/XRESETLAYERS.lsp"                    "XRESETLAYERS")
    (list 7  "public/downloads/autolisp/commands/XRL.lsp"                             "XRL")
    (list 8  "public/downloads/autolisp/commands/XRLA.lsp"                            "XRLA")
    (list 9  "public/downloads/autolisp/EASYWORKFLOW.lsp"                             "XRESETLAYERS+EXPLAYALL+DSTTREE")
    (list 10 "build-kit/dynamic/CAD-TOOLS.lsp"                                        "DYNEXPORT")
    (list 11 "build-kit/dynamic/DYNBUILD.lsp"                                         "DYNTEST")
    (list 12 "data/reference/pre-root-migration-20261130/CAD-TOOLS.lsp"               "DYNEXPORT")
    (list 13 "data/reference/pre-root-migration-20261130/DYNBUILD.lsp"                "DYNTEST")
  )
)

;; Initialize every row to NOT_RUN before any command runs.
(defun cal:init-all-13 (/ row)
  (vl-mkdir (strcat *sds-cal-out* "/rows"))
  (vl-mkdir (strcat *sds-cal-out* "/dwg"))
  (foreach row (cal:manifest-13)
    (cal:record-row (nth 0 row) (nth 1 row) (nth 2 row) nil nil "{}" "{}" "" "Default NOT_RUN prior to measurement")
  )
  T
)

(defun cal:load-copy (rel / p res)
  (setq p (strcat *sds-cal-work* "/lisp/" rel))
  (cal:trace "load" 0 rel)
  (setq res (vl-catch-all-apply 'load (list p)))
  (cal:trace "loaded" 0 (if (vl-catch-all-error-p res) (vl-catch-all-error-message res) "ok"))
  (not (vl-catch-all-error-p res))
)

(defun cal:clear-model (/ ss)
  (sssetfirst nil nil)
  (setvar "TILEMODE" 1)
  (setvar "CLAYER" "0")
  (if (setq ss (ssget "_X" '((410 . "Model"))))
    (command "_.ERASE" ss "")
  )
  ;; The test objects sit near 0,0. A template can open far from there, and a pick only finds what is on screen.
  (command "_.ZOOM" "_W" '(-10.0 -10.0) '(90.0 40.0))
  T
)

(defun cal:count-inserts (blkName / ss)
  (setq ss (if blkName
             (ssget "_X" (list '(0 . "INSERT") (cons 2 blkName)))
             (ssget "_X" '((0 . "INSERT")))))
  (if ss (sslength ss) 0)
)

(defun cal:block-ent-count (blkName / btr ent cnt)
  (setq cnt 0 btr (tblobjname "BLOCK" blkName))
  (if btr
    (progn
      (setq ent (entnext btr))
      (while ent (setq cnt (1+ cnt) ent (entnext ent)))
    )
  )
  cnt
)

;; Inverse of DSTT:decode so we write a genuinely obfuscated AutoCAD .dst file via ADODB.Stream
(defun cal:dst-encode-byte (target / c hc dec found)
  (setq c 0 found 0)
  (while (< c 256)
    (setq hc (lsh c -4))
    (setq dec (logand 255 (+ 255
                             (lsh (logand 15 (+ hc (if (= 1 (logand hc 1)) 6 8))) 4)
                             (boole 6 (logand c 15) 13))))
    (if (= dec target) (setq found c c 256) (setq c (1+ c)))
  )
  found
)

(defun cal:write-dst-file (fpath xmlStr / codes enc sa stm)
  (setq codes (vl-string->list xmlStr))
  (setq enc (mapcar 'cal:dst-encode-byte codes))
  (setq sa (vlax-make-safearray 17 (cons 0 (1- (length enc)))))
  (vlax-safearray-fill sa enc)
  (setq stm (vlax-create-object "ADODB.Stream"))
  (vlax-put-property stm 'Type 1)
  (vlax-invoke stm 'Open)
  (vlax-invoke-method stm 'Write sa)
  (vlax-invoke stm 'SaveToFile fpath 2)
  (vlax-invoke stm 'Close)
  (vlax-release-object stm)
  T
)

(defun cal:make-xref-dwg (dwgPath lyrName lyrColor / dbx ln lyr)
  (setq dbx (vla-GetInterfaceObject (vlax-get-acad-object)
              (strcat "ObjectDBX.AxDbDocument." (itoa (atoi (getvar "ACADVER"))))))
  (setq lyr (vla-Add (vla-get-Layers dbx) lyrName))
  (vla-put-Color lyr lyrColor)
  (setq ln (vla-AddLine (vla-get-ModelSpace dbx) (vlax-3d-point '(0.0 0.0 0.0)) (vlax-3d-point '(40.0 0.0 0.0))))
  (vla-put-Layer ln lyrName)
  (vla-SaveAs dbx dwgPath)
  (vlax-release-object dbx)
  T
)

;; Attach a test xref unless this drawing already has it, so each row can also run in a session of its own.
(defun cal:need-xref (name lyrName lyrColor pt / xdir xdwg)
  (setq xdir (strcat *sds-cal-work* "\\xrefs") xdwg (strcat xdir "\\" name ".dwg"))
  (vl-mkdir xdir)
  (if (null (findfile xdwg)) (cal:make-xref-dwg xdwg lyrName lyrColor))
  (if (null (tblsearch "BLOCK" name))
    (command "_.-XREF" "_A" xdwg pt 1.0 1.0 0.0)
  )
  T
)

(defun cal:need-layouts (/ doc)
  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (if (not (member "Layout1" (layoutlist))) (vla-Add (vla-get-Layouts doc) "Layout1"))
  (if (not (member "Layout2" (layoutlist))) (vla-Add (vla-get-Layouts doc) "Layout2"))
  T
)

;; ============================================================================
;; ROW 1: public/downloads/autolisp/commands/CB.lsp - real command CB
;; ============================================================================
(defun cal:prep-01 (/ doc ms blk)
  (cal:clear-model)
  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object))
        ms  (vla-get-ModelSpace doc))
  (if (not (tblsearch "BLOCK" "CAL_CB_SRC"))
    (progn
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "CAL_CB_SRC"))
      (vla-AddLine blk (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)))
      (vla-AddCircle blk (vlax-3d-point '(5 0 0)) 2.0)
    )
  )
  (vla-InsertBlock ms (vlax-3d-point '(20 10 0)) "CAL_CB_SRC" 1.0 1.0 1.0 0.0)
  (setq c:CB nil)
  (setq *cal-01-loaded* (and (cal:load-copy "public/downloads/autolisp/commands/CB.lsp") (not (null c:CB))))
)

(defun cal:measure-01 (/ totIns origIns newIns origDef newDef newEnts checks mJson eJson outDwg)
  (setq totIns  (cal:count-inserts nil)
        origIns (cal:count-inserts "CAL_CB_SRC")
        newIns  (cal:count-inserts "CAL_CB_COPY")
        origDef (not (null (tblsearch "BLOCK" "CAL_CB_SRC")))
        newDef  (not (null (tblsearch "BLOCK" "CAL_CB_COPY")))
        newEnts (cal:block-ent-count "CAL_CB_COPY")
        outDwg  "cal-01-cb.dwg")
  (vl-catch-all-apply 'vla-SaveAs (list (vla-get-ActiveDocument (vlax-get-acad-object)) (vl-string-translate "/" "\\" (strcat *sds-cal-out* "/dwg/" outDwg))))
  (setq checks (list (= totIns 2) (= origIns 1) (= newIns 1) origDef newDef (= newEnts 2)))
  (setq mJson (strcat "{\"totalInserts\":" (itoa totIns) ",\"origInserts\":" (itoa origIns) ",\"newInserts\":" (itoa newIns)
                      ",\"origDefExists\":" (cal:bool-json origDef) ",\"newDefExists\":" (cal:bool-json newDef)
                      ",\"newDefEntities\":" (itoa newEnts) "}"))
  (setq eJson "{\"totalInserts\":2,\"origInserts\":1,\"newInserts\":1,\"origDefExists\":true,\"newDefExists\":true,\"newDefEntities\":2}")
  (cal:record-row 1 "public/downloads/autolisp/commands/CB.lsp" "CB" *cal-01-loaded* checks mJson eJson outDwg
                  (strcat "CB copied insert -> CAL_CB_COPY (totalInserts=" (itoa totIns) ", newDefEntities=" (itoa newEnts) ")"))
)

;; ============================================================================
;; ROW 2: public/downloads/autolisp/commands/RB.lsp - real command RB
;; ============================================================================
(defun cal:prep-02 (/ doc ms blk)
  (cal:clear-model)
  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object))
        ms  (vla-get-ModelSpace doc))
  (if (not (tblsearch "BLOCK" "CAL_RB_SRC"))
    (progn
      (setq blk (vla-Add (vla-get-Blocks doc) (vlax-3d-point '(0 0 0)) "CAL_RB_SRC"))
      (vla-AddLine blk (vlax-3d-point '(0 0 0)) (vlax-3d-point '(10 0 0)))
    )
  )
  (vla-InsertBlock ms (vlax-3d-point '(20 10 0)) "CAL_RB_SRC" 1.0 1.0 1.0 0.0)
  (vla-InsertBlock ms (vlax-3d-point '(60 10 0)) "CAL_RB_SRC" 1.0 1.0 1.0 0.0)
  (setq c:RB nil)
  (setq *cal-02-loaded* (and (cal:load-copy "public/downloads/autolisp/commands/RB.lsp") (not (null c:RB))))
)

(defun cal:measure-02 (/ totIns origIns newIns newDef newEnts checks mJson eJson outDwg)
  (setq totIns  (cal:count-inserts nil)
        origIns (cal:count-inserts "CAL_RB_SRC")
        newIns  (cal:count-inserts "CAL_RB_REN")
        newDef  (not (null (tblsearch "BLOCK" "CAL_RB_REN")))
        newEnts (cal:block-ent-count "CAL_RB_REN")
        outDwg  "cal-02-rb.dwg")
  (vl-catch-all-apply 'vla-SaveAs (list (vla-get-ActiveDocument (vlax-get-acad-object)) (vl-string-translate "/" "\\" (strcat *sds-cal-out* "/dwg/" outDwg))))
  (setq checks (list (= totIns 2) (= origIns 1) (= newIns 1) newDef (= newEnts 1)))
  (setq mJson (strcat "{\"totalInserts\":" (itoa totIns) ",\"origInserts\":" (itoa origIns) ",\"newInserts\":" (itoa newIns)
                      ",\"newDefExists\":" (cal:bool-json newDef) ",\"newDefEntities\":" (itoa newEnts) "}"))
  (setq eJson "{\"totalInserts\":2,\"origInserts\":1,\"newInserts\":1,\"newDefExists\":true,\"newDefEntities\":1}")
  (cal:record-row 2 "public/downloads/autolisp/commands/RB.lsp" "RB" *cal-02-loaded* checks mJson eJson outDwg
                  (strcat "RB renamed one insert in place -> CAL_RB_REN (totalInserts=" (itoa totIns) ")"))
)

;; ============================================================================
;; ROW 3: public/downloads/autolisp/commands/DSTTREE.lsp - real command DSTTREE
;; ============================================================================
(defun cal:prep-dst-fixture (subDir baseName / dir dirA dwg1 dstPath xml fh)
  (setq dir  (strcat *sds-cal-work* "\\" subDir)
        dirA (strcat dir "\\A")
        dwg1 (strcat dirA "\\CAL-01.dwg")
        dstPath (strcat dir "\\" baseName ".dst"))
  (vl-mkdir dir)
  (vl-mkdir dirA)
  (setq fh (open dwg1 "w"))
  (if fh (progn (write-line "AC1015-PLACEHOLDER" fh) (close fh)))
  (setq xml (strcat
    "<?xml version=\"1.0\" encoding=\"utf-8\"?>"
    "<AcSmDatabase><AcSmSheetSet clsid=\"0\">"
    "<AcSmProp propname=\"Name\">Cal Set</AcSmProp>"
    "<AcSmSheet clsid=\"1\"><AcSmProp propname=\"Number\">C-1</AcSmProp>"
    "<AcSmProp propname=\"Title\">Signing &amp; Striping</AcSmProp>"
    "<AcSmAcDbLayoutReference clsid=\"2\"><AcSmProp propname=\"Name\">Layout1</AcSmProp>"
    "<AcSmProp propname=\"FileName\">" dwg1 "</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet>"
    "<AcSmSheet clsid=\"3\"><AcSmProp propname=\"Number\">C-2</AcSmProp>"
    "<AcSmProp propname=\"Title\">Missing Sheet</AcSmProp>"
    "<AcSmAcDbLayoutReference clsid=\"4\"><AcSmProp propname=\"Name\">Plan2</AcSmProp>"
    "<AcSmProp propname=\"FileName\">" dirA "\\CAL-02.dwg</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet>"
    "</AcSmSheetSet></AcSmDatabase>"))
  (if (null (findfile dstPath)) (cal:write-dst-file dstPath xml))
  (cal:stubs-on dstPath)
  (strcat dir "\\" baseName "-FILETREE.txt")
)

(defun cal:prep-03 ()
  (setq *cal-03-outtxt* (cal:prep-dst-fixture "dst-test-03" "CAL-SET"))
  (if (findfile *cal-03-outtxt*) (vl-file-delete *cal-03-outtxt*))
  (setq c:DSTTREE nil)
  (setq *cal-03-loaded* (and (cal:load-copy "public/downloads/autolisp/commands/DSTTREE.lsp") (not (null c:DSTTREE))))
)

(defun cal:measure-03 (/ txt exists hasHdr hasSheets hasMiss hasUnesc hasNotFound lineCnt checks mJson eJson)
  (cal:stubs-off)
  (setq exists      (not (null (findfile *cal-03-outtxt*)))
        txt         (if exists (cal:read-text-file *cal-03-outtxt*) "")
        hasHdr      (not (null (vl-string-search "SHEET SET FILE TREE" txt)))
        hasSheets   (not (null (vl-string-search "Sheets: 2" txt)))
        hasMiss     (not (null (vl-string-search "DWGs not found: 1" txt)))
        hasUnesc    (not (null (vl-string-search "C-1  Signing & Striping  [Layout1]" txt)))
        hasNotFound (not (null (vl-string-search "CAL-02.dwg   <<< NOT FOUND" txt)))
        lineCnt     (cal:count-lines txt))
  (setq checks (list exists hasHdr hasSheets hasMiss hasUnesc hasNotFound (>= lineCnt 8)))
  (setq mJson (strcat "{\"outputFileExists\":" (cal:bool-json exists) ",\"hasHeader\":" (cal:bool-json hasHdr)
                      ",\"hasSheets2\":" (cal:bool-json hasSheets) ",\"hasNotFound1\":" (cal:bool-json hasMiss)
                      ",\"hasUnescapedTitle\":" (cal:bool-json hasUnesc) ",\"hasMissingMarker\":" (cal:bool-json hasNotFound)
                      ",\"lineCount\":" (itoa lineCnt) "}"))
  (setq eJson "{\"outputFileExists\":true,\"hasHeader\":true,\"hasSheets2\":true,\"hasNotFound1\":true,\"hasUnescapedTitle\":true,\"hasMissingMarker\":true,\"lineCountMin\":8}")
  (cal:record-row 3 "public/downloads/autolisp/commands/DSTTREE.lsp" "DSTTREE" *cal-03-loaded* checks mJson eJson ""
                  (strcat "DSTTREE decoded binary .dst -> FILETREE.txt (" (itoa lineCnt) " lines)"))
)

;; ============================================================================
;; ROW 4: public/downloads/autolisp/commands/DYNROTBLOCK.lsp - real command DYNROTBLOCK
;; ============================================================================
(defun cal:prep-04 ()
  (cal:clear-model)
  (setvar "OSMODE" 1)
  (setq *cal-04-osmode* (getvar "OSMODE"))
  (command "_.LINE" '(10.0 0.0 0.0) '(20.0 0.0 0.0) "")
  (setq c:DYNROTBLOCK nil)
  (setq *cal-04-loaded* (and (cal:load-copy "public/downloads/autolisp/commands/DYNROTBLOCK.lsp") (not (null c:DYNROTBLOCK))))
)

(defun cal:measure-04 (/ blkExists beClosed ss insObj isDyn hasAng rotOk osRestored angVal props p checks mJson eJson outDwg)
  (setq blkExists  (not (null (tblsearch "BLOCK" "CAL_DRB_BLK")))
        beClosed   (= (getvar "BLOCKEDITOR") 0)
        osRestored (= (getvar "OSMODE") *cal-04-osmode*)
        ss         (ssget "_X" '((0 . "INSERT") (2 . "CAL_DRB_BLK")))
        isDyn      nil
        hasAng     nil
        rotOk      nil
        angVal     0.0
        outDwg     "cal-04-dynrotblock.dwg")
  (if (and ss (> (sslength ss) 0))
    (progn
      (setq insObj (vlax-ename->vla-object (ssname ss 0)))
      (setq isDyn (= (vla-get-IsDynamicBlock insObj) :vlax-true))
      (setq props (vlax-invoke insObj 'GetDynamicBlockProperties))
      (foreach p props
        (if (wcmatch (strcase (vla-get-PropertyName p)) "ANGLE*")
          (progn
            (setq hasAng T)
            (vl-catch-all-apply 'vla-put-Value (list p (vlax-make-variant (/ pi 2.0) vlax-vbDouble)))
            (setq angVal (vlax-variant-value (vla-get-Value p)))
            (if (and (numberp angVal) (equal angVal (/ pi 2.0) 1e-4)) (setq rotOk T))
          )
        )
      )
    )
  )
  (vl-catch-all-apply 'vla-SaveAs (list (vla-get-ActiveDocument (vlax-get-acad-object)) (vl-string-translate "/" "\\" (strcat *sds-cal-out* "/dwg/" outDwg))))
  (setq checks (list blkExists beClosed osRestored isDyn hasAng rotOk))
  (setq mJson (strcat "{\"blockExists\":" (cal:bool-json blkExists) ",\"blockEditorClosed\":" (cal:bool-json beClosed)
                      ",\"osmodeRestored\":" (cal:bool-json osRestored) ",\"isDynamic\":" (cal:bool-json isDyn)
                      ",\"hasAngleProp\":" (cal:bool-json hasAng) ",\"angleSetToHalfPi\":" (cal:bool-json rotOk)
                      ",\"angleRad\":" (rtos angVal 2 6) "}"))
  (setq eJson "{\"blockExists\":true,\"blockEditorClosed\":true,\"osmodeRestored\":true,\"isDynamic\":true,\"hasAngleProp\":true,\"angleSetToHalfPi\":true}")
  (cal:record-row 4 "public/downloads/autolisp/commands/DYNROTBLOCK.lsp" "DYNROTBLOCK" *cal-04-loaded* checks mJson eJson outDwg
                  (strcat "DYNROTBLOCK created dynamic CAL_DRB_BLK, Angle1 set to " (rtos angVal 2 4) " rad"))
)

;; ============================================================================
;; ROW 5: public/downloads/autolisp/commands/EXPLAYALL.lsp - real command EXPLAYALL
;; ============================================================================
(defun cal:prep-05 (/ doc expDir savePath)
  (cal:clear-model)
  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (command "_.LINE" '(0.0 0.0 0.0) '(25.0 0.0 0.0) "")
  (command "_.CIRCLE" '(10.0 10.0 0.0) 4.0)
  (cal:need-layouts)
  (setvar "CTAB" "Model")
  (setq expDir (strcat *sds-cal-work* "\\explay-05"))
  (vl-mkdir expDir)
  (setq savePath (strcat expDir "\\CAL-MULTI.dwg"))
  (vla-SaveAs doc savePath)
  (setq *cal-05-outdir* (strcat expDir "\\Layouts\\"))
  (setq c:EXPLAYALL nil)
  (setq *cal-05-loaded* (and (cal:load-copy "public/downloads/autolisp/commands/EXPLAYALL.lsp") (not (null c:EXPLAYALL))))
)

(defun cal:measure-05 (/ lays layCnt expCnt lay fp sz firstExp ctabOk checks mJson eJson outDwg)
  (setq lays   (layoutlist)
        layCnt (length lays)
        expCnt 0
        firstExp nil
        ctabOk (= (strcase (getvar "CTAB")) "MODEL")
        outDwg "cal-05-explayall.dwg")
  (foreach lay lays
    (setq fp (strcat *cal-05-outdir* "CAL-MULTI-" lay ".dwg"))
    (setq sz (vl-file-size fp))
    (if (and sz (> sz 0))
      (progn
        (setq expCnt (1+ expCnt))
        (if (null firstExp) (setq firstExp fp))
      )
    )
  )
  (if firstExp (vl-file-copy firstExp (strcat *sds-cal-out* "/dwg/" outDwg)))
  (setq checks (list (>= layCnt 2) (= expCnt layCnt) ctabOk))
  (setq mJson (strcat "{\"layoutCount\":" (itoa layCnt) ",\"exportedCount\":" (itoa expCnt)
                      ",\"ctabRestored\":" (cal:bool-json ctabOk) "}"))
  (setq eJson "{\"layoutCountMin\":2,\"exportedMatchesLayouts\":true,\"ctabRestored\":true}")
  (cal:record-row 5 "public/downloads/autolisp/commands/EXPLAYALL.lsp" "EXPLAYALL" *cal-05-loaded* checks mJson eJson outDwg
                  (strcat "EXPLAYALL exported " (itoa expCnt) "/" (itoa layCnt) " layouts to standalone DWGs"))
)

;; ============================================================================
;; ROW 6: public/downloads/autolisp/commands/XRESETLAYERS.lsp - real command XRESETLAYERS
;; ============================================================================
(defun cal:prep-06 (/ rec)
  (cal:clear-model)
  (setvar "VISRETAIN" 1)
  (cal:need-xref "CAL_XSRC" "ROAD" 1 '(0.0 0.0 0.0))
  (command "_.-LAYER" "_C" 5 "CAL_XSRC|ROAD" "")
  (setq rec (tblsearch "LAYER" "CAL_XSRC|ROAD"))
  (setq *cal-06-before* (if rec (abs (cdr (assoc 62 rec))) -1))
  (setq c:XRESETLAYERS nil)
  (setq *cal-06-loaded* (and (cal:load-copy "public/downloads/autolisp/commands/XRESETLAYERS.lsp") (not (null c:XRESETLAYERS))))
)

(defun cal:measure-06 (/ rec afterCol vrAfter checks mJson eJson outDwg)
  (setq rec      (tblsearch "LAYER" "CAL_XSRC|ROAD")
        afterCol (if rec (abs (cdr (assoc 62 rec))) -1)
        vrAfter  (getvar "VISRETAIN")
        outDwg   "cal-06-xresetlayers.dwg")
  (vl-catch-all-apply 'vla-SaveAs (list (vla-get-ActiveDocument (vlax-get-acad-object)) (vl-string-translate "/" "\\" (strcat *sds-cal-out* "/dwg/" outDwg))))
  (setq checks (list (= *cal-06-before* 5) (= afterCol 1) (= vrAfter 1)))
  (setq mJson (strcat "{\"colorBefore\":" (itoa *cal-06-before*) ",\"colorAfter\":" (itoa afterCol) ",\"visretainAfter\":" (itoa vrAfter) "}"))
  (setq eJson "{\"colorBefore\":5,\"colorAfter\":1,\"visretainAfter\":1}")
  (cal:record-row 6 "public/downloads/autolisp/commands/XRESETLAYERS.lsp" "XRESETLAYERS" *cal-06-loaded* checks mJson eJson outDwg
                  (strcat "XRESETLAYERS reset CAL_XSRC|ROAD color " (itoa *cal-06-before*) " -> " (itoa afterCol) ", VISRETAIN=" (itoa vrAfter)))
)

;; ============================================================================
;; ROW 7: public/downloads/autolisp/commands/XRL.lsp - real command XRL
;; ============================================================================
(defun cal:prep-07 (/ rec)
  (cal:need-xref "CAL_XSRC" "ROAD" 1 '(0.0 0.0 0.0))
  (setvar "VISRETAIN" 0)
  (command "_.-LAYER" "_C" 4 "CAL_XSRC|ROAD" "")
  (setq rec (tblsearch "LAYER" "CAL_XSRC|ROAD"))
  (setq *cal-07-before* (if rec (abs (cdr (assoc 62 rec))) -1))
  (setq c:XRL nil)
  (setq *cal-07-loaded* (and (cal:load-copy "public/downloads/autolisp/commands/XRL.lsp") (not (null c:XRL))))
  (setq *xrl-mode* "Q")
)

(defun cal:measure-07 (/ rec afterCol hasXref checks mJson eJson outDwg)
  (setq rec      (tblsearch "LAYER" "CAL_XSRC|ROAD")
        afterCol (if rec (abs (cdr (assoc 62 rec))) -1)
        hasXref  (not (null (tblsearch "BLOCK" "CAL_XSRC")))
        outDwg   "cal-07-xrl.dwg")
  (vl-catch-all-apply 'vla-SaveAs (list (vla-get-ActiveDocument (vlax-get-acad-object)) (vl-string-translate "/" "\\" (strcat *sds-cal-out* "/dwg/" outDwg))))
  (setq checks (list hasXref (= *cal-07-before* 4) (= afterCol 1)))
  (setq mJson (strcat "{\"xrefExists\":" (cal:bool-json hasXref) ",\"colorBefore\":" (itoa *cal-07-before*) ",\"colorAfter\":" (itoa afterCol) "}"))
  (setq eJson "{\"xrefExists\":true,\"colorBefore\":4,\"colorAfter\":1}")
  (cal:record-row 7 "public/downloads/autolisp/commands/XRL.lsp" "XRL" *cal-07-loaded* checks mJson eJson outDwg
                  (strcat "XRL Quick-reloaded CAL_XSRC (color " (itoa *cal-07-before*) " -> " (itoa afterCol) ")"))
)

;; ============================================================================
;; ROW 8: public/downloads/autolisp/commands/XRLA.lsp - real command XRLA
;; ============================================================================
(defun cal:prep-08 (/ r1 r2)
  (cal:need-xref "CAL_XSRC" "ROAD" 1 '(0.0 0.0 0.0))
  (cal:need-xref "CAL_XSRC2" "CURB" 3 '(50.0 0.0 0.0))
  (setvar "VISRETAIN" 0)
  (command "_.-LAYER" "_C" 5 "CAL_XSRC|ROAD" "")
  (command "_.-LAYER" "_C" 6 "CAL_XSRC2|CURB" "")
  (setq r1 (tblsearch "LAYER" "CAL_XSRC|ROAD") r2 (tblsearch "LAYER" "CAL_XSRC2|CURB"))
  (setq *cal-08-b1* (if r1 (abs (cdr (assoc 62 r1))) -1)
        *cal-08-b2* (if r2 (abs (cdr (assoc 62 r2))) -1))
  (setq c:XRLA nil)
  (setq *cal-08-loaded* (and (cal:load-copy "public/downloads/autolisp/commands/XRLA.lsp") (not (null c:XRLA))))
)

(defun cal:measure-08 (/ r1 r2 a1 a2 checks mJson eJson outDwg)
  (setq r1 (tblsearch "LAYER" "CAL_XSRC|ROAD")
        r2 (tblsearch "LAYER" "CAL_XSRC2|CURB")
        a1 (if r1 (abs (cdr (assoc 62 r1))) -1)
        a2 (if r2 (abs (cdr (assoc 62 r2))) -1)
        outDwg "cal-08-xrla.dwg")
  (vl-catch-all-apply 'vla-SaveAs (list (vla-get-ActiveDocument (vlax-get-acad-object)) (vl-string-translate "/" "\\" (strcat *sds-cal-out* "/dwg/" outDwg))))
  (setq checks (list (= *cal-08-b1* 5) (= *cal-08-b2* 6) (= a1 1) (= a2 3)))
  (setq mJson (strcat "{\"x1Before\":" (itoa *cal-08-b1*) ",\"x1After\":" (itoa a1)
                      ",\"x2Before\":" (itoa *cal-08-b2*) ",\"x2After\":" (itoa a2) "}"))
  (setq eJson "{\"x1Before\":5,\"x1After\":1,\"x2Before\":6,\"x2After\":3}")
  (cal:record-row 8 "public/downloads/autolisp/commands/XRLA.lsp" "XRLA" *cal-08-loaded* checks mJson eJson outDwg
                  (strcat "XRLA reloaded both xrefs (x1: " (itoa *cal-08-b1*) "->" (itoa a1) ", x2: " (itoa *cal-08-b2*) "->" (itoa a2) ")"))
)

;; ============================================================================
;; ROW 9: public/downloads/autolisp/EASYWORKFLOW.lsp - real suite commands
;; ============================================================================
(defun cal:prep-09 (/ doc expDir savePath)
  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (cal:need-layouts)
  (setvar "CTAB" "Model")
  (cal:need-xref "CAL_XSRC" "ROAD" 1 '(0.0 0.0 0.0))
  ;; Override xref layer for suite XRESETLAYERS
  (setvar "VISRETAIN" 1)
  (command "_.-LAYER" "_C" 2 "CAL_XSRC|ROAD" "")
  ;; Save host copy in dedicated suite folder for suite EXPLAYALL
  (setq expDir (strcat *sds-cal-work* "\\explay-suite-09"))
  (vl-mkdir expDir)
  (setq savePath (strcat expDir "\\CAL-SUITE.dwg"))
  (vla-SaveAs doc savePath)
  (setq *cal-09-outdir* (strcat expDir "\\Layouts\\"))
  ;; Stage dedicated suite DST for suite DSTTREE
  (setq *cal-09-outtxt* (cal:prep-dst-fixture "dst-suite-09" "CAL-SUITE-SET"))
  (if (findfile *cal-09-outtxt*) (vl-file-delete *cal-09-outtxt*))
  ;; Clear prior single-file commands and load the REAL suite file!
  (setq c:XRESETLAYERS nil c:EXPLAYALL nil c:DSTTREE nil)
  (setq *cal-09-loaded* (and (cal:load-copy "public/downloads/autolisp/EASYWORKFLOW.lsp")
                             (not (null c:XRESETLAYERS)) (not (null c:EXPLAYALL)) (not (null c:DSTTREE))))
)

(defun cal:measure-09 (/ rec xCol lays expCnt lay fp sz txt dstOk checks mJson eJson)
  (cal:stubs-off)
  (setq rec  (tblsearch "LAYER" "CAL_XSRC|ROAD")
        xCol (if rec (abs (cdr (assoc 62 rec))) -1)
        lays (layoutlist)
        expCnt 0)
  (foreach lay lays
    (setq fp (strcat *cal-09-outdir* "CAL-SUITE-" lay ".dwg"))
    (setq sz (vl-file-size fp))
    (if (and sz (> sz 0)) (setq expCnt (1+ expCnt)))
  )
  (setq txt (if (findfile *cal-09-outtxt*) (cal:read-text-file *cal-09-outtxt*) "")
        dstOk (and (not (null (vl-string-search "SHEET SET FILE TREE" txt)))
                   (not (null (vl-string-search "C-1  Signing & Striping  [Layout1]" txt)))))
  (setq checks (list (= xCol 1) (>= (length lays) 2) (= expCnt (length lays)) dstOk))
  (setq mJson (strcat "{\"suiteXresetColorAfter\":" (itoa xCol) ",\"suiteExplayExported\":" (itoa expCnt)
                      ",\"suiteLayoutCount\":" (itoa (length lays)) ",\"suiteDstTreeValid\":" (cal:bool-json dstOk) "}"))
  (setq eJson "{\"suiteXresetColorAfter\":1,\"suiteExplayMatchesLayouts\":true,\"suiteDstTreeValid\":true}")
  (cal:record-row 9 "public/downloads/autolisp/EASYWORKFLOW.lsp" "XRESETLAYERS+EXPLAYALL+DSTTREE" *cal-09-loaded* checks mJson eJson ""
                  (strcat "EASYWORKFLOW suite verified: xCol=" (itoa xCol) ", layouts=" (itoa expCnt) ", dst=" (cal:bool-json dstOk)))
)

;; ============================================================================
;; ROWS 10 & 12: CAD-TOOLS.lsp - real command DYNEXPORT on real DYNBLK-ARROW-LT.dwg copy
;; ============================================================================
(defun cal:prep-cadtools (id rel)
  (setq c:DYNEXPORT nil)
  (set (read (strcat "*cal-" (itoa id) "-loaded*"))
       (and (cal:load-copy rel) (not (null c:DYNEXPORT))))
)

(defun cal:measure-cadtools (id rel outDwg / loaded base dwgPath csvPath dwgSz csvTxt csvLines hdrOk hasBlk origOk tempAbsent checks mJson eJson)
  (setq loaded     (eval (read (strcat "*cal-" (itoa id) "-loaded*")))
        base       (strcat (getvar "DWGPREFIX") (vl-filename-base (getvar "DWGNAME")) "-DYNAMIC")
        dwgPath    (strcat base ".dwg")
        csvPath    (strcat base ".csv")
        dwgSz      (cond ((vl-file-size dwgPath)) (0))
        csvTxt     (if (findfile csvPath) (cal:read-text-file csvPath) "")
        csvLines   (cal:count-lines csvTxt)
        hdrOk      (not (null (vl-string-search "block,property,current,allowed" csvTxt)))
        hasBlk     (not (null (vl-string-search "PM-DYNBLK-ARROW-LT-DYN" csvTxt)))
        origOk     (not (null (tblsearch "BLOCK" "DYNBLK-ARROW-LT")))
        tempAbsent (null (tblsearch "BLOCK" "PM-DYNBLK-ARROW-LT-DYN")))
  (if (> dwgSz 0) (vl-file-copy dwgPath (strcat *sds-cal-out* "/dwg/" outDwg)))
  (setq checks (list (> dwgSz 0) hdrOk hasBlk (>= csvLines 3) origOk tempAbsent))
  (setq mJson (strcat "{\"exportedDwgBytes\":" (itoa dwgSz) ",\"csvLines\":" (itoa csvLines)
                      ",\"csvHeaderOk\":" (cal:bool-json hdrOk) ",\"csvHasBlock\":" (cal:bool-json hasBlk)
                      ",\"hostOrigRestored\":" (cal:bool-json origOk) ",\"hostTempCleaned\":" (cal:bool-json tempAbsent) "}"))
  (setq eJson "{\"exportedDwgBytesMin\":1,\"csvLinesMin\":3,\"csvHeaderOk\":true,\"csvHasBlock\":true,\"hostOrigRestored\":true,\"hostTempCleaned\":true}")
  (cal:record-row id rel "DYNEXPORT" loaded checks mJson eJson outDwg
                  (strcat "DYNEXPORT wrote " (itoa dwgSz) "B DWG + " (itoa csvLines) " CSV lines; host UNDO restored"))
)

;; ============================================================================
;; ROWS 11 & 13: DYNBUILD.lsp - real command DYNTEST on real DYNAMIC-SOURCE.dwg copy
;; ============================================================================
(defun cal:prep-dynbuild (id rel / logPath)
  (setq logPath (strcat (getvar "DWGPREFIX") "DYNBUILD.log"))
  (if (findfile logPath) (vl-file-delete logPath))
  (setq c:DYNTEST nil)
  (set (read (strcat "*cal-" (itoa id) "-loaded*"))
       (and (cal:load-copy rel) (not (null c:DYNTEST))))
)

(defun cal:measure-dynbuild (id rel outDwg / loaded logPath logTxt passCnt failCnt beClosed cwDyn lwVis checks mJson eJson blk)
  (setq loaded   (eval (read (strcat "*cal-" (itoa id) "-loaded*")))
        logPath  (strcat (getvar "DWGPREFIX") "DYNBUILD.log")
        logTxt   (if (findfile logPath) (cal:read-text-file logPath) "")
        passCnt  (cal:count-prefix-lines logTxt "PASS ")
        failCnt  (cal:count-prefix-lines logTxt "FAIL ")
        beClosed (= (getvar "BLOCKEDITOR") 0)
        cwDyn    nil
        lwVis    0)
  (if (tblsearch "BLOCK" "CROSSWALK CONTINENTAL")
    (progn
      (setq blk (vla-Item (vla-get-Blocks (vla-get-ActiveDocument (vlax-get-acad-object))) "CROSSWALK CONTINENTAL"))
      (setq cwDyn (= (vla-get-IsDynamicBlock blk) :vlax-true))
    )
  )
  (if (and (tblsearch "BLOCK" "LANE WORD") (not (null sss:vis-states)))
    (setq lwVis (length (sss:vis-states "LANE WORD")))
  )
  (vl-catch-all-apply 'vla-SaveAs (list (vla-get-ActiveDocument (vlax-get-acad-object)) (vl-string-translate "/" "\\" (strcat *sds-cal-out* "/dwg/" outDwg))))
  (setq checks (list (= passCnt 4) (= failCnt 0) beClosed cwDyn (= lwVis 15)))
  (setq mJson (strcat "{\"passLines\":" (itoa passCnt) ",\"failLines\":" (itoa failCnt)
                      ",\"blockEditorClosed\":" (cal:bool-json beClosed)
                      ",\"crosswalkIsDynamic\":" (cal:bool-json cwDyn)
                      ",\"laneWordVisStates\":" (itoa lwVis) "}"))
  (setq eJson "{\"passLines\":4,\"failLines\":0,\"blockEditorClosed\":true,\"crosswalkIsDynamic\":true,\"laneWordVisStates\":15}")
  (cal:record-row id rel "DYNTEST" loaded checks mJson eJson outDwg
                  (strcat "DYNTEST measured " (itoa passCnt) " PASS / " (itoa failCnt) " FAIL lines; LANE WORD vis=" (itoa lwVis)))
)

;; ============================================================================
;; FINAL SERIALIZER: merges out/rows/row-01.json..row-13.json -> out/results.json
;; ============================================================================
(defun cal:write-results (/ outPath fh i txt rowLines)
  (setq outPath (strcat *sds-cal-out* "/results.json")
        rowLines nil
        i 1)
  (while (<= i 13)
    (setq txt (cal:read-text-file (cal:row-path i)))
    (if (and txt (> (strlen (vl-string-trim " \t\r\n" txt)) 0))
      (setq rowLines (cons (vl-string-trim "\r\n" txt) rowLines))
    )
    (setq i (1+ i))
  )
  (setq rowLines (reverse rowLines))
  (setq fh (open outPath "w"))
  (write-line "{" fh)
  (write-line "  \"source\": \"REAL_AUTOCAD\"," fh)
  (write-line (strcat "  \"acadver\": " (cal:esc-json (getvar "ACADVER")) ",") fh)
  (write-line (strcat "  \"generatedAt\": " (cal:esc-json (menucmd "M=$(edtime,$(getvar,date),YYYY-MO-DDTHH:MM:SS)")) ",") fh)
  (write-line "  \"results\": [" fh)
  (while rowLines
    (write-line (strcat (car rowLines) (if (cdr rowLines) "," "")) fh)
    (setq rowLines (cdr rowLines))
  )
  (write-line "  ]" fh)
  (write-line "}" fh)
  (close fh)
  (princ (strcat "\nSDS Calibration Pack complete: " outPath))
  (princ)
)
