;;; GEOQSELA.lsp
;;;
;;; Same as GEOQSEL, ignoring any pre-selection.
;;;
;;; Use it: Same as GEOQSEL for the whole drawing.
;;;
;;; Command: GEOQSELA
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

(defun c:GEOQSELA ()
  (ES:geoqsel-run-all
    '((-4 . "<OR") (0 . "LINE") (0 . "ARC") (0 . "LWPOLYLINE") (0 . "POLYLINE") (-4 . "OR>"))
    "GEOQSELA"
  )
  (princ)
)

(princ "\nGEOQSELA loaded. Type GEOQSELA to run it.")
(princ)
