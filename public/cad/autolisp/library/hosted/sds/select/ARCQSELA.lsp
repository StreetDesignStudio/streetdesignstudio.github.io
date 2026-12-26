;;; ARCQSELA.lsp
;;;
;;; Selects every ARC in the drawing.
;;;
;;; Use it: Same as ARCQSEL for the whole drawing.
;;;
;;; Command: ARCQSELA
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun ES:geoqsel-run-all (filterlist label / ss)
  (setq ss (ssget "_X" filterlist))
  (if (and ss (> (sslength ss) 0))
    (progn
      (sssetfirst nil ss)
      (princ (strcat "\n" label ": " (itoa (sslength ss)) " entity(ies) selected (all, ignoring any pre-selection)."))
    )
    (princ (strcat "\n" label ": No matching entities found in drawing."))
  )
)

(defun c:ARCQSELA ()
  (ES:geoqsel-run-all '((0 . "ARC")) "ARCQSELA")
  (princ)
)

(princ "\nARCQSELA loaded. Type ARCQSELA to run it.")
(princ)
