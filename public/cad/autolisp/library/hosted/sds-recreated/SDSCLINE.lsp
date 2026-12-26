; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R004
; Command : C:SDSCLINE
; Title   : Centerline between two lines
; Usage   : Run SDSCLINE and pick two LINE entities to draw a centerline
;           midway between their aligned endpoints on the current layer.
(vl-load-com)

(defun sds:cline-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun sds:cline-pt3d (pt)
  (list
    (float (car pt))
    (float (cadr pt))
    (if (caddr pt) (float (caddr pt)) 0.0)
  )
)

(defun sds:cline-midpt (a b)
  (list
    (/ (+ (car a) (car b)) 2.0)
    (/ (+ (cadr a) (cadr b)) 2.0)
    (/ (+ (caddr a) (caddr b)) 2.0)
  )
)

(defun C:SDSCLINE ( / *error* old-cmdecho undo-flag lay s1 s2 d1 d2
                      p1a p1b p2a p2b d-same d-flip tmp m1 m2 sds-undo-doc)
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
      (princ (strcat "\nSDSCLINE error: " msg))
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
    ((sds:cline-layer-locked-p lay)
      (princ (strcat "\nCurrent layer \"" lay "\" is locked."))
    )
    ((null (setq s1 (entsel "\nSelect first line: ")))
      (princ "\nCancelled.")
    )
    ((progn
       (setq d1 (entget (car s1)))
       (/= (cdr (assoc 0 d1)) "LINE")
     )
      (princ "\nFirst entity is not a LINE.")
    )
    ((null (setq s2 (entsel "\nSelect second line: ")))
      (princ "\nCancelled.")
    )
    ((progn
       (setq d2 (entget (car s2)))
       (/= (cdr (assoc 0 d2)) "LINE")
     )
      (princ "\nSecond entity is not a LINE.")
    )
    (T
      (setq p1a    (sds:cline-pt3d (cdr (assoc 10 d1)))
            p1b    (sds:cline-pt3d (cdr (assoc 11 d1)))
            p2a    (sds:cline-pt3d (cdr (assoc 10 d2)))
            p2b    (sds:cline-pt3d (cdr (assoc 11 d2)))
            d-same (+ (distance p1a p2a) (distance p1b p2b))
            d-flip (+ (distance p1a p2b) (distance p1b p2a))
      )
      (if (< d-flip d-same)
        (setq tmp p2a
              p2a p2b
              p2b tmp
        )
      )
      (setq m1 (sds:cline-midpt p1a p2a)
            m2 (sds:cline-midpt p1b p2b)
      )
      (if (<= (distance m1 m2) 1e-9)
        (princ "\nResulting centerline has zero length; not created.")
        (progn
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-flag T)
          (entmakex
            (list
              '(0 . "LINE")
              '(100 . "AcDbEntity")
              (cons 8 lay)
              '(100 . "AcDbLine")
              (cons 10 m1)
              (cons 11 m2)
            )
          )
          (setq undo-flag nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (princ "\nCenterline created.")
        )
      )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
