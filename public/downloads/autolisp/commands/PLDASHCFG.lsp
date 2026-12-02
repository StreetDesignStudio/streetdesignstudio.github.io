;;; PLDASHCFG.lsp
;;;
;;; Sets the dash and gap lengths.
;;;
;;; Use it: Set once for your dash and gap lengths.
;;;
;;; Command: PLDASHCFG
;;; From the EASYCREATE suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (null *PLDASH:DASH*) (setq *PLDASH:DASH* 2.0))

(if (null *PLDASH:GAP*)  (setq *PLDASH:GAP*  3.0))

(defun pldash:print-settings ( / )
  (princ "\n==== PLDASH SETTINGS ====")
  (princ (strcat "\n  D  Dash length : " (rtos *PLDASH:DASH* 2 2) "'"))
  (princ (strcat "\n  G  Gap length  : " (rtos *PLDASH:GAP* 2 2) "'"))
  (princ "\n  Q  Done")
)

(defun pldash:show-settings ( / kw newval)
  (setq kw nil)
  (while (/= kw "Q")
    (pldash:print-settings)
    (initget "D G Q")
    (setq kw (getkword "Option [D/G/Q] <Q>: "))
    (if (null kw) (setq kw "Q"))
    (cond
      ((= kw "D")
       (initget 6)
       (setq newval (getdist (strcat "Dash length <" (rtos *PLDASH:DASH* 2 2) "'>: ")))
       (if newval (setq *PLDASH:DASH* newval))
      )
      ((= kw "G")
       (initget 6)
       (setq newval (getdist (strcat "Gap length <" (rtos *PLDASH:GAP* 2 2) "'>: ")))
       (if newval (setq *PLDASH:GAP* newval))
      )
    )
  )
)

(defun c:PLDASHCFG ( / )
  (pldash:show-settings)
  (princ)
)

(princ "\nPLDASHCFG loaded. Type PLDASHCFG to run it.")
(princ)
