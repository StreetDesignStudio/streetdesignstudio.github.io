;;; TXTLIST.lsp
;;;
;;; Lists the layer and text of each selected TEXT, MTEXT and
;;; multileader at the command line. Changes nothing.
;;;
;;; Use it: Copy the text of a selection to paste into a spreadsheet
;;; or a spelling check.
;;;
;;; Command: TXTLIST
;;; From the EASYTEXT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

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

(defun c:TXTLIST ( / ss n i ename layer info etype lines cnt skipped first ln)
  (setq ss (ssget "_I" '((0 . "TEXT,MTEXT,MULTILEADER"))))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect TEXT, MTEXT, and/or MULTILEADER entities to list, then Enter: ")
      (setq ss (ssget '((0 . "TEXT,MTEXT,MULTILEADER"))))
    )
  )
  (if (or (not ss) (= (sslength ss) 0))
    (princ "\nTXTLIST: nothing selected.")
    (progn
      (setq n (sslength ss) i 0 cnt 0 skipped 0)
      (princ "\n==================================")
      (princ "\n   TXTLIST RESULTS")
      (princ "\n==================================")
      (while (< i n)
        (setq ename (ssname ss i))
        (setq layer (cdr (assoc 8 (entget ename))))
        (setq info (RC:readtext ename))
        (setq etype (nth 0 info))
        (setq lines (nth 1 info))
        (if (not lines)
          (progn
            (setq skipped (1+ skipped))
            (princ (strcat "\n  [skip] " etype " on layer " layer ": no usable text."))
          )
          (progn
            (setq cnt (1+ cnt))
            (princ (strcat "\n  " (itoa cnt) ". [" layer "] " etype ": "))
            (setq first T)
            (foreach ln lines
              (if first
                (progn (princ ln) (setq first nil))
                (princ (strcat "  /  " ln))
              )
            )
          )
        )
        (setq i (1+ i))
      )
      (princ "\n==================================")
      (princ (strcat "\n  Listed: " (itoa cnt)
                     (if (> skipped 0) (strcat "   Skipped: " (itoa skipped)) "")))
      (princ "\n==================================")
    )
  )
  (princ)
)

(princ "\nTXTLIST loaded. Type TXTLIST to run it.")
(princ)
