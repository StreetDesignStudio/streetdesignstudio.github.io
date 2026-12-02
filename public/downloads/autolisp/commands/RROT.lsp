;;; RROT.lsp
;;;
;;; Pick a base point and a reference point that defines the current
;;; angle, then pick or type the new angle.
;;;
;;; Use it: Align a block or detail to an existing edge. Native ROTATE
;;; with Reference does the same in more prompts.
;;;
;;; Command: RROT   Aliases: RRT, RREF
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

(defun c:RRT () (c:RROT))

(defun c:RREF () (c:RROT))

(princ "\nRROT loaded. Type RROT to run it.")
(princ)
