; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R011
; Command : C:SDSAREA2T
; Title   : Place area label text for closed shape
; Usage   : Run SDSAREA2T, select a CIRCLE or closed LWPOLYLINE, and pick a
;           point to place an "AREA = <val>" TEXT label using TEXTSIZE.

(vl-load-com)

(defun sds:area2t-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun sds:area2t-closed-shape-p (edata / etype g70 flg)
  (setq etype (cdr (assoc 0 edata)))
  (cond
    ((= etype "CIRCLE") T)
    ((= etype "LWPOLYLINE")
      (setq g70 (assoc 70 edata)
            flg (if g70 (cdr g70) 0)
      )
      (= 1 (logand flg 1))
    )
    (T nil)
  )
)

(defun sds:area2t-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun C:SDSAREA2T ( / *error* old-cmdecho old-dimzin undo-flag lay sel ent
                       edata pt ptW ucsRot txtHt area lbl sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-dimzin (setvar "DIMZIN" old-dimzin))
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
      (princ (strcat "\nSDSAREA2T error: " msg))
    )
    (princ)
  )

  (vl-load-com)
  (setq old-cmdecho (getvar "CMDECHO")
        old-dimzin  (getvar "DIMZIN")
        undo-flag   nil
  )
  (if old-cmdecho (setvar "CMDECHO" 0))
  (if old-dimzin (setvar "DIMZIN" 0))

  (setq lay (getvar "CLAYER"))
  (if (not (and lay (= (type lay) 'STR)))
    (setq lay "0")
  )

  (cond
    ((sds:area2t-layer-locked-p lay)
      (princ (strcat "\nCurrent layer \"" lay "\" is locked."))
    )
    ((null (setq sel (entsel "\nSelect circle or closed polyline: ")))
      (princ "\nNo entity selected.")
    )
    ((progn
       (setq ent   (car sel)
             edata (entget ent)
       )
       (not (sds:area2t-closed-shape-p edata))
     )
      (princ "\nSelected entity is not a CIRCLE or closed LWPOLYLINE.")
    )
    ((null (setq pt (getpoint "\nSpecify label insertion point: ")))
      (princ "\nCancelled.")
    )
    (T
      (setq area (vlax-curve-getArea ent))
      (if (not (and area (numberp area)))
        (princ "\nCould not compute area of selected entity.")
        (progn
          (setq ptW    (trans pt 1 0)
                ucsRot (angle '(0.0 0.0 0.0) (trans '(1.0 0.0 0.0) 1 0 T))
                txtHt  (sds:area2t-textsize)
                lbl    (strcat "AREA = " (rtos (abs (float area)) 2 2)))
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-flag T)
          (entmakex
            (list
              '(0 . "TEXT")
              '(100 . "AcDbEntity")
              (cons 8 lay)
              '(100 . "AcDbText")
              (list 10
                    (float (car ptW))
                    (float (cadr ptW))
                    (if (caddr ptW) (float (caddr ptW)) 0.0))
              (cons 40 txtHt)
              (cons 1 lbl)
              (cons 50 ucsRot)
            )
          )
          (setq undo-flag nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (princ (strcat "\nPlaced label: " lbl))
        )
      )
    )
  )

  (if old-dimzin (setvar "DIMZIN" old-dimzin))
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
