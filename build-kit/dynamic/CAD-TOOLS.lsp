;;; CAD-TOOLS.LSP | v1.1 | 2026-12-01
;;; DYNEXPORT — export definitions from a saved drawing without editing the source.
;;; CHANGELOG v1.1: ObjectDBX copy; numbered DWG/CSV/log outputs; staged verification.
;;; COMMANDS: DYNEXPORT. REQUIRES: Windows AutoCAD 2018+ with ObjectDBX.
;;; Included in DYNBUILD v7, ready for AutoCAD acceptance, not a completed library.
;;;
;;; Save the source first. DYNEXPORT opens its saved file in ObjectDBX; it never
;;; activates another document, edits the source, or changes sysvars/undo/view/UCS.
;;; Outputs use <drawing>-DYNAMIC[-NNN].dwg/.csv/.log; earlier files and incomplete
;;; staging files are preserved. Only COMPLETE means final DWG and CSV both exist.
;;; Source units and dependent definitions stay in the copy. Real AutoCAD testing
;;; is required before exported definitions become a published dynamic library.

(vl-load-com)

(defun sssx:clean-name (value / out i ch)
  (setq out "" i 1)
  (while (<= i (strlen value))
    (setq ch (substr value i 1)
          out (strcat out (if (wcmatch ch "[A-Za-z0-9]") (strcase ch) "-")) i (1+ i)))
  (while (vl-string-search "--" out) (setq out (vl-string-subst "-" "--" out)))
  (vl-string-trim "-" out))

(defun sssx:dbx ()
  (vla-GetInterfaceObject (vlax-get-acad-object)
    (strcat "ObjectDBX.AxDbDocument." (substr (getvar "ACADVER") 1 2))))

(defun sssx:dynamic-defs (database / out block)
  ;; Collect before edits; do not mutate a collection while enumerating it.
  (vlax-for block (vla-get-Blocks database)
    (if (and (= (vla-get-IsLayout block) :vlax-false)
             (= (vla-get-IsXRef block) :vlax-false)
             (= (vlax-get block 'IsDynamicBlock) -1)
             (not (wcmatch (vla-get-Name block) "`**")))
      (setq out (cons block out))))
  (reverse out))

(defun sssx:clear-layouts (database / entities block entity)
  (vlax-for block (vla-get-Blocks database)
    (if (= (vla-get-IsLayout block) :vlax-true)
      (vlax-for entity block (setq entities (cons entity entities)))))
  (foreach entity entities (vla-Delete entity)))

(defun sssx:noplot-p (database name / layer)
  (setq layer (vla-Item (vla-get-Layers database) name))
  (= (vla-get-Plottable layer) :vlax-false))

(defun sssx:clean-def (database block / entity layer wanted)
  (vlax-for entity block
    (if (vlax-property-available-p entity 'Layer t)
      (progn
        (setq layer (vla-get-Layer entity)
              wanted (if (sssx:noplot-p database layer) "Defpoints" "0"))
        (vla-put-Layer entity wanted)
        (if (/= (vla-get-Layer entity) wanted) (exit))))
    (if (and (vlax-property-available-p entity 'Color t) (= (vla-get-Color entity) acByLayer))
      (progn (vla-put-Color entity acByBlock)
             (if (/= (vla-get-Color entity) acByBlock) (exit))))
    (if (vlax-property-available-p entity 'Linetype t)
      (progn (vla-put-Linetype entity "ByBlock")
             (if (/= (strcase (vla-get-Linetype entity)) "BYBLOCK") (exit))))
    (if (vlax-property-available-p entity 'Lineweight t)
      (progn (vla-put-Lineweight entity acLnWtByBlock)
             (if (/= (vla-get-Lineweight entity) acLnWtByBlock) (exit))))))

(defun sssx:unwrap (value)
  (cond ((= (type value) 'VARIANT) (sssx:unwrap (vlax-variant-value value)))
        ((= (type value) 'SAFEARRAY)
         ;; AllowedValues is empty for unrestricted/range-constrained properties.
         (if (< (vlax-safearray-get-u-bound value 1) (vlax-safearray-get-l-bound value 1)) nil
           (mapcar 'sssx:unwrap (vlax-safearray->list value))))
        (t value)))

(defun sssx:as-list (value)
  (setq value (sssx:unwrap value))
  (if (listp value) value (if value (list value))))

(defun sssx:number-text (value / text)
  ;; Normalize decimal output when DIMZIN suppresses leading/trailing zeroes.
  (setq text (rtos (float value) 2 8))
  (if (vl-string-search "." text)
    (progn
      (while (and (> (strlen text) 0) (= (substr text (strlen text)) "0"))
        (setq text (substr text 1 (1- (strlen text)))))
      (if (and (> (strlen text) 0) (= (substr text (strlen text)) "."))
        (setq text (substr text 1 (1- (strlen text)))))))
  (if (= (substr text 1 1) ".") (setq text (strcat "0" text)))
  (if (= (substr text 1 2) "-.") (setq text (strcat "-0" (substr text 2))))
  (if (member text '("" "-0")) "0" text))

(defun sssx:value-text (value)
  (setq value (sssx:unwrap value))
  (cond ((= (type value) 'STR) value)
        ((numberp value) (sssx:number-text value))
        (t (vl-princ-to-string value))))

(defun sssx:csv-field (text / out i ch)
  (setq out "" i 1)
  (while (<= i (strlen text))
    (setq ch (substr text i 1) out (strcat out (if (= ch "\"") "\"\"" ch)) i (1+ i)))
  (strcat "\"" out "\""))

(defun sssx:join (items / out item)
  (setq out "")
  (foreach item items (setq out (if (= out "") item (strcat out "; " item))))
  out)

(defun sssx:properties (reference / out property allowed)
  (foreach property (sssx:as-list (vla-GetDynamicBlockProperties reference))
    (if (and (= (vla-get-ReadOnly property) :vlax-false) (/= (vla-get-PropertyName property) "Origin"))
      (progn
        (setq allowed (mapcar 'sssx:value-text (sssx:as-list (vla-get-AllowedValues property))))
        (setq out (cons (list (vla-get-PropertyName property)
          (sssx:value-text (vla-get-Value property)) (sssx:join allowed)) out)))))
  (reverse out))

(defun sssx:version-name (base number / suffix)
  (if (= number 0) base
    (progn
      (setq suffix (itoa number))
      (while (< (strlen suffix) 3) (setq suffix (strcat "0" suffix)))
      (strcat base "-" suffix))))

(defun sssx:next-base (base / number candidate)
  (setq number 0 candidate (sssx:version-name base number))
  (while (or (findfile (strcat candidate ".dwg")) (findfile (strcat candidate ".csv"))
             (findfile (strcat candidate ".log")) (findfile (strcat candidate ".pending.dwg"))
             (findfile (strcat candidate ".pending.csv")))
    (setq number (1+ number) candidate (sssx:version-name base number)))
  candidate)

(defun sssx:block-exists (database name / result)
  (setq result (vl-catch-all-apply 'vla-Item (list (vla-get-Blocks database) name)))
  (not (vl-catch-all-error-p result)))

(defun sssx:verify-export (path expected / database result)
  (setq result (vl-catch-all-apply
    '(lambda (/ definitions names block)
      (setq database (sssx:dbx)) (vla-Open database path)
      (setq definitions (sssx:dynamic-defs database) names nil)
      (foreach block definitions (setq names (cons (vla-get-Name block) names)))
      (and (= (length names) (length expected)) (vl-every '(lambda (name) (member name names)) expected))) nil))
  (if database (vl-catch-all-apply 'vlax-release-object (list database)))
  (and (not (vl-catch-all-error-p result)) result))

(defun c:DYNEXPORT (/ *error* source database definitions prefix base file csv logfile pendingdwg pendingcsv
                      log stream result block name new used expected x width reference low high row property)
  (defun *error* (msg)
    (if stream (vl-catch-all-apply 'close (list stream)))
    (setq stream nil)
    (if database (vl-catch-all-apply 'vlax-release-object (list database)))
    (setq database nil)
    (if log
      (progn (vl-catch-all-apply 'write-line (list (strcat "INCOMPLETE: " msg "; source drawing untouched; partial files preserved.") log))
             (vl-catch-all-apply 'close (list log))))
    (setq log nil)
    (princ (strcat "\nDYNEXPORT stopped: " msg ". The source drawing was not changed; any partial files are preserved."))
    (princ))
  (cond
    ((or (= (getvar "BLOCKEDITOR") 1) (> (getvar "CMDACTIVE") 0))
     (princ "\nFinish the current command and close the Block Editor before DYNEXPORT."))
    ((or (/= (getvar "DWGTITLED") 1) (/= (getvar "DBMOD") 0))
     (princ "\nSave the drawing before DYNEXPORT. The exporter reads the saved file and never saves or edits the source."))
    (t
      (setq source (strcat (getvar "DWGPREFIX") (getvar "DWGNAME")))
      (setq prefix (getstring "\nName prefix <PM->: "))
      (if (= prefix "") (setq prefix "PM-"))
      (setq prefix (strcat (sssx:clean-name prefix) "-"))
      (setq base (sssx:next-base (strcat (getvar "DWGPREFIX") (vl-filename-base source) "-DYNAMIC"))
            file (strcat base ".dwg") csv (strcat base ".csv") logfile (strcat base ".log")
            pendingdwg (strcat base ".pending.dwg") pendingcsv (strcat base ".pending.csv"))
      (setq result (vl-catch-all-apply 'open (list logfile "w")))
      (if (or (null result) (vl-catch-all-error-p result))
        (princ "\nCannot open a fresh export log; no drawing was changed.")
        (progn
          (setq log result)
          (write-line (strcat "DYNEXPORT v1.1 source: " source) log)
          (write-line (strcat "Source INSUNITS: " (itoa (getvar "INSUNITS")) "; output header retained from source.") log)
          (setq database (sssx:dbx)) (vla-Open database source)
          (setq definitions (sssx:dynamic-defs database))
          (if (null definitions) (progn (write-line "No dynamic definitions; no output drawing written." log) (exit)))
          (sssx:clear-layouts database)
          (if (vl-catch-all-error-p (vl-catch-all-apply 'vla-Item (list (vla-get-Layers database) "Defpoints")))
            (vla-put-Plottable (vla-Add (vla-get-Layers database) "Defpoints") :vlax-false))
          (setq x 0.0)
          (foreach block definitions
            (sssx:clean-def database block)
            (setq name (vla-get-Name block) new (strcat prefix (sssx:clean-name name) "-DYN"))
            (if (/= name new)
              (if (sssx:block-exists database new)
                (progn (write-line (strcat "Name collision: " name " -> " new) log) (exit))
                (vla-put-Name block new)))
            (if (or (/= (vla-get-Name block) new) (/= (vlax-get block 'IsDynamicBlock) -1)) (exit))
            (setq reference (vla-InsertBlock (vla-get-ModelSpace database) (vlax-3d-point x 0.0 0.0) new 1.0 1.0 1.0 0.0))
            (if (/= (vlax-get reference 'IsDynamicBlock) -1) (exit))
            (vla-GetBoundingBox reference 'low 'high)
            (setq low (sssx:unwrap low) high (sssx:unwrap high) width (- (car high) (car low)))
            (vla-Move reference (vlax-3d-point (car low) 0.0 0.0) (vlax-3d-point x 0.0 0.0))
            (setq used (cons (list new (sssx:properties reference)) used)
                  expected (cons new expected) x (+ x width 10.0)))
          (if (or (findfile pendingcsv) (findfile pendingdwg) (findfile csv) (findfile file)) (exit))
          (setq result (vl-catch-all-apply 'open (list pendingcsv "w")))
          (if (or (null result) (vl-catch-all-error-p result)) (exit))
          (setq stream result)
          (write-line "block,property,current,allowed" stream)
          (foreach row (reverse used)
            (if (cadr row)
              (foreach property (cadr row)
                (write-line (strcat (sssx:csv-field (car row)) "," (sssx:csv-field (car property)) ","
                  (sssx:csv-field (cadr property)) "," (sssx:csv-field (caddr property))) stream))
              (write-line (strcat (sssx:csv-field (car row)) ",,,") stream)))
          (close stream) (setq stream nil)
          (vla-SaveAs database pendingdwg)
          (vlax-release-object database) (setq database nil)
          (if (not (sssx:verify-export pendingdwg expected))
            (progn (write-line "Dynamic-definition readback failed; staged files retained." log) (exit)))
          ;; Rename refuses existing destinations. Old DWG/CSV files are never deleted.
          (if (or (findfile file) (findfile csv) (not (vl-file-rename pendingdwg file))) (exit))
          (if (not (vl-file-rename pendingcsv csv)) (exit))
          (write-line (strcat "COMPLETE: " (itoa (length used)) " dynamic definitions. DWG: " file " CSV: " csv) log)
          (close log) (setq log nil)
          (princ (strcat "\nDYNEXPORT: " (itoa (length used)) " dynamic definitions written.\n" file "\n" csv "\nLog: " logfile))))))
  (princ))

(princ "\nCAD-TOOLS.lsp v1.1 loaded. Command: DYNEXPORT")
(princ)
