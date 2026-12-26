;;; HPQSEL.lsp
;;;
;;; Lists the hatch patterns in the drawing and selects every hatch
;;; using the ones you choose.
;;;
;;; Use it: Change the scale or angle of every hatch of one pattern.
;;;
;;; Command: HPQSEL   Aliases: SELECTBYHATCHPATTERN, PATQSEL
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun ES:layer-visible-p (lname / ltab lrec)

  (setq ltab (tblobjname "LAYER" lname))
  (if ltab
    (progn
      (setq lrec (entget ltab))
      (and
        (= (logand (cdr (assoc 70 lrec)) 1) 0)
        (>= (cdr (assoc 62 lrec)) 0)
      )
    )
    T
  )
)

(defun ES:split-comma (s / result pos)
  (setq result nil)
  (while (setq pos (vl-string-search "," s))
    (setq result (append result (list (substr s 1 pos))))
    (setq s (substr s (+ pos 2)))
  )
  (append result (list s))
)

(defun ES:trim (s / i j)
  (setq i 1)
  (while (and (<= i (strlen s)) (= (substr s i 1) " ")) (setq i (1+ i)))
  (setq j (strlen s))
  (while (and (>= j i) (= (substr s j 1) " ")) (setq j (1- j)))
  (if (> i j) "" (substr s i (1+ (- j i))))
)

(defun ES:safe-atoi (s / n)
  (setq n (atoi s))
  (if (and (= n 0) (/= s "0")) nil n)
)

(defun ES:parse-numlist (s maxval / parts tok result n ok)
  (setq parts (ES:split-comma s))
  (setq result nil ok T)
  (foreach tok parts
    (setq tok (ES:trim tok))
    (setq n (if (> (strlen tok) 0) (ES:safe-atoi tok) nil))
    (if (and n (> n 0) (<= n maxval))
      (setq result (append result (list n)))
      (setq ok nil)
    )
  )
  (if ok result nil)
)

(defun ES:hatch-scan ( / ss i ent pat tbl entry)
  (setq tbl nil)
  (setq ss (ssget "_X" '((0 . "HATCH"))))
  (if ss
    (progn
      (setq i 0)
      (while (< i (sslength ss))
        (setq ent (ssname ss i))
        (if (ES:layer-visible-p (cdr (assoc 8 (entget ent))))
          (progn
            (setq pat (cdr (assoc 2 (entget ent))))
            (if (not pat) (setq pat "(unnamed)"))
            (setq entry (assoc pat tbl))
            (if entry
              (setq tbl (subst (cons pat (1+ (cdr entry))) entry tbl))
              (setq tbl (cons (cons pat 1) tbl))
            )
          )
        )
        (setq i (1+ i))
      )
    )
  )
  (mapcar '(lambda (k) (nth k tbl)) (vl-sort-i tbl '(lambda (a b) (> (cdr a) (cdr b)))))
)

(defun ES:hatch-sweep-select (patlist / ss i ent pat result)
  (setq result (ssadd))
  (setq ss (ssget "_X" '((0 . "HATCH"))))
  (if ss
    (progn
      (setq i 0)
      (while (< i (sslength ss))
        (setq ent (ssname ss i))
        (setq pat (cdr (assoc 2 (entget ent))))
        (if (not pat) (setq pat "(unnamed)"))
        (if (and (member pat patlist) (ES:layer-visible-p (cdr (assoc 8 (entget ent)))))
          (ssadd ent result)
        )
        (setq i (1+ i))
      )
    )
  )
  result
)

(defun c:HPQSEL ( / tbl i entry nums allpats ss total)
  (setq tbl (ES:hatch-scan))
  (if (not tbl)
    (princ "\nHPQSEL: No HATCH entities found in this drawing.")
    (progn
      (princ "\n---------------------------------------------------------")
      (princ "\n HPQSEL - Hatch Patterns in Drawing (by frequency)")
      (princ "\n---------------------------------------------------------")
      (princ "\n  #   COUNT  PATTERN NAME")
      (setq i 1)
      (foreach entry tbl
        (princ (strcat "\n  " (itoa i) "   " (itoa (cdr entry)) "     " (car entry)))
        (setq i (1+ i))
      )
      (princ "\n---------------------------------------------------------")
      (initget 0)
      (setq nums (ES:parse-numlist (getstring T "\nPattern number(s), comma-separated: ") (length tbl)))
      (if nums
        (progn
          (setq allpats nil)
          (foreach i nums
            (setq allpats (cons (car (nth (1- i) tbl)) allpats))
          )
          (setq ss (ES:hatch-sweep-select allpats))
          (setq total (sslength ss))
          (if (> total 0)
            (progn
              (sssetfirst nil ss)
              (princ (strcat "\n" (itoa total) " HATCH(es) across " (itoa (length allpats)) " pattern(s) selected."))
            )
            (princ "\nNo matching HATCH entities found.")
          )
        )
        (princ "\nInvalid entry.")
      )
    )
  )
  (princ)
)

(defun c:SELECTBYHATCHPATTERN () (c:HPQSEL))

(defun c:PATQSEL () (c:HPQSEL))

(princ "\nHPQSEL loaded. Type HPQSEL to run it.")
(princ)
