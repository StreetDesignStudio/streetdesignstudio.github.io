;;; EASYTRANSFORM.lsp
;;;
;;; Scale, rotate and move by picked reference points, and scale
;;; images or underlays to real-world size.
;;;
;;; COMMANDS (aliases in brackets)
;;;   SCALE AND ROTATE
;;;     RSCALE [RSC] - Scale by picked reference
;;;     RROT [RREF, RRT] - Rotate by picked reference
;;;     MRROT [MRR] - Move, then rotate by reference
;;;   IMAGES
;;;     IMGSC [IMGSCALE] - Scale to real size from a known length
;;;     IMGSR - Scale, then rotate north up
;;;
;;; Type EASYTRANSFORM (or EASYTFM) for a numbered menu of every command.
;;; Load with APPLOAD, or add this file to the Startup Suite.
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

(defun C:IMGSC ( / *error* old_osmode old_cmdecho old_dynprompt)

  (defun *error* (msg)
    (if old_osmode (setvar "OSMODE" old_osmode))
    (if old_cmdecho (setvar "CMDECHO" old_cmdecho))
    (if old_dynprompt (setvar "DYNPROMPT" old_dynprompt))
    (if (and msg (not (member msg '("Function cancelled" "quit / exit abort"))))
      (princ (strcat "\nIMGSC ERROR: " msg))
    )
    (princ)
  )

  (setq old_osmode    (getvar "OSMODE"))
  (setq old_cmdecho   (getvar "CMDECHO"))
  (setq old_dynprompt (getvar "DYNPROMPT"))
  (setvar "CMDECHO" 0)
  (setvar "DYNPROMPT" 1)

  (IMGSCALE:doscale old_osmode)

  (if old_osmode (setvar "OSMODE" old_osmode))
  (if old_cmdecho (setvar "CMDECHO" old_cmdecho))
  (if old_dynprompt (setvar "DYNPROMPT" old_dynprompt))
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

(defun c:RSC () (c:RSCALE))
(defun c:RREF () (c:RROT))
(defun c:RRT () (c:RROT))
(defun c:MRR () (c:MRROT))
(defun c:IMGSCALE () (c:IMGSC))

(defun c:EASYTRANSFORM ( / cmds aliases kw n hit)
  (setq cmds '("RSCALE" "RROT" "MRROT" "IMGSC" "IMGSR"))
  (setq aliases '(("RSC" . "RSCALE") ("RREF" . "RROT") ("RRT" . "RROT") ("MRR" . "MRROT") ("IMGSCALE" . "IMGSC")))
  (princ "\n==================================================================")
  (princ "\n EASYTRANSFORM  |  TRANSFORM BY REFERENCE")
  (princ "\n==================================================================")
  (princ "\n SCALE AND ROTATE")
  (princ "\n    1  RSCALE .. Scale by picked reference")
  (princ "\n    2  RROT .... Rotate by picked reference")
  (princ "\n    3  MRROT ... Move, then rotate by reference")
  (princ "\n IMAGES")
  (princ "\n    4  IMGSC ... Scale to real size from a known length")
  (princ "\n    5  IMGSR ... Scale, then rotate north up")
  (princ "\n------------------------------------------------------------------")
  (setq kw (strcase (vl-string-trim " " (getstring "\nNumber or command name <exit>: "))))
  (cond
    ((= kw "") (setq hit nil))
    ((and (= kw (itoa (setq n (atoi kw)))) (> n 0) (<= n (length cmds)))
     (setq hit (nth (1- n) cmds)))
    ((member kw cmds) (setq hit kw))
    ((assoc kw aliases) (setq hit (cdr (assoc kw aliases))))
    (T (princ (strcat "\n" kw " is not on the EASYTRANSFORM menu.")))
  )
  (if hit
    (progn
      (princ (strcat "\n" hit))
      (eval (list (read (strcat "C:" hit))))
    )
  )
  (princ)
)

(defun c:EASYTFM () (c:EASYTRANSFORM))

(princ "\nEASYTRANSFORM loaded. Type EASYTRANSFORM for the menu.")
(princ)
