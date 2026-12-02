;;; BOXBOUNDCFG.lsp
;;;
;;; Sets the box alignment (UCS or World) and default offset.
;;;
;;; Use it: Set once to your usual clearance and alignment.
;;;
;;; Command: BOXBOUNDCFG
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (not (boundp '*BB:MODE*)) (setq *BB:MODE* "UCS"))

(if (not (boundp '*BB:OFFSET*)) (setq *BB:OFFSET* 0.0))

(defun bb:print-settings ( / )
  (princ "\n--- BOXBOUND SETTINGS ---")
  (princ (strcat "\n  M  Axis mode      : " *BB:MODE* "  (UCS/WCS)"))
  (princ (strcat "\n  D  Default offset : " (rtos *BB:OFFSET* 2 3)))
  (princ "\n  Q  Done")
)

(defun c:BOXBOUNDCFG ( / kw done newval)
  (setq done nil)
  (while (not done)
    (bb:print-settings)
    (initget "M D Q")
    (setq kw (getkword "\nOption [M/D/Q] <Q>: "))
    (cond
      ((= kw "M")
       (initget "UCS WCS")
       (setq newval (getkword (strcat "\nAxis mode [UCS/WCS] <" *BB:MODE* ">: ")))
       (if newval (setq *BB:MODE* newval))
      )
      ((= kw "D")
       (initget 6)
       (setq newval (getreal (strcat "\nDefault offset <" (rtos *BB:OFFSET* 2 3) ">: ")))
       (if newval (setq *BB:OFFSET* newval))
      )
      ((or (null kw) (= kw "Q")) (setq done T))
    )
  )
  (princ)
)

(princ "\nBOXBOUNDCFG loaded. Type BOXBOUNDCFG to run it.")
(princ)
