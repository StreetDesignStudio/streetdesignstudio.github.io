;;; CWORLD.lsp
;;;
;;; Returns to the World UCS and plan view without zooming far out.
;;;
;;; Use it: Get back to World quickly without losing your place.
;;;
;;; Command: CWORLD   Aliases: CWCS
;;; From the EASYWORKFLOW suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun EV:capture-view ()
  (cons (trans (getvar "VIEWCTR") 1 0) (getvar "VIEWSIZE"))
)

(defun EV:restore-view (capture)
  (command "_.ZOOM" "_C" (trans (car capture) 0 1) (cdr capture))
  (command "_.REGEN")
)

(defun c:CWORLD (/ ce capture)

  (setq ce (getvar "CMDECHO"))

  (setq oserr *error*)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*")))
      (princ (strcat "\nError: " msg)))
    (setvar "CMDECHO" ce)
    (setq *error* oserr)
    (princ)
  )

  (setq capture (EV:capture-view))

  (setvar "CMDECHO" 0)
  (command "_.UCS" "_World")
  (command "_.PLAN" "_C")
  (EV:restore-view capture)

  (setvar "CMDECHO" ce)
  (setq *error* oserr)
  (princ "\nWorld UCS set, plan view applied, similar view kept (rotated).")
)

(defun c:CWCS () (c:CWORLD))

(princ "\nCWORLD loaded. Type CWORLD to run it.")
(princ)
