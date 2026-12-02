;;; DLOFFCFG.lsp
;;;
;;; Sets whether DELOFFSET results stay on the source layer or go to
;;; the current layer.
;;;
;;; Use it: Set once, depending on whether offsets should land on the
;;; current layer.
;;;
;;; Command: DLOFFCFG
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *DLOFF-CLAYER-MODE* nil)

(defun c:DLOFFCFG ( / kw)
  (princ "\n====================================")
  (princ "\n   DELOFFSET (DLOFF/DOFF) SETTINGS")
  (princ "\n====================================")
  (princ (strcat "\n  L  Final entity layer  ["
                 (if *DLOFF-CLAYER-MODE* "CURRENT (CLAYER)" "ORIGINAL (source layer, native default)")
                 "]"))
  (princ "\n------------------------------------")
  (princ "\n  Q  Done, return to command")
  (princ "\n====================================")
  (initget "L Q")
  (setq kw (getkword "\nOption [L/Q] <Q>: "))
  (cond
    ((= kw "L")
     (setq *DLOFF-CLAYER-MODE* (not *DLOFF-CLAYER-MODE*))
     (princ (strcat "\n  Final entity layer is now: "
                    (if *DLOFF-CLAYER-MODE* "CURRENT (CLAYER)" "ORIGINAL (source layer)")))
    )
  )
  (princ)
)

(princ "\nDLOFFCFG loaded. Type DLOFFCFG to run it.")
(princ)
