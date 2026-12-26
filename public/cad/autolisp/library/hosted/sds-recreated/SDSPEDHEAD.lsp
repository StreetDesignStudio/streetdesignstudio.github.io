;;; SDSPEDHEAD.lsp — Place pedestrian signal head and APS pushbutton symbols at curb ramp
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:pedh-norm-ang (a / two-pi)
  (setq two-pi (* 2.0 pi))
  (while (< a 0.0) (setq a (+ a two-pi)))
  (while (>= a two-pi) (setq a (- a two-pi)))
  a
)

(defun sds:pedh-readable-ang (a)
  (setq a (sds:pedh-norm-ang a))
  (if (and (> a (+ (* 0.5 pi) 1e-6)) (<= a (+ (* 1.5 pi) 1e-6)))
    (setq a (sds:pedh-norm-ang (- a pi)))
  )
  a
)

(defun sds:pedh-pt-off (base ux uy vx vy au av)
  (list
    (+ (car base) (* au ux) (* av vx))
    (+ (cadr base) (* au uy) (* av vy))
    0.0
  )
)

(defun sds:pedh-make-line (p1 p2)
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

(defun sds:pedh-make-circle (pt rad)
  (entmakex
    (list
      (cons 0 "CIRCLE")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbCircle")
      (cons 10 (list (car pt) (cadr pt) 0.0))
      (cons 40 rad)
    )
  )
)

(defun sds:pedh-make-lwpoly (pts closedFlag / dxf p)
  (setq dxf
    (list
      (cons 0 "LWPOLYLINE")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbPolyline")
      (cons 90 (length pts))
      (cons 70 closedFlag)
    )
  )
  (foreach p pts
    (setq dxf (append dxf (list (cons 10 (list (car p) (cadr p))))))
  )
  (entmakex dxf)
)

(defun sds:pedh-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun sds:pedh-make-text (pt str ht rot / p3)
  (setq p3 (list (car pt) (cadr pt) 0.0))
  (entmakex
    (list
      (cons 0 "TEXT")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbText")
      (cons 10 p3)
      (cons 40 (float ht))
      (cons 1 str)
      (cons 50 (float rot))
      (cons 72 1)
      (cons 11 p3)
      (cons 100 "AcDbText")
      (cons 73 2)
    )
  )
)

(defun C:SDSPEDHEAD (/ *error* old-echo undo-open pC pDir phaseLbl dx dy dist ux uy vx vy ang txtAng txtHt lblOff pTip pW1 pW2 pBtn sqPts pLbl sds-undo-doc)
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
      (princ (strcat "\nSDSPEDHEAD error: " msg))
    )
    (princ)
  )

  (setq pC (getpoint "\nSpecify pedestrian pedestal point: "))
  (cond
    ((null pC)
      (princ "\nSDSPEDHEAD cancelled.")
    )
    ((null (setq pDir (getpoint pC "\nSpecify crosswalk direction point: ")))
      (princ "\nSDSPEDHEAD cancelled.")
    )
    (T
      (setq pC (trans pC 1 0)
            pDir (trans pDir 1 0)
            dx (- (car pDir) (car pC))
            dy (- (cadr pDir) (cadr pC))
            dist (sqrt (+ (* dx dx) (* dy dy)))
      )
      (if (<= dist 1e-6)
        (princ "\nError: Pedestal point and crosswalk direction point cannot be coincident.")
        (progn
          (setq phaseLbl (getstring T "\nPedestrian phase label <P2>: "))
          (if (or (not (= (type phaseLbl) 'STR))
                  (= (vl-string-trim " \t\r\n" phaseLbl) ""))
            (setq phaseLbl "P2")
            (setq phaseLbl (vl-string-trim " \t\r\n" phaseLbl))
          )
          (setq ux (/ dx dist)
                uy (/ dy dist)
                vx (- uy)
                vy ux
                ang (atan uy ux)
                txtAng (sds:pedh-readable-ang ang)
                txtHt (sds:pedh-textsize)
                lblOff (max 3.2 (+ 2.7 (* 0.5 txtHt)))
                pTip (sds:pedh-pt-off pC ux uy vx vy 3.0 0.0)
                pW1 (sds:pedh-pt-off pC ux uy vx vy 2.2 0.5)
                pW2 (sds:pedh-pt-off pC ux uy vx vy 2.2 -0.5)
                pBtn (sds:pedh-pt-off pC ux uy vx vy 0.0 1.8)
                sqPts (list
                        (sds:pedh-pt-off pBtn ux uy vx vy -0.6 -0.6)
                        (sds:pedh-pt-off pBtn ux uy vx vy  0.6 -0.6)
                        (sds:pedh-pt-off pBtn ux uy vx vy  0.6  0.6)
                        (sds:pedh-pt-off pBtn ux uy vx vy -0.6  0.6)
                      )
                pLbl (sds:pedh-pt-off pC ux uy vx vy 0.0 lblOff)
          )
          (setvar "CMDECHO" 0)
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-open T)

          (sds:pedh-make-circle pC 0.8)
          (sds:pedh-make-line pC pTip)
          (sds:pedh-make-line pTip pW1)
          (sds:pedh-make-line pTip pW2)
          (sds:pedh-make-lwpoly sqPts 1)
          (sds:pedh-make-text pLbl (strcat "PED " phaseLbl) txtHt txtAng)

          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (setq undo-open nil)
          (princ (strcat "\nSDSPEDHEAD: Placed pedestrian head and APS pushbutton (PED " phaseLbl ")."))
        )
      )
    )
  )
  (setvar "CMDECHO" old-echo)
  (princ)
)

(princ)
