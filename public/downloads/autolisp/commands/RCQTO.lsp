;;; RCQTO.lsp
;;;
;;; Tallies REMOVE and INSTALL callouts in a selection and places a
;;; summary table as MText.
;;;
;;; Use it: Count the REMOVE and INSTALL callouts on a sheet as a
;;; quick quantity check. It counts callouts, not the quantities they
;;; describe.
;;;
;;; Command: RCQTO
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

(defun RC:resolveht ()
  *rc:height*
)

(defun RC:resolvestyle ()
  *rc:style*
)

(defun RC:maskoffset ()
  *rc:maskoffset*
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

(defun RC:identify (ename / ed etype xdata app taglist tagval raw stripped firstline)
  (setq ed (entget ename '("RCALLOUT")))
  (setq etype (cdr (assoc 0 ed)))
  (if (not (member etype '("MTEXT" "MULTILEADER")))
    nil
    (progn
      (setq xdata (assoc -3 ed))
      (setq tagval nil)
      (if xdata
        (progn
          (setq app (assoc "RCALLOUT" (cdr xdata)))
          (if app
            (progn
              (setq taglist (cdr app))
              (setq tagval (cdr (assoc 1000 taglist)))
            )
          )
        )
      )
      (if tagval
        tagval
        (progn
          (cond
            ((= etype "MTEXT")
              (setq raw (cdr (assoc 1 ed)))
            )
            ((= etype "MULTILEADER")
              (setq raw (cdr (assoc 304 ed)))
            )
          )
          (if (not raw)
            nil
            (progn
              (setq stripped (RC:stripcodes raw))
              (setq firstline (car (RC:splitlines stripped)))
              (cond
                ((and firstline (>= (strlen firstline) 6)
                      (= (substr firstline 1 6) "REMOVE"))
                  "REMOVE"
                )
                ((and firstline (>= (strlen firstline) 7)
                      (= (substr firstline 1 7) "INSTALL"))
                  "INSTALL"
                )
                (T nil)
              )
            )
          )
        )
      )
    )
  )
)

(defun RC:qtoselection ( / ss)
  (setq ss (ssget "_I" '((0 . "MTEXT,MULTILEADER"))))
  (if (and ss (> (sslength ss) 0))
    (progn
      (sssetfirst nil nil)
      (princ (strcat "\n  Using pre-selection: " (itoa (sslength ss)) " candidate entity(s)."))
    )
    (progn
      (princ "\nSelect callouts to tally (window/crossing/fence), or Enter to sweep the whole drawing: ")
      (setq ss (ssget '((0 . "MTEXT,MULTILEADER"))))
      (if (and ss (> (sslength ss) 0))
        (princ (strcat "\n  Selection: " (itoa (sslength ss)) " candidate entity(s)."))
        (progn
          (princ "\n  Nothing selected -- sweeping whole drawing.")
          (setq ss (ssget "_X" '((0 . "MTEXT,MULTILEADER"))))
        )
      )
    )
  )
  ss
)

(defun RC:qtotable (ins remcount instcount unrescount ht stylename / lines content refW dxf ename eobj inswcs maxlen ln)
  (setq lines
    (list
      "RCQTO SUMMARY"
      (strcat "REMOVE:  " (itoa remcount))
      (strcat "INSTALL: " (itoa instcount))
    )
  )
  (if (> unrescount 0)
    (setq lines (append lines (list (strcat "UNRESOLVED: " (itoa unrescount)))))
  )
  (setq content (car lines))
  (foreach ln (cdr lines)
    (setq content (strcat content "\\P" ln))
  )
  (setq maxlen 0)
  (foreach ln lines
    (if (> (strlen ln) maxlen) (setq maxlen (strlen ln)))
  )
  (setq refW (* ht 0.85 maxlen))
  (setq inswcs (trans ins 1 0))
  (setq dxf
    (list
      (cons 0   "MTEXT")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbMText")
      (cons 10  inswcs)
      (cons 40  ht)
      (cons 41  refW)
      (cons 71  1)
      (cons 50  0.0)
      (cons 7   stylename)
      (cons 1   content)
      (cons 90  3)
      (cons 45  (RC:maskoffset))
    )
  )
  (setq ename (entmakex dxf))
  (if ename
    (progn
      (setq eobj (vlax-ename->vla-object ename))
      (vla-put-BackgroundFill eobj :vlax-true)
    )
  )
  ename
)

(defun c:RCQTO ( / ss n i ename ident remcount instcount unrescount ins curht curstyle)
  (RC:defaults)
  (setq ss (RC:qtoselection))
  (if (or (not ss) (= (sslength ss) 0))
    (princ "\nNothing to tally.")
    (progn
      (setq remcount 0 instcount 0 unrescount 0)
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ename (ssname ss i))
        (setq ident (RC:identify ename))
        (cond
          ((= ident "REMOVE")  (setq remcount (1+ remcount)))
          ((= ident "INSTALL") (setq instcount (1+ instcount)))
          (T (setq unrescount (1+ unrescount)))
        )
        (setq i (1+ i))
      )
      (princ "\n==================================")
      (princ "\n   RCQTO RESULTS")
      (princ "\n==================================")
      (princ (strcat "\n  REMOVE:      " (itoa remcount)))
      (princ (strcat "\n  INSTALL:     " (itoa instcount)))
      (princ (strcat "\n  UNRESOLVED:  " (itoa unrescount)
                     (if (> unrescount 0) "  (MTEXT/MULTILEADER present but not identifiable as REMOVE/INSTALL)" "")))
      (princ "\n==================================")
      (setq curht (RC:resolveht))
      (setq curstyle (RC:resolvestyle))
      (setq ins (getpoint "\nSpecify insertion point for summary table: "))
      (if ins
        (if (RC:qtotable ins remcount instcount unrescount curht curstyle)
          (princ "\nSummary table placed.")
          (princ "\nSummary table creation failed.")
        )
        (princ "\nNo point given -- summary table not placed (command-line results above still valid).")
      )
    )
  )
  (princ)
)

(princ "\nRCQTO loaded. Type RCQTO to run it.")
(princ)
