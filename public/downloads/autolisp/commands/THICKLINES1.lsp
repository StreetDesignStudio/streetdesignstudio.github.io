;;; THICKLINES1.lsp
;;;
;;; Selects polylines whose global width is exactly 1.
;;;
;;; Use it: Narrow use: worthwhile only if your drawings use a width
;;; of exactly 1 for a standard element. Otherwise use WQSEL with
;;; Exact.
;;;
;;; Command: THICKLINES1   Aliases: TL1
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun TL:visible-p (lname / ltab lrec)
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

(defun TL:entity-visible-p (edata / lname inv)
  (setq lname (cdr (assoc 8 edata)))
  (setq inv (cdr (assoc 60 edata)))
  (and (/= inv 1) (TL:visible-p lname))
)

(defun TL:exact-width-select (targetw / ss i ent edata w found cnt)
  (setq ss (ssadd))

  (setq found (ssget "_X" '((0 . "LWPOLYLINE"))))
  (if found
    (progn
      (setq i 0)
      (repeat (sslength found)
        (setq ent (ssname found i))
        (setq edata (entget ent))
        (setq w (cdr (assoc 43 edata)))
        (if (and w (equal w targetw 1e-6) (TL:entity-visible-p edata)) (ssadd ent ss))
        (setq i (1+ i))
      )
    )
  )

  (setq found (ssget "_X" '((0 . "POLYLINE"))))
  (if found
    (progn
      (setq i 0)
      (repeat (sslength found)
        (setq ent (ssname found i))
        (setq edata (entget ent))
        (setq w (max (cond ((cdr (assoc 40 edata))) (T 0.0))
                     (cond ((cdr (assoc 41 edata))) (T 0.0))
                )
        )
        (if (and (equal w targetw 1e-6) (TL:entity-visible-p edata)) (ssadd ent ss))
        (setq i (1+ i))
      )
    )
  )

  (setq cnt (sslength ss))
  (if (= cnt 0)
    (princ (strcat "\nNO VISIBLE POLYLINES WITH GLOBAL WIDTH = " (rtos targetw 2 4) " FOUND."))
    (progn
      (sssetfirst nil ss)
      (princ (strcat "\n" (itoa cnt) " ENTITY(S) SELECTED."))
    )
  )
  (princ)
)

(defun C:THICKLINES1 ()
  (TL:exact-width-select 1.0)
)

(defun c:TL1 () (c:THICKLINES1))

(princ "\nTHICKLINES1 loaded. Type THICKLINES1 to run it.")
(princ)
