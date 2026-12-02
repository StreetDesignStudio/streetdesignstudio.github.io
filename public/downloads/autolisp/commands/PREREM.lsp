;;; PREREM.lsp
;;;
;;; Adds a REMOVE line to the start of selected text without moving
;;; it.
;;;
;;; Use it: Mark existing labels as REMOVE without redrawing them.
;;;
;;; Command: PREREM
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

(defun c:PREREM ( / ss n i target etype sourceinfo lines greencol
                  taggedcount skippedcount plaincount)
  (RC:defaults)
  (setq greencol 3)
  (setq ss (ssget "_I" '((0 . "TEXT,MTEXT,MULTILEADER,DIMENSION"))))
  (if (or (not ss) (= (sslength ss) 0))
    (progn
      (princ "\nSelect entities to tag REMOVE in place, then Enter: ")
      (setq ss (ssget '((0 . "TEXT,MTEXT,MULTILEADER,DIMENSION"))))
    )
    (sssetfirst nil nil)
  )
  (if (or (not ss) (= (sslength ss) 0))
    (princ "\nNothing selected. Aborted.")
    (progn
      (setq n (sslength ss) i 0)
      (setq taggedcount 0 skippedcount 0 plaincount 0)
      (while (< i n)
        (setq target (ssname ss i))
        (setq etype (cdr (assoc 0 (entget target))))
        (setq sourceinfo (RC:readtext target))
        (setq lines (nth 1 sourceinfo))
        (cond
          ((not lines)
            (princ (strcat "\n  [skip] Entity " (itoa i) " (" etype "): no usable text."))
            (setq skippedcount (1+ skippedcount))
          )
          (T
            (if (RC:writetextprefixed target etype lines "REMOVE" greencol)
              (progn
                (setq taggedcount (1+ taggedcount))
                (if (member etype '("TEXT" "DIMENSION"))
                  (setq plaincount (1+ plaincount))
                )
              )
              (progn
                (princ (strcat "\n  [skip] Entity " (itoa i) " (" etype "): entmod failed, unchanged."))
                (setq skippedcount (1+ skippedcount))
              )
            )
          )
        )
        (setq i (1+ i))
      )
      (princ "\n==================================")
      (princ "\n   PREREM BATCH RESULTS")
      (princ "\n==================================")
      (princ (strcat "\n  Tagged (text only, no layer change): " (itoa taggedcount)))
      (princ (strcat "\n  Skipped (no text/entmod failed): " (itoa skippedcount)))
      (if (> plaincount 0)
        (princ (strcat "\n  [note] " (itoa plaincount) " of the tagged entities are TEXT/DIMENSION -- REMOVE line written plain (no green), on its own line."))
      )
      (princ "\n==================================")
    )
  )
  (princ)
)

(princ "\nPREREM loaded. Type PREREM to run it.")
(princ)
