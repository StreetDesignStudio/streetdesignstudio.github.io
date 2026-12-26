;;; CPLAN.lsp
;;;
;;; Sets a UCS from an origin and X direction picked on screen,
;;; switches to plan view and keeps your zoom.
;;;
;;; Use it: Square the view to a skewed street to draft along it.
;;;
;;; Command: CPLAN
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

(defun c:CPLAN (/ ce os oserr p1 p2 ang capture)

  (setq ce (getvar "CMDECHO")
        os (getvar "OSMODE"))

  (setq oserr *error*)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*")))
      (princ (strcat "\nError: " msg)))
    (setvar "CMDECHO" ce)
    (setvar "OSMODE" os)
    (setq *error* oserr)
    (princ)
  )

  (setq capture (EV:capture-view))

  (setvar "OSMODE" 8737)
  (setvar "CMDECHO" 1)

  (if (and (setq p1 (getpoint "\nNew UCS origin: "))
           (setq p2 (getpoint p1 "\nPoint on positive X axis: ")))
    (progn
      (setvar "OSMODE" os)
      (setvar "CMDECHO" 0)

      (setq p1  (trans p1 1 0)
            p2  (trans p2 1 0)
            ang (* (/ (angle (list (car p1) (cadr p1) 0.0)
                             (list (car p2) (cadr p2) 0.0))
                      pi) 180.0))
      (command "_.UCS" "_World")
      (command "_.UCS" "_Origin" (list (car p1) (cadr p1) 0.0))
      (command "_.UCS" "_Z" ang)
      (command "_.PLAN" "_C")
      (EV:restore-view capture)
      (princ "\nTop-locked UCS set, plan view applied, prior zoom restored."))
    (princ "\nCancelled - origin and X-axis point required."))

  (setvar "CMDECHO" ce)
  (setvar "OSMODE" os)
  (setq *error* oserr)
  (princ)
)

(princ "\nCPLAN loaded. Type CPLAN to run it.")
(princ)
