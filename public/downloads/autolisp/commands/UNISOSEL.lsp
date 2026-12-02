;;; UNISOSEL.lsp
;;;
;;; Restores exactly the layers the last ISOSEL changed.
;;;
;;; Use it: Undo the last ISOSEL, even after other edits.
;;;
;;; Command: UNISOSEL
;;; From the EASYLAYER suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun isosel:join-names (namelist / s)
  (setq s (car namelist))
  (foreach ln (cdr namelist)
    (setq s (strcat s "," ln))
  )
  s
)

(defun isosel:do-unfreeze ( / freezestr)
  (cond
    ((not *isosel:frozen*)
      (princ "\nNo FREEZE record found, or last FREEZE froze 0 layers. Nothing to thaw.")
    )
    (T
      (setq freezestr (isosel:join-names *isosel:frozen*))
      (command "_.LAYER" "_T" freezestr "")
      (command "_.LAYER" "")
      (princ (strcat "\nThawed " (itoa (length *isosel:frozen*)) " layer(s)."))
      (setq *isosel:frozen* nil)
    )
  )
  (princ)
)

(defun EL:cmd-UNISOSEL () (isosel:do-unfreeze) (princ))

(defun c:UNISOSEL () (EL:guard 'EL:cmd-UNISOSEL))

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

(princ "\nUNISOSEL loaded. Type UNISOSEL to run it.")
(princ)
