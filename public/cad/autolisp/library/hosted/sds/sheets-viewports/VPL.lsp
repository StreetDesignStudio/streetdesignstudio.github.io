;;; VPL.lsp
;;;
;;; Locks one selected viewport.
;;;
;;; Use it: Lock a viewport after setting its scale so it cannot be
;;; zoomed by accident.
;;;
;;; Command: VPL
;;; From the EASYWORKFLOW suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun EW:vp-lock (ss lock / i e n bad sheets lay)
  (setq n 0 bad 0 sheets nil)
  (if ss
    (repeat (setq i (sslength ss))
      (setq e (ssname ss (setq i (1- i))))
      (if (/= (cdr (assoc 69 (entget e))) 1)
        (if (vl-catch-all-error-p
              (vl-catch-all-apply 'vla-put-DisplayLocked
                (list (vlax-ename->vla-object e) lock)))
          (setq bad (1+ bad))
          (progn
            (setq n (1+ n))
            (setq lay (cdr (assoc 410 (entget e))))
            (if (and lay (not (member (strcase lay) sheets)))
              (setq sheets (cons (strcase lay) sheets))
            )
          )
        )
      )
    )
  )
  (list n (length sheets) bad)
)

(defun EW:vp-one (lock / ss r)
  (princ (strcat "\nSelect a viewport to " (if (= lock :vlax-true) "lock" "unlock") ": "))
  (setq ss (ssget "_+.:E:S:L" '((0 . "VIEWPORT"))))
  (cond
    ((null ss) (princ "\nNo viewport selected."))
    ((> (car (setq r (EW:vp-lock ss lock))) 0)
     (princ (if (= lock :vlax-true) "\nViewport locked." "\nViewport unlocked.")))
    (T (princ "\nThat viewport could not be changed."))
  )
  (princ)
)

(defun c:VPL  () (EW:vp-one :vlax-true))

(princ "\nVPL loaded. Type VPL to run it.")
(princ)
