; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R017
; Command : C:SDSDIVPT
; Title   : Centered measure points along curve
; Usage   : Run SDSDIVPT, select a curve, and enter a positive spacing distance
;           to place symmetrically centered POINT markers along the curve.

(vl-load-com)

(defun sds:divpt-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun sds:divpt-curve-p (edata / etype)
  (setq etype (cdr (assoc 0 edata)))
  (if (member etype '("LINE" "LWPOLYLINE" "POLYLINE" "ARC" "CIRCLE" "ELLIPSE" "SPLINE"))
    T
    nil
  )
)

(defun C:SDSDIVPT ( / *error* old-cmdecho undo-flag lay sel ent edata spacing
                      end-param total-len n offset i d pt cnt sds-undo-doc)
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
      (princ (strcat "\nSDSDIVPT error: " msg))
    )
    (princ)
  )

  (vl-load-com)
  (setq old-cmdecho (getvar "CMDECHO"))
  (if old-cmdecho (setvar "CMDECHO" 0))
  (setq undo-flag nil
        cnt       0
  )

  (setq lay (getvar "CLAYER"))
  (if (not (and lay (= (type lay) 'STR)))
    (setq lay "0")
  )

  (cond
    ((sds:divpt-layer-locked-p lay)
      (princ (strcat "\nCurrent layer \"" lay "\" is locked."))
    )
    ((null (setq sel (entsel "\nSelect curve to divide with centered points: ")))
      (princ "\nNo entity selected.")
    )
    ((progn
       (setq ent   (car sel)
             edata (entget ent)
       )
       (not (sds:divpt-curve-p edata))
     )
      (princ "\nSelected entity is not a supported curve.")
    )
    (T
      (initget 6)
      (setq spacing (getdist "\nSpecify uniform spacing distance: "))
      (cond
        ((null spacing)
          (princ "\nCancelled.")
        )
        ((<= (float spacing) 1e-9)
          (princ "\nSpacing must be greater than zero.")
        )
        (T
          (setq spacing   (float spacing)
                end-param (vlax-curve-getEndParam ent)
                total-len (if end-param (vlax-curve-getDistAtParam ent end-param) nil)
          )
          (cond
            ((or (null total-len) (not (numberp total-len)) (<= (float total-len) 0.0))
              (princ "\nCould not determine curve length.")
            )
            ((> spacing (float total-len))
              (princ "\nSpacing exceeds total curve length; no points placed.")
            )
            (T
              (setq total-len (float total-len)
                    n         (fix (+ (/ total-len spacing) 1e-9))
                    offset    (max 0.0 (/ (- total-len (* (float n) spacing)) 2.0))
                    i         0
              )
              (vla-StartUndoMark sds-undo-doc)
              (setq undo-flag T)
              (while (<= i n)
                (setq d  (min total-len (max 0.0 (+ offset (* (float i) spacing))))
                      pt (vlax-curve-getPointAtDist ent d)
                )
                (if pt
                  (if (entmakex
                        (list
                          '(0 . "POINT")
                          '(100 . "AcDbEntity")
                          (cons 8 lay)
                          '(100 . "AcDbPoint")
                          (list 10
                                (float (car pt))
                                (float (cadr pt))
                                (if (caddr pt) (float (caddr pt)) 0.0))
                        )
                      )
                    (setq cnt (+ cnt 1))
                  )
                )
                (setq i (+ i 1))
              )
              (setq undo-flag nil)
              (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
              (princ (strcat "\nPlaced " (itoa cnt) " centered measure point(s)."))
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
