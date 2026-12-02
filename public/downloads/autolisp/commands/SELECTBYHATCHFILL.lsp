;;; SELECTBYHATCHFILL.lsp
;;;
;;; Lists the hatch patterns in the drawing. Choose some by number, or
;;; press Enter to select solid fills.
;;;
;;; Use it: Combines HPQSEL and HSOLQSEL in one prompt. If you already
;;; use those two, you can skip it.
;;;
;;; Command: SELECTBYHATCHFILL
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
  (vl-sort tbl '(lambda (a b) (> (cdr a) (cdr b))))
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

(defun c:SELECTBYHATCHFILL ( / tbl row entry inp nums n pats ss total)
  (setq tbl (ES:hatch-scan))
  (if (not tbl)
    (princ "\nSELECTBYHATCHFILL: No HATCH entities found on visible layers.")
    (progn
      (princ "\n---------------------------------------------------------")
      (princ "\n SELECTBYHATCHFILL - Hatch Patterns in Drawing (by frequency)")
      (princ "\n---------------------------------------------------------")
      (princ "\n  #   COUNT  PATTERN NAME")
      (setq row 1)
      (foreach entry tbl
        (princ (strcat "\n  " (itoa row) "   " (itoa (cdr entry)) "     " (car entry)))
        (setq row (1+ row))
      )
      (princ "\n---------------------------------------------------------")
      (setq inp (ES:trim (getstring T "\nPattern number(s), comma-separated <SOLID>: ")))
      (setq pats nil)
      (cond
        ((= inp "") (setq pats (list "SOLID" "_SOLID")))
        ((setq nums (ES:parse-numlist inp (length tbl)))
          (foreach n nums
            (if (not (member (car (nth (1- n) tbl)) pats))
              (setq pats (cons (car (nth (1- n) tbl)) pats))
            )
          )
        )
      )
      (if pats
        (progn
          (setq ss (ES:hatch-sweep-select pats))
          (setq total (sslength ss))
          (cond
            ((= total 0)
              (if (= inp "")
                (princ "\nSELECTBYHATCHFILL: No solid-fill (SOLID/_SOLID) HATCH entities found.")
                (princ "\nSELECTBYHATCHFILL: No matching HATCH entities found.")
              )
            )
            ((= inp "")
              (sssetfirst nil ss)
              (princ (strcat "\nSELECTBYHATCHFILL: " (itoa total) " solid-fill HATCH(es) selected."))
            )
            (T
              (sssetfirst nil ss)
              (princ (strcat "\nSELECTBYHATCHFILL: " (itoa total) " HATCH(es) across "
                             (itoa (length pats)) " pattern(s) selected."))
            )
          )
        )
        (princ "\nSELECTBYHATCHFILL: Invalid entry.")
      )
    )
  )
  (princ)
)

(princ "\nSELECTBYHATCHFILL loaded. Type SELECTBYHATCHFILL to run it.")
(princ)
