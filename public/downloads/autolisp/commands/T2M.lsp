;;; T2M.lsp
;;;
;;; Converts TEXT to MTEXT in place, keeping position and
;;; justification, and adds a background mask. Objects that are
;;; already MTEXT are skipped.
;;;
;;; Use it: Convert old single-line text to MText with a mask so it
;;; stays legible over hatching. Express Tools TXT2MTXT also converts,
;;; but does not add a mask.
;;;
;;; Command: T2M
;;; From the EASYTEXT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun t2m:att (h v)
  (cond
    ((and (= h 4) (= v 0)) 5)
    ((= v 3) (+ 1 h))
    ((= v 2) (+ 4 h))
    ((= v 1) (+ 7 h))
    ((= v 0) (+ 4 h))
    (t 1)))

(defun t2m:width (str ht stylename / p1p2 w)
  (setq p1p2
    (textbox
      (list
        (cons 0 "TEXT")
        (cons 1 str)
        (cons 40 ht)
        (cons 7 stylename)
      )
    )
  )
  (setq w (- (car (cadr p1p2)) (car (car p1p2))))
  (+ w (* ht 0.3))
)

(defun t2m:anchor (basept rawwidth ht ang h v / dx dy capht cosang sinang)
  (setq capht (* ht 0.7))
  (setq dx
    (cond
      ((= h 0) 0.0)
      ((= h 2) rawwidth)
      (t (/ rawwidth 2.0))
    )
  )
  (setq dy
    (cond
      ((= v 3) capht)
      ((= v 2) (/ capht 2.0))
      (t 0.0)
    )
  )
  (setq cosang (cos ang) sinang (sin ang))
  (list
    (+ (car basept)  (- (* dx cosang) (* dy sinang)))
    (+ (cadr basept) (+ (* dx sinang) (* dy cosang)))
    (caddr basept)
  )
)

(defun c:T2M (/ *error* oce ss i src sd h v att ang basept rawwidth tightw
              anchorpt srcstr srcht srcstyle srccolor srclayer dxf newm eobj n)

  (defun *error* (msg)
    (if oce (setvar "CMDECHO" oce))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*ABORT*")))
      (princ (strcat "\nT2M error: " msg)))
    (princ))

  (vl-load-com)
  (setq oce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq n 0)

  (if (setq ss (ssget '((0 . "TEXT,MTEXT"))))
    (progn
      (setq i 0)
      (repeat (sslength ss)
        (setq src (ssname ss i) sd (entget src))

        (if (= "TEXT" (cdr (assoc 0 sd)))
          (progn
            (setq h        (cond ((cdr (assoc 72 sd))) (0))
                  v        (cond ((cdr (assoc 73 sd))) (0))
                  att      (t2m:att h v)
                  basept   (cdr (assoc 10 sd))
                  ang      (cond ((cdr (assoc 50 sd))) (0.0))
                  srcstr   (cdr (assoc 1 sd))
                  srcht    (cdr (assoc 40 sd))
                  srcstyle (cond ((cdr (assoc 7 sd))) ("Standard"))
                  srccolor (cdr (assoc 62 sd))
                  srclayer (cdr (assoc 8 sd)))

            (if (and basept srcstr srcht)
              (progn
                (setq rawwidth
                  (- (t2m:width srcstr srcht srcstyle) (* srcht 0.3))
                )
                (setq tightw (+ rawwidth (* srcht 0.3)))
                (setq anchorpt (t2m:anchor basept rawwidth srcht ang h v))

                (setq dxf
                  (list
                    (cons 0   "MTEXT")
                    (cons 100 "AcDbEntity")
                    (cons 100 "AcDbMText")
                    (cons 10  anchorpt)
                    (cons 40  srcht)
                    (cons 41  tightw)
                    (cons 71  att)
                    (cons 50  ang)
                    (cons 7   srcstyle)
                    (cons 1   srcstr)
                    (cons 90  3)
                    (cons 45  1.0)
                  )
                )
                (if srclayer (setq dxf (append dxf (list (cons 8 srclayer)))))
                (if srccolor (setq dxf (append dxf (list (cons 62 srccolor)))))

                (setq newm (entmakex dxf))
                (if newm
                  (progn
                    (setq eobj (vlax-ename->vla-object newm))
                    (vl-catch-all-apply 'vla-put-BackgroundFill (list eobj :vlax-true))
                    (entdel src)
                    (setq n (1+ n))
                  )
                  (princ (strcat "\nT2M: entmakex failed on one entity -- source left unchanged."))
                )
              )
              (princ "\nT2M: source TEXT missing position/string/height -- skipped.")
            )
          )
          (princ "\nT2M: source is already MTEXT -- skipped (this version only converts TEXT).")
        )
        (setq i (1+ i))
      )
      (princ (strcat "\n" (itoa n) " object(s) converted to MTEXT, justified, positioned, masked."))
    )
    (princ "\nNothing selected.")
  )

  (setvar "CMDECHO" oce)
  (princ))

(princ "\nT2M loaded. Type T2M to run it.")
(princ)
