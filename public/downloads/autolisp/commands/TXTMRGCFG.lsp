;;; TXTMRGCFG.lsp
;;;
;;; Sets whether TXTMRG keeps or deletes the source text after
;;; merging.
;;;
;;; Use it: Set once, depending on whether you want the original notes
;;; kept as a backup.
;;;
;;; Command: TXTMRGCFG
;;; From the EASYTEXT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun TXTMRG:defaults ()
  (if (null *txtmrg:delete*) (setq *txtmrg:delete* T))
  (princ)
)

(defun c:TXTMRGCFG ( / kw)
  (TXTMRG:defaults)
  (princ "\n====================================")
  (princ "\n   TXTMRG SETTINGS")
  (princ "\n====================================")
  (princ (strcat "\n  D  Sources after merge  [" (if *txtmrg:delete* "DELETE" "KEEP") "]"))
  (princ "\n------------------------------------")
  (princ "\n  Q  Done, return to command")
  (princ "\n====================================")
  (initget "D Q")
  (setq kw (getkword "\nOption [D/Q] <Q>: "))
  (cond
    ((= kw "D")
      (setq *txtmrg:delete* (not *txtmrg:delete*))
      (princ (strcat "\n  TXTMRG sources after merge is now: " (if *txtmrg:delete* "DELETE" "KEEP")))
    )
  )
  (princ)
)

(princ "\nTXTMRGCFG loaded. Type TXTMRGCFG to run it.")
(princ)
