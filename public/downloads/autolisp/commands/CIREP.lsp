;;; CIREP.lsp
;;;
;;; Like CREP, with an INSTALL line added above the copied text.
;;;
;;; Use it: Update a callout to the new item while keeping the old
;;; text under the INSTALL line.
;;;
;;; Command: CIREP
;;; From the EASYTEXT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun RC:defaults ()
  (if (null *rc:removecol*)     (setq *rc:removecol* 3))
  (if (null *rc:installcol*)    (setq *rc:installcol* 3))
  (if (null *rc:mask*)          (setq *rc:mask* T))
  (if (null *rc:outtype*)       (setq *rc:outtype* "Mleader"))
  (if (null *rc:skiprotate*)    (setq *rc:skiprotate* T))
  (if (null *rc:preview*)       (setq *rc:preview* T))
  (if (null *rc:mtextjust*)     (setq *rc:mtextjust* 5))
  (if (null *rc:deletesource*)  (setq *rc:deletesource* T))
  (if (null *rc:height*)        (setq *rc:height* 3.5))
  (if (null *rc:style*)         (setq *rc:style* (getvar "TEXTSTYLE")))
  (if (null *rc:maskoffset*)    (setq *rc:maskoffset* 1.33))
  (princ)
)

(defun RC:stripcodes (s / out i ch len)
  (setq out "" i 1 len (strlen s))
  (while (<= i len)
    (setq ch (substr s i 1))
    (cond
      ((or (= ch "{") (= ch "}"))
        (setq i (1+ i))
      )
      ((and (= ch "\\") (<= (1+ i) len)
            (or (= (substr s (1+ i) 1) "P") (= (substr s (1+ i) 1) "p")))
        (setq out (strcat out "\n"))
        (setq i (+ i 2))
      )
      ((and (= ch "\\") (<= (1+ i) len)
            (or (= (substr s (1+ i) 1) "f") (= (substr s (1+ i) 1) "F")))
        (progn
          (setq i (+ i 2))
          (while (and (<= i len) (/= (substr s i 1) ";"))
            (setq i (1+ i))
          )
          (if (and (<= i len) (= (substr s i 1) ";"))
            (setq i (1+ i))
          )
        )
      )
      ((and (= ch "\\") (<= (1+ i) len))
        (progn
          (setq i (+ i 2))
          (while (and (<= i len)
                      (or (and (>= (ascii (substr s i 1)) 48) (<= (ascii (substr s i 1)) 57))
                          (= (substr s i 1) ".")))
            (setq i (1+ i))
          )
          (if (and (<= i len) (= (substr s i 1) ";"))
            (setq i (1+ i))
          )
        )
      )
      (T
        (setq out (strcat out ch))
        (setq i (1+ i))
      )
    )
  )
  out
)

(defun RC:splitlines (s / lines cur i len ch)
  (setq lines '() cur "" i 1 len (strlen s))
  (while (<= i len)
    (setq ch (substr s i 1))
    (if (= ch "\n")
      (progn (setq lines (append lines (list cur))) (setq cur ""))
      (setq cur (strcat cur ch))
    )
    (setq i (1+ i))
  )
  (setq lines (append lines (list cur)))
  lines
)

(defun RC:readtext (ename / ed etype raw lines)
  (setq ed (entget ename))
  (setq etype (cdr (assoc 0 ed)))
  (setq lines
    (cond
      ((= etype "MTEXT")
        (setq raw (cdr (assoc 1 ed)))
        (RC:splitlines (RC:stripcodes raw))
      )
      ((= etype "TEXT")
        (setq raw (cdr (assoc 1 ed)))
        (list raw)
      )
      ((= etype "MULTILEADER")
        (setq raw (cdr (assoc 304 ed)))
        (if raw
          (RC:splitlines (RC:stripcodes raw))
          nil
        )
      )
      ((= etype "DIMENSION")
        (setq raw (cdr (assoc 1 ed)))
        (if (and raw (/= raw "") (/= raw " "))
          (RC:splitlines (RC:stripcodes raw))
          nil
        )
      )
      (T nil)
    )
  )
  (list etype lines)
)

(defun RC:writetextprefixed (ename etype lines prefixword prefixcolor / ed content result ln plainprefix)
  (setq ed (entget ename))
  (cond
    ((= etype "MTEXT")
      (setq content (strcat "{\\C" (itoa prefixcolor) ";" prefixword "}"))
      (foreach ln lines (setq content (strcat content "\\P" ln)))
      (setq result
        (vl-catch-all-apply 'entmod
          (list
            (if (assoc 1 ed)
              (subst (cons 1 content) (assoc 1 ed) ed)
              (append ed (list (cons 1 content)))
            )
          )
        )
      )
      (not (vl-catch-all-error-p result))
    )
    ((= etype "MULTILEADER")
      (setq content (strcat "{\\C" (itoa prefixcolor) ";" prefixword "}"))
      (foreach ln lines (setq content (strcat content "\\P" ln)))
      (setq result
        (vl-catch-all-apply 'entmod
          (list
            (if (assoc 304 ed)
              (subst (cons 304 content) (assoc 304 ed) ed)
              (append ed (list (cons 304 content)))
            )
          )
        )
      )
      (not (vl-catch-all-error-p result))
    )
    ((= etype "TEXT")
      (setq plainprefix (strcat prefixword "\n"))
      (setq content (strcat plainprefix (car lines)))
      (setq result
        (vl-catch-all-apply 'entmod
          (list
            (if (assoc 1 ed)
              (subst (cons 1 content) (assoc 1 ed) ed)
              (append ed (list (cons 1 content)))
            )
          )
        )
      )
      (not (vl-catch-all-error-p result))
    )
    ((= etype "DIMENSION")
      (setq content prefixword)
      (foreach ln lines (setq content (strcat content "\n" ln)))
      (setq result
        (vl-catch-all-apply 'entmod
          (list
            (if (assoc 1 ed)
              (subst (cons 1 content) (assoc 1 ed) ed)
              (append ed (list (cons 1 content)))
            )
          )
        )
      )
      (not (vl-catch-all-error-p result))
    )
    (T nil)
  )
)

(defun c:CIREP ( / ssA target sourceinfo etypeA etypeB linesB es)
  (RC:defaults)
  (setq ssA (ssget "_I" '((0 . "TEXT,MTEXT,MULTILEADER,DIMENSION"))))
  (if (or (not ssA) (= (sslength ssA) 0))
    (progn
      (princ "\nSelect the TARGET entity (text will be replaced), then Enter: ")
      (setq ssA (ssget '((0 . "TEXT,MTEXT,MULTILEADER,DIMENSION"))))
    )
    (sssetfirst nil nil)
  )
  (if (or (not ssA) (= (sslength ssA) 0))
    (princ "\nNo target selected. Aborted.")
    (progn
      (setq target (ssname ssA 0))
      (setq etypeA (cdr (assoc 0 (entget target))))
      (princ (strcat "\n  Target: " etypeA "."))
      (princ "\nSelect the SOURCE entity (text will be copied FROM, unchanged): ")
      (setq es (nentsel))
      (if (not es)
        (princ "\nNo source selected. Aborted -- target unchanged.")
        (progn
          (setq sourceinfo (RC:readtext (car es)))
          (setq etypeB (nth 0 sourceinfo))
          (setq linesB (nth 1 sourceinfo))
          (cond
            ((not (member etypeB '("TEXT" "MTEXT" "MULTILEADER" "DIMENSION")))
              (princ (strcat "\nSource entity type (" etypeB ") is not supported. Use TEXT, MTEXT, MULTILEADER, or DIMENSION. Target unchanged."))
            )
            ((not linesB)
              (princ (strcat "\nSource " etypeB " has no usable text (empty, or a DIMENSION showing its measured value with no override). Target unchanged."))
            )
            (T
              (if (RC:writetextprefixed target etypeA linesB "INSTALL" *rc:installcol*)
                (progn
                  (princ (strcat "\n>> TEXT COPIED WITH INSTALL PREFIX: " etypeB " -> " etypeA " <<"))
                  (if (member etypeA '("TEXT" "DIMENSION"))
                    (princ "\n  [note] Target type has no inline color support -- INSTALL line written plain (no green), on its own line.")
                  )
                )
                (princ (strcat "\nCould not write text into the " etypeA " target -- entmod failed. Target unchanged."))
              )
            )
          )
        )
      )
    )
  )
  (princ)
)

(princ "\nCIREP loaded. Type CIREP to run it.")
(princ)
