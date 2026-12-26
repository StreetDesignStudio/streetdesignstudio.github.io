;;; MRROT.lsp
;;;
;;; Moves a selection from one point to another, then rotates it by
;;; reference about the new location.
;;;
;;; Use it: Drop a detail onto an angled baseline: move and align in
;;; one command instead of two.
;;;
;;; Command: MRROT   Aliases: MRR
;;; From the EASYTRANSFORM suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun C:MRROT ( / ss movefrom moveto refpt *error*)

  (defun *error* (msg)
    (if (and msg (/= msg "Function cancelled") (/= msg "quit / exit abort"))
      (princ (strcat "\nMRROT error: " msg))
    )
    (princ)
  )

  (princ "\nMRROT - move then rotate by reference (2-pt or type new angle).")

  (setq ss (ssget))
  (if (not ss)
    (progn (princ "\nNo objects selected.") (princ))
    (progn
      (setq movefrom (getpoint "\nSpecify move base point: "))
      (if (not movefrom)
        (progn (princ "\nCancelled.") (princ))
        (progn
          (setq moveto (getpoint movefrom "\nSpecify move destination point: "))
          (if (not moveto)
            (progn (princ "\nCancelled.") (princ))
            (progn
              (command "_.MOVE" ss "" movefrom moveto)
              (setq refpt (getpoint moveto "\nSpecify reference point (defines current angle): "))
              (if (not refpt)
                (progn (princ "\nCancelled - move applied, rotate skipped.") (princ))
                (progn
                  (command "_.ROTATE" ss "" moveto "_R" moveto refpt pause)
                  (princ)
                )
              )
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun c:MRR () (c:MRROT))

(princ "\nMRROT loaded. Type MRROT to run it.")
(princ)
