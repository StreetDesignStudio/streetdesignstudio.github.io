;;; SDSSIGHT.lsp — Draw signal head minimum visibility sightline fan
;;; Reference: MUTCD 11th Edition (2023) Section 4D.08 / Table 4D-2
;;; Note: The +/-10 deg (20 deg total) sightline fan is a schematic drawing aid
;;;       only (NOT a Table 4D-2 angular mandate); agency standards govern.
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:sght-norm-ang (a / two-pi)
  (setq two-pi (* 2.0 pi))
  (while (< a 0.0) (setq a (+ a two-pi)))
  (while (>= a two-pi) (setq a (- a two-pi)))
  a
)

(defun sds:sght-readable-ang (a)
  (setq a (sds:sght-norm-ang a))
  (if (and (> a (+ (* 0.5 pi) 1e-6)) (<= a (+ (* 1.5 pi) 1e-6)))
    (setq a (sds:sght-norm-ang (- a pi)))
  )
  a
)

(defun sds:sght-textsize (/ ts)
  (setq ts (getvar "TEXTSIZE"))
  (if (and (numberp ts) (> ts 0.0)) (float ts) 2.0)
)

;;; Strict MUTCD 11th Ed. (2023) Table 4D-2 lookup (20..60 mph, no extrapolation).
;;; Returns (list tableRowMph distFt status), where status is "EXACT", "ROUNDUP", "LOW", or "HIGH".
(defun sds:sght-lookup (spd / rows found r)
  (setq rows '((20 175.0)
               (25 215.0)
               (30 270.0)
               (35 325.0)
               (40 390.0)
               (45 460.0)
               (50 540.0)
               (55 625.0)
               (60 715.0)
              )
  )
  (cond
    ((< spd 20)
     (list 20 175.0 "LOW")
    )
    ((> spd 60)
     (list 60 715.0 "HIGH")
    )
    (T
     (setq found nil)
     (foreach r rows
       (if (and (null found) (<= spd (car r)))
         (setq found r)
       )
     )
     (if (= spd (car found))
       (list (car found) (cadr found) "EXACT")
       (list (car found) (cadr found) "ROUNDUP")
     )
    )
  )
)

(defun sds:sght-make-line (p1 p2)
  (entmakex
    (list
      (cons 0 "LINE")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbLine")
      (cons 10 (list (car p1) (cadr p1) 0.0))
      (cons 11 (list (car p2) (cadr p2) 0.0))
    )
  )
)

(defun sds:sght-make-arc (pt rad aStart aEnd)
  (entmakex
    (list
      (cons 0 "ARC")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbCircle")
      (cons 10 (list (car pt) (cadr pt) 0.0))
      (cons 40 rad)
      (cons 100 "AcDbArc")
      (cons 50 aStart)
      (cons 51 aEnd)
    )
  )
)

(defun sds:sght-make-text (pt str ht rot / p3)
  (setq p3 (list (car pt) (cadr pt) 0.0))
  (entmakex
    (list
      (cons 0 "TEXT")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbText")
      (cons 10 p3)
      (cons 40 ht)
      (cons 1 str)
      (cons 50 rot)
      (cons 72 1)
      (cons 11 p3)
      (cons 100 "AcDbText")
      (cons 73 2)
    )
  )
)

(defun C:SDSSIGHT (/ *error* old-echo undo-open pCu pDirU pC pDir mph
                     dx dy dist pC0 info rowMph distD status ang halfRad
                     aStart aEnd pRay1 pRay2 pLbl txtAng txtHt lblStr sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq old-echo (getvar "CMDECHO")
        undo-open nil
  )
  (defun *error* (msg)
    (if old-echo (setvar "CMDECHO" old-echo))
    (if undo-open
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-open nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (member msg '("Function cancelled" "quit / exit abort")))
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSSIGHT error: " msg))
    )
    (princ)
  )

  (setq pCu (getpoint "\nSpecify signal head location: "))
  (cond
    ((null pCu)
      (princ "\nSDSSIGHT cancelled.")
    )
    ((progn
       (setq pC (trans pCu 1 0))
       (null (setq pDirU (getpoint pCu "\nSpecify upstream approach direction point (for schematic +/-10 deg fan): ")))
     )
      (princ "\nSDSSIGHT cancelled.")
    )
    (T
      (setq pDir (trans pDirU 1 0)
            dx (- (car pDir) (car pC))
            dy (- (cadr pDir) (cadr pC))
            dist (sqrt (+ (* dx dx) (* dy dy)))
      )
      (if (<= dist 1e-6)
        (princ "\nError: Signal head location and upstream direction point cannot be coincident.")
        (progn
          (setq mph (getint "\nApproach 85th-percentile speed in mph (MUTCD Table 4D-2: 20-60) <35>: "))
          (if (null mph) (setq mph 35))
          (if (<= mph 0)
            (princ "\nError: Approach speed must be a positive integer.")
            (progn
              (setq info (sds:sght-lookup mph)
                    rowMph (car info)
                    distD (cadr info)
                    status (caddr info)
                    pC0 (list (car pC) (cadr pC) 0.0)
                    ang (atan dy dx)
                    halfRad (* 10.0 (/ pi 180.0))
                    aStart (sds:sght-norm-ang (- ang halfRad))
                    aEnd (sds:sght-norm-ang (+ ang halfRad))
                    txtAng (sds:sght-readable-ang ang)
                    txtHt (sds:sght-textsize)
                    pRay1 (polar pC0 aStart distD)
                    pRay2 (polar pC0 aEnd distD)
                    pLbl (polar pC0 ang (* 0.5 distD))
              )
              (cond
                ((= status "HIGH")
                 (princ
                   (strcat
                     "\nWarning: MUTCD 11th Ed. (2023) Table 4D-2 ends at 60 mph (715 ft). "
                     "Capping " (itoa mph) " mph at the 60 mph row (715 ft) without extrapolation; "
                     "verify high-speed sight distance per governing agency standards."
                   )
                 )
                 (setq lblStr (strcat "MIN SIGHT = " (rtos distD 2 0) " FT (" (itoa mph) "->60 MPH CAP) [SCHEMATIC +/-10 DEG AID]"))
                )
                ((= status "LOW")
                 (princ
                   (strcat
                     "\nNote: " (itoa mph) " mph is below the lowest MUTCD Table 4D-2 row; "
                     "using 20 mph row (175 ft)."
                   )
                 )
                 (setq lblStr (strcat "MIN SIGHT = " (rtos distD 2 0) " FT (" (itoa mph) "->20 MPH MIN) [SCHEMATIC +/-10 DEG AID]"))
                )
                ((= status "ROUNDUP")
                 (princ
                   (strcat
                     "\nRounded " (itoa mph) " mph up to " (itoa rowMph)
                     " mph row (" (rtos distD 2 0) " ft) per MUTCD Table 4D-2."
                   )
                 )
                 (setq lblStr (strcat "MIN SIGHT = " (rtos distD 2 0) " FT (" (itoa mph) "->" (itoa rowMph) " MPH) [SCHEMATIC +/-10 DEG AID]"))
                )
                (T
                 (setq lblStr (strcat "MIN SIGHT = " (rtos distD 2 0) " FT (" (itoa rowMph) " MPH) [SCHEMATIC +/-10 DEG AID]"))
                )
              )

              (setvar "CMDECHO" 0)
              (vla-StartUndoMark sds-undo-doc)
              (setq undo-open T)

              (sds:sght-make-line pC0 pRay1)
              (sds:sght-make-line pC0 pRay2)
              (sds:sght-make-arc pC0 distD aStart aEnd)
              (sds:sght-make-text pLbl lblStr txtHt txtAng)

              (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
              (setq undo-open nil)
              (princ
                (strcat
                  "\nSDSSIGHT: Drew schematic +/-10 deg (20 deg total) drawing-aid sightline fan "
                  "(not a Table 4D-2 angular mandate) - " lblStr "."
                )
              )
            )
          )
        )
      )
    )
  )
  (setvar "CMDECHO" old-echo)
  (princ)
)

(princ)
