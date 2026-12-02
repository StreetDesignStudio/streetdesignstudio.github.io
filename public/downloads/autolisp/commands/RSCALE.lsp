;;; RSCALE.lsp
;;;
;;; Pick a base point and a reference point that defines the current
;;; length, then pick or type the new length.
;;;
;;; Use it: Scale a detail so one known dimension matches. Native
;;; SCALE with Reference does the same; RSCALE keeps the flow to fewer
;;; prompts.
;;;
;;; Command: RSCALE   Aliases: RSC
;;; From the EASYTRANSFORM suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun C:RSCALE ( / ss basept refpt *error*)

  (defun *error* (msg)
    (if (and msg (/= msg "Function cancelled") (/= msg "quit / exit abort"))
      (princ (strcat "\nRSCALE error: " msg))
    )
    (princ)
  )

  (princ "\nRSCALE - scale by reference (2-pt or type new length).")

  (setq ss (ssget))
  (if (not ss)
    (progn (princ "\nNo objects selected.") (princ))
    (progn
      (setq basept (getpoint "\nSpecify base point (scale centerpoint): "))
      (if (not basept)
        (progn (princ "\nCancelled.") (princ))
        (progn
          (setq refpt (getpoint basept "\nSpecify reference point (defines current distance): "))
          (if (not refpt)
            (progn (princ "\nCancelled.") (princ))
            (progn
              (command "_.SCALE" ss "" basept "_R" basept refpt pause)
              (princ)
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun c:RSC () (c:RSCALE))

(princ "\nRSCALE loaded. Type RSCALE to run it.")
(princ)
