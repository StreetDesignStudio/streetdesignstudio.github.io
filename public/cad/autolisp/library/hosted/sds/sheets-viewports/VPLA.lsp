;;; VPLA.lsp
;;;
;;; Locks every viewport in the drawing and reports the count.
;;;
;;; Use it: Lock every viewport before a set goes out.
;;;
;;; Command: VPLA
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

(defun EW:vp-all (lock / r)
  (setq r (EW:vp-lock (ssget "_X" '((0 . "VIEWPORT"))) lock))
  (princ (strcat "\n" (if (= lock :vlax-true) "Locked " "Unlocked ")
                 (itoa (car r)) " viewport(s) on " (itoa (cadr r)) " layout(s)."
                 (if (> (caddr r) 0) (strcat " " (itoa (caddr r)) " could not be changed.") "")))
  (princ)
)

(defun c:VPLA () (EW:vp-all :vlax-true))

(princ "\nVPLA loaded. Type VPLA to run it.")
(princ)
