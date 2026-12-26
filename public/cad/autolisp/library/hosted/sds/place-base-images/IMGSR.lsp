;;; IMGSR.lsp
;;;
;;; Runs IMGSC, then asks for a south and a north point and rotates so
;;; that direction points up.
;;;
;;; Use it: Bring a scanned plan to scale and turn it north up in one
;;; pass.
;;;
;;; Command: IMGSR
;;; From the EASYTRANSFORM suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun IMGSCALE:center (edata / ins uvec vvec sz sizex sizey cx cy)
  (setq ins  (cdr (assoc 10 edata))
        uvec (cdr (assoc 11 edata))
        vvec (cdr (assoc 12 edata))
        sz   (cdr (assoc 13 edata))
  )
  (if (and ins uvec vvec sz)
    (progn
      (setq sizex (car sz)
            sizey (cadr sz)
            cx    (/ sizex 2.0)
            cy    (/ sizey 2.0)
      )
      (list
        (+ (car ins)   (* cx (car uvec))   (* cy (car vvec)))
        (+ (cadr ins)  (* cx (cadr uvec))  (* cy (cadr vvec)))
        (+ (caddr ins) (* cx (caddr uvec)) (* cy (caddr vvec)))
      )
    )
    nil
  )
)

(defun IMGSCALE:doscale (old_osmode / ss ent edata bp p1 p2 refdist reallen scalefactor)

  (setq ss (ssget "_+.:E:S" '((0 . "IMAGE,INSERT,WIPEOUT"))))

  (if (not ss)
    (progn
      (princ "\nNo image entity found in selection -- select any entity type? [Y/N]: ")
      (if (= (strcase (getstring)) "Y")
        (setq ss (ssget "_+.:E:S"))
      )
    )
  )

  (if (not ss)
    (princ "\nScale step cancelled -- no entity selected.")
    (progn
      (setq ent   (ssname ss 0))
      (setq edata (entget ent))

      (setq bp (IMGSCALE:center edata))
      (if (not bp)
        (setq bp (cdr (assoc 10 edata)))
      )

      (if (not bp)
        (progn
          (princ "\nIMGSCALE ERROR: Could not determine base point for selected entity.")
          (setq ent nil)
        )
      )
    )
  )

  (if (and ent bp)
    (progn
      (setvar "OSMODE" 1)
      (setq p1 (getpoint "\nPick first reference point (Endpoint snap only): "))
      (if (not p1)
        (progn (princ "\nScale step cancelled.") (setq ent nil))
      )
    )
  )

  (if (and ent bp p1)
    (progn
      (setq p2 (getpoint p1 "\nPick second reference point (Endpoint snap only): "))
      (if (not p2)
        (progn (princ "\nScale step cancelled.") (setq ent nil))
      )
    )
  )

  (if (and ent bp p1 p2)
    (progn
      (setq refdist (distance p1 p2))

      (if (< refdist 1e-8)
        (progn
          (princ "\nIMGSCALE ERROR: Reference points are identical (zero length). Aborting.")
          (setq refdist nil)
        )
      )
    )
  )

  (if (and ent bp p1 p2 refdist (>= refdist 1e-8))
    (progn
      (setq reallen nil)
      (while (not reallen)
        (setq reallen (getreal
          (strcat "\nReference distance = " (rtos refdist 2 4)
                  ". Enter true real-world length: ")))
        (cond
          ((null reallen)
           (princ "\nInvalid or non-numeric entry.")
          )
          ((<= reallen 0.0)
           (princ "\nLength must be positive. Try again.")
           (setq reallen nil)
          )
        )
      )

      (setq scalefactor (/ reallen refdist))

      (command "_.SCALE" ent "" bp scalefactor)

      (princ (strcat "\nScale complete. Scale factor applied: "
                     (rtos scalefactor 2 6)))
    )
  )

  ent
)

(defun IMGSCALE:dorotate (ent / p1 p2 curang rotang)

  (setvar "OSMODE" 1)

  (setq p1 (getpoint "\nPick South point (rotation base point): "))
  (if (not p1)
    (princ "\nRotate step cancelled.")
    (progn
      (setq p2 (getpoint p1 "\nPick North point: "))
      (if (not p2)
        (princ "\nRotate step cancelled.")
        (progn
          (if (< (distance p1 p2) 1e-8)
            (princ "\nIMGSCALE ERROR: Rotation points are identical (zero length). Aborting rotate.")
            (progn
              (setq curang (angle p1 p2))
              (setq rotang (- (/ pi 2.0) curang))

              (command "_.ROTATE" ent "" p1 (angtos rotang 0 8))

              (princ (strcat "\nRotate complete. Rotation applied: "
                             (angtos rotang 0 4)))
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun C:IMGSR ( / *error* old_osmode old_cmdecho old_dynprompt ent)

  (defun *error* (msg)
    (if old_osmode (setvar "OSMODE" old_osmode))
    (if old_cmdecho (setvar "CMDECHO" old_cmdecho))
    (if old_dynprompt (setvar "DYNPROMPT" old_dynprompt))
    (if (and msg (not (member msg '("Function cancelled" "quit / exit abort"))))
      (princ (strcat "\nIMGSR ERROR: " msg))
    )
    (princ)
  )

  (setq old_osmode    (getvar "OSMODE"))
  (setq old_cmdecho   (getvar "CMDECHO"))
  (setq old_dynprompt (getvar "DYNPROMPT"))
  (setvar "CMDECHO" 0)
  (setvar "DYNPROMPT" 1)

  (setq ent (IMGSCALE:doscale old_osmode))

  (if ent
    (IMGSCALE:dorotate ent)
  )

  (if old_osmode (setvar "OSMODE" old_osmode))
  (if old_cmdecho (setvar "CMDECHO" old_cmdecho))
  (if old_dynprompt (setvar "DYNPROMPT" old_dynprompt))
  (princ)
)

(princ "\nIMGSR loaded. Type IMGSR to run it.")
(princ)
