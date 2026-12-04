;;; VPLAYTHAWALL.lsp
;;;
;;; Thaws every layer in every viewport of the current layout. No
;;; prompts.
;;;
;;; Use it: Reset a layout whose viewports have collected freezes over
;;; time.
;;;
;;; Command: VPLAYTHAWALL   Aliases: VPLTA
;;; From the EASYLAYER suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun EL:cmd-VPLAYTHAWALL ()

  (princ "\n[VPLAYTHAWALL -- THAW EVERY LAYER IN ALL VIEWPORTS]")

  (if (= (getvar "TILEMODE") 1)
    (progn
      (princ "\nNOT IN A LAYOUT -- VPLAYTHAWALL REQUIRES AN ACTIVE LAYOUT TAB.")
      (exit)
    )
  )

  (command "._-VPLAYER" "_T" "*" "_A" "")

  (princ "\nEVERY LAYER THAWED IN ALL VIEWPORTS (CURRENT LAYOUT).")
  (princ)
)

(defun c:VPLAYTHAWALL () (EL:guard 'EL:cmd-VPLAYTHAWALL))

(defun EL:guard (fn / *error* saved)
  (setq saved (mapcar (function (lambda (v) (cons v (getvar v)))) '("CMDECHO" "EXPERT" "OSMODE")))
  (defun *error* (msg)
    (foreach p saved (setvar (car p) (cdr p)))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )
  (apply fn nil)
  (foreach p saved (setvar (car p) (cdr p)))
  (princ)
)

(defun c:VPLTA () (c:VPLAYTHAWALL))

(princ "\nVPLAYTHAWALL loaded. Type VPLAYTHAWALL to run it.")
(princ)
