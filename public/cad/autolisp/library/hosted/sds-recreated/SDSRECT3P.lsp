; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R002
; Command : C:SDSRECT3P
; Title   : Three-point rotated rectangle
; Usage   : Run SDSRECT3P and pick two corners along the base edge plus a
;           third point controlling the perpendicular width and side.
(vl-load-com)

(defun sds:rect3p-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun C:SDSRECT3P ( / *error* old-cmdecho undo-flag lay p1 p2 p3
                       x1 y1 x2 y2 x3 y3 dx dy blen ux uy nx ny vx vy h px py sds-undo-doc)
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
      (princ (strcat "\nSDSRECT3P error: " msg))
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
    ((sds:rect3p-layer-locked-p lay)
      (princ (strcat "\nCurrent layer \"" lay "\" is locked."))
    )
    ((null (setq p1 (getpoint "\nSpecify first corner point: ")))
      (princ "\nCancelled.")
    )
    ((null (setq p2 (getpoint p1 "\nSpecify second corner point along base edge: ")))
      (princ "\nCancelled.")
    )
    ((null (setq p3 (getpoint p2 "\nSpecify third point for perpendicular width: ")))
      (princ "\nCancelled.")
    )
    (T
      (setq p1   (trans p1 1 0)
            p2   (trans p2 1 0)
            p3   (trans p3 1 0)
            x1   (float (car p1))
            y1   (float (cadr p1))
            x2   (float (car p2))
            y2   (float (cadr p2))
            x3   (float (car p3))
            y3   (float (cadr p3))
            dx   (- x2 x1)
            dy   (- y2 y1)
            blen (sqrt (+ (* dx dx) (* dy dy)))
      )
      (if (<= blen 1e-9)
        (princ "\nFirst and second points are coincident; rectangle not created.")
        (progn
          (setq ux (/ dx blen)
                uy (/ dy blen)
                nx (- uy)
                ny ux
                vx (- x3 x1)
                vy (- y3 y1)
                h  (+ (* vx nx) (* vy ny))
          )
          (if (<= (abs h) 1e-9)
            (princ "\nThird point is collinear with base edge; rectangle not created.")
            (progn
              (setq px (* nx h)
                    py (* ny h)
              )
              (vla-StartUndoMark sds-undo-doc)
              (setq undo-flag T)
              (entmakex
                (list
                  '(0 . "LWPOLYLINE")
                  '(100 . "AcDbEntity")
                  (cons 8 lay)
                  '(100 . "AcDbPolyline")
                  '(90 . 4)
                  '(70 . 1)
                  (list 10 x1 y1) '(40 . 0.0) '(41 . 0.0) '(42 . 0.0)
                  (list 10 x2 y2) '(40 . 0.0) '(41 . 0.0) '(42 . 0.0)
                  (list 10 (+ x2 px) (+ y2 py)) '(40 . 0.0) '(41 . 0.0) '(42 . 0.0)
                  (list 10 (+ x1 px) (+ y1 py)) '(40 . 0.0) '(41 . 0.0) '(42 . 0.0)
                )
              )
              (setq undo-flag nil)
              (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
              (princ "\nCreated 3-point rotated rectangle.")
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
