;;; ANNOSELA.lsp
;;;
;;; Same as ANNOSEL across the whole drawing, ignoring any pre-
;;; selection.
;;;
;;; Use it: Same as ANNOSEL across the whole drawing, ignoring what
;;; you already selected.
;;;
;;; Command: ANNOSELA
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun c:ANNOSELA ( / ss n i ent total)
  (setq ss (ssget "_X"
             '((-4 . "<OR") (0 . "TEXT") (0 . "MTEXT") (0 . "MULTILEADER")
               (0 . "DIMENSION") (-4 . "OR>"))
           ))
  (setq total (if ss (sslength ss) 0))
  (if (> total 0)
    (progn
      (sssetfirst nil ss)
      (princ (strcat "\nANNOSELA: " (itoa total) " annotation entity(ies) selected (no blocks, ignoring any pre-selection)."))
    )
    (princ "\nANNOSELA: No annotation entities found.")
  )
  (princ)
)

(princ "\nANNOSELA loaded. Type ANNOSELA to run it.")
(princ)
