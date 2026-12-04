;;; TQSELA.lsp
;;;
;;; Selects every TEXT and MTEXT in every space, with no prompts.
;;;
;;; Use it: Gather all text in model and paper space, for example to
;;; change a text style across every sheet.
;;;
;;; Command: TQSELA
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun c:TQSELA ( / ss)
  (setq ss (ssget "_X" '((-4 . "<OR") (0 . "TEXT") (0 . "MTEXT") (-4 . "OR>"))))
  (if (and ss (> (sslength ss) 0))
    (progn
      (sssetfirst nil ss)
      (princ (strcat "\nTQSELA: " (itoa (sslength ss)) " TEXT/MTEXT entity(ies) selected (all space)."))
    )
    (princ "\nTQSELA: No TEXT/MTEXT entities found.")
  )
  (princ)
)

(princ "\nTQSELA loaded. Type TQSELA to run it.")
(princ)
