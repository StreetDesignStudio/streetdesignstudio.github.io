;;; HQSELA.lsp
;;;
;;; Selects every hatch, ignoring any pre-selection.
;;;
;;; Use it: Same as HQSEL for the whole drawing.
;;;
;;; Command: HQSELA
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun c:HQSELA ( / ss)
  (setq ss (ssget "_X" '((0 . "HATCH"))))
  (if (and ss (> (sslength ss) 0))
    (progn
      (sssetfirst nil ss)
      (princ (strcat "\nHQSELA: " (itoa (sslength ss)) " HATCH(es) selected (all, ignoring any pre-selection)."))
    )
    (princ "\nHQSELA: No HATCH entities found in drawing.")
  )
  (princ)
)

(princ "\nHQSELA loaded. Type HQSELA to run it.")
(princ)
