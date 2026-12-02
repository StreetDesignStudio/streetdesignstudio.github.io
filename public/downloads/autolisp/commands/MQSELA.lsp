;;; MQSELA.lsp
;;;
;;; Selects every multileader, ignoring any pre-selection.
;;;
;;; Use it: Same as MQSEL with no prompts; handy when you repeat the
;;; step often.
;;;
;;; Command: MQSELA
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun c:MQSELA ( / ss)
  (setq ss (ssget "_X" '((0 . "MULTILEADER"))))
  (if (and ss (> (sslength ss) 0))
    (progn
      (sssetfirst nil ss)
      (princ (strcat "\nMQSELA: " (itoa (sslength ss)) " MULTILEADER(s) selected (all, ignoring any pre-selection)."))
    )
    (princ "\nMQSELA: No MULTILEADER entities found in drawing.")
  )
  (princ)
)

(princ "\nMQSELA loaded. Type MQSELA to run it.")
(princ)
