;;; PLOUTLINECFG.lsp
;;;
;;; Sets whether PLOUTLINE keeps or erases the original polylines.
;;;
;;; Use it: Choose whether the wide originals stay or go.
;;;
;;; Command: PLOUTLINECFG
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun c:PLOUTLINECFG ( / kw)
  (if (not *PLO:erase*) (setq *PLO:erase* "Keep"))
  (initget "Keep Erase")
  (if (setq kw (getkword (strcat "\nAfter outlining, originals [Keep/Erase] <" *PLO:erase* ">: ")))
    (setq *PLO:erase* kw))
  (princ (strcat "\nPLOUTLINE originals: " *PLO:erase*))
  (princ)
)

(princ "\nPLOUTLINECFG loaded. Type PLOUTLINECFG to run it.")
(princ)
