; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R006
; Command : C:SDSCBRK
; Title   : Split circle into two arcs
; Usage   : Run SDSCBRK, select an unlocked CIRCLE, and pick two split points
;           to replace the circle with two complementary ARC entities.
(vl-load-com)

(defun sds:cbrk-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun sds:cbrk-make-arc (cen rad lay col a-start a-end / dxf)
  (setq dxf
    (list
      '(0 . "ARC")
      '(100 . "AcDbEntity")
      (cons 8 lay)
    )
  )
  (if col
    (setq dxf (append dxf (list col)))
  )
  (setq dxf
    (append dxf
      (list
        '(100 . "AcDbCircle")
        (list 10
              (float (car cen))
              (float (cadr cen))
              (if (caddr cen) (float (caddr cen)) 0.0))
        (cons 40 (float rad))
        '(100 . "AcDbArc")
        (cons 50 (float a-start))
        (cons 51 (float a-end))
      )
    )
  )
  (entmakex dxf)
)

(defun C:SDSCBRK ( / *error* old-cmdecho undo-flag sel ent edata lay cen rad col
                     p1 p2 p1w p2w cen2d p1xy p2xy a1 a2 diff two-pi sds-undo-doc)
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
      (princ (strcat "\nSDSCBRK error: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO"))
  (if old-cmdecho (setvar "CMDECHO" 0))
  (setq undo-flag nil
        two-pi    (* 2.0 pi)
  )

  (setq sel (entsel "\nSelect circle to split: "))
  (cond
    ((null sel)
      (princ "\nNo entity selected.")
    )
    ((progn
       (setq ent   (car sel)
             edata (entget ent)
             lay   (cdr (assoc 8 edata))
       )
       (/= (cdr (assoc 0 edata)) "CIRCLE")
     )
      (princ "\nSelected entity is not a CIRCLE.")
    )
    ((sds:cbrk-layer-locked-p lay)
      (princ (strcat "\nLayer \"" lay "\" is locked; circle not modified."))
    )
    ((null (setq p1 (getpoint "\nSpecify first split point: ")))
      (princ "\nCancelled.")
    )
    ((null (setq p2 (getpoint "\nSpecify second split point: ")))
      (princ "\nCancelled.")
    )
    (T
      (setq p1w   (trans p1 1 0)
            p2w   (trans p2 1 0)
            cen   (cdr (assoc 10 edata))
            rad   (float (cdr (assoc 40 edata)))
            col   (assoc 62 edata)
            cen2d (list (float (car cen)) (float (cadr cen)))
            p1xy  (list (float (car p1w)) (float (cadr p1w)))
            p2xy  (list (float (car p2w)) (float (cadr p2w)))
      )
      (cond
        ((<= rad 1e-9)
          (princ "\nInvalid circle radius.")
        )
        ((or (<= (distance cen2d p1xy) 1e-9) (<= (distance cen2d p2xy) 1e-9))
          (princ "\nSplit point coincides with circle center; circle not modified.")
        )
        (T
          (setq a1   (angle cen2d p1xy)
                a2   (angle cen2d p2xy)
                diff (- a2 a1)
          )
          (while (< diff 0.0) (setq diff (+ diff two-pi)))
          (while (>= diff two-pi) (setq diff (- diff two-pi)))
          (if (or (< diff 1e-6) (< (- two-pi diff) 1e-6))
            (princ "\nSplit angles are coincident; circle not modified.")
            (progn
              (vla-StartUndoMark sds-undo-doc)
              (setq undo-flag T)
              (entdel ent)
              (sds:cbrk-make-arc cen rad lay col a1 a2)
              (sds:cbrk-make-arc cen rad lay col a2 a1)
              (setq undo-flag nil)
              (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
              (princ "\nSplit circle into two complementary arcs.")
            )
          )
        )
      )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
