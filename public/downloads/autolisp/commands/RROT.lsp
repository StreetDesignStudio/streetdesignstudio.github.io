;;; RROT.lsp
;;;
;;; Rotates a selection about a base point. Pick the base point and a
;;; reference point to set the current angle, then pick or type the
;;; new angle.
;;;
;;; Use it: Turn a detail to match an existing edge without measuring
;;; its angle.
;;;
;;; Command: RROT   Aliases: RREF, RRT
;;; From the EASYTRANSFORM suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun C:RROT ( / ss basept refpt *error*)

  (defun *error* (msg)
    (if (and msg (/= msg "Function cancelled") (/= msg "quit / exit abort"))
      (princ (strcat "\nRROT error: " msg))
    )
    (princ)
  )

  (princ "\nRROT - rotate by reference (2-pt or type new angle).")

  (setq ss (ssget))
  (if (not ss)
    (progn (princ "\nNo objects selected.") (princ))
    (progn
      (setq basept (getpoint "\nSpecify base point: "))
      (if (not basept)
        (progn (princ "\nCancelled.") (princ))
        (progn
          (setq refpt (getpoint basept "\nSpecify reference point (defines current angle): "))
          (if (not refpt)
            (progn (princ "\nCancelled.") (princ))
            (progn
              (command "_.ROTATE" ss "" basept "_R" basept refpt pause)
              (princ)
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun c:RREF () (c:RROT))

(defun c:RRT () (c:RROT))

(princ "\nRROT loaded. Type RROT to run it.")
(princ)
