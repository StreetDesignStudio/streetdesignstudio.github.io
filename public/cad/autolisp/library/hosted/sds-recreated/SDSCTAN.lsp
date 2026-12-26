; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R007
; Command : C:SDSCTAN
; Title   : External tangent lines between two circles
; Usage   : Run SDSCTAN and pick two non-nested CIRCLE entities to construct
;           both external tangent LINE segments on the current layer.
(vl-load-com)

(defun sds:ctan-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun sds:ctan-acos (x)
  (setq x (max -1.0 (min 1.0 (float x))))
  (atan (sqrt (max 0.0 (- 1.0 (* x x)))) x)
)

(defun sds:ctan-make-line (p1 p2 lay)
  (entmakex
    (list
      '(0 . "LINE")
      '(100 . "AcDbEntity")
      (cons 8 lay)
      '(100 . "AcDbLine")
      (list 10 (float (car p1)) (float (cadr p1)) (float (caddr p1)))
      (list 11 (float (car p2)) (float (cadr p2)) (float (caddr p2)))
    )
  )
)

(defun C:SDSCTAN ( / *error* old-cmdecho undo-flag lay s1 s2 d1 d2
                     c1 c2 r1 r2 c1xy c2xy z1 z2 dist alpha phi
                     ang1 ang2 t1a t1b t2a t2b sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and msg
             (not (member (strcase msg)
                          '("FUNCTION CANCELLED" "QUIT / EXIT ABORT" "CONSOLE BREAK"))))
      (princ (strcat "\nSDSCTAN error: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO"))
  (if old-cmdecho (setvar "CMDECHO" 0))
  (setq undo-flag nil)

  (setq lay (getvar "CLAYER"))
  (if (not (and lay (= (type lay) 'STR)))
    (setq lay "0")
  )

  (cond
    ((sds:ctan-layer-locked-p lay)
      (princ (strcat "\nCurrent layer \"" lay "\" is locked."))
    )
    ((null (setq s1 (entsel "\nSelect first circle: ")))
      (princ "\nCancelled.")
    )
    ((progn
       (setq d1 (entget (car s1)))
       (/= (cdr (assoc 0 d1)) "CIRCLE")
     )
      (princ "\nFirst entity is not a CIRCLE.")
    )
    ((null (setq s2 (entsel "\nSelect second circle: ")))
      (princ "\nCancelled.")
    )
    ((progn
       (setq d2 (entget (car s2)))
       (/= (cdr (assoc 0 d2)) "CIRCLE")
     )
      (princ "\nSecond entity is not a CIRCLE.")
    )
    (T
      (setq c1   (cdr (assoc 10 d1))
            r1   (float (cdr (assoc 40 d1)))
            c2   (cdr (assoc 10 d2))
            r2   (float (cdr (assoc 40 d2)))
            c1xy (list (float (car c1)) (float (cadr c1)))
            c2xy (list (float (car c2)) (float (cadr c2)))
            z1   (if (caddr c1) (float (caddr c1)) 0.0)
            z2   (if (caddr c2) (float (caddr c2)) 0.0)
            dist (distance c1xy c2xy)
      )
      (if (<= dist (+ (abs (- r1 r2)) 1e-9))
        (princ "\nCircles are nested or coincident; no external tangents exist.")
        (progn
          (setq alpha (angle c1xy c2xy)
                phi   (sds:ctan-acos (/ (- r1 r2) dist))
                ang1  (+ alpha phi)
                ang2  (- alpha phi)
                t1a   (list (+ (car c1xy) (* r1 (cos ang1)))
                            (+ (cadr c1xy) (* r1 (sin ang1)))
                            z1)
                t1b   (list (+ (car c2xy) (* r2 (cos ang1)))
                            (+ (cadr c2xy) (* r2 (sin ang1)))
                            z2)
                t2a   (list (+ (car c1xy) (* r1 (cos ang2)))
                            (+ (cadr c1xy) (* r1 (sin ang2)))
                            z1)
                t2b   (list (+ (car c2xy) (* r2 (cos ang2)))
                            (+ (cadr c2xy) (* r2 (sin ang2)))
                            z2)
          )
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-flag T)
          (sds:ctan-make-line t1a t1b lay)
          (sds:ctan-make-line t2a t2b lay)
          (setq undo-flag nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (princ "\nCreated 2 external tangent lines.")
        )
      )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
