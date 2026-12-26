; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R010
; Command : C:SDSARCLEN
; Title   : Label arc length at midpoint
; Usage   : Run SDSARCLEN, select an ARC, and optionally specify a text height
;           (default TEXTSIZE) to place a centered "L=<value>" TEXT label.
(vl-load-com)

(defun sds:arclen-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun sds:arclen-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun C:SDSARCLEN ( / *error* old-cmdecho old-dimzin undo-flag lay sel ent
                       edata def-h h cen rad a1 a2 delta two-pi arclen mid-a
                       off-r px py lbl sds-undo-doc)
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
      (princ (strcat "\nSDSARCLEN error: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        old-dimzin  (getvar "DIMZIN")
        undo-flag   nil
        two-pi      (* 2.0 pi)
  )
  (if old-cmdecho (setvar "CMDECHO" 0))
  (if old-dimzin (setvar "DIMZIN" 0))

  (setq lay (getvar "CLAYER"))
  (if (not (and lay (= (type lay) 'STR)))
    (setq lay "0")
  )

  (cond
    ((sds:arclen-layer-locked-p lay)
      (princ (strcat "\nCurrent layer \"" lay "\" is locked."))
    )
    ((null (setq sel (entsel "\nSelect arc to label: ")))
      (princ "\nNo entity selected.")
    )
    ((progn
       (setq ent   (car sel)
             edata (entget ent)
       )
       (/= (cdr (assoc 0 edata)) "ARC")
     )
      (princ "\nSelected entity is not an ARC.")
    )
    (T
      (setq def-h (sds:arclen-textsize))
      (initget 6)
      (setq h (getreal (strcat "\nEnter text height <" (rtos def-h 2 2) ">: ")))
      (if (null h)
        (setq h def-h)
        (setq h (float h))
      )
      (if (<= h 0.0)
        (princ "\nText height must be positive.")
        (progn
          (setq cen   (cdr (assoc 10 edata))
                rad   (float (cdr (assoc 40 edata)))
                a1    (float (cdr (assoc 50 edata)))
                a2    (float (cdr (assoc 51 edata)))
                delta (- a2 a1)
          )
          (while (<= delta 0.0) (setq delta (+ delta two-pi)))
          (while (> delta two-pi) (setq delta (- delta two-pi)))
          (setq arclen (* rad delta)
                mid-a  (+ a1 (/ delta 2.0))
                off-r  (+ rad (* 1.5 h))
                px     (+ (float (car cen)) (* off-r (cos mid-a)))
                py     (+ (float (cadr cen)) (* off-r (sin mid-a)))
                lbl    (strcat "L=" (rtos arclen 2 2))
          )
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-flag T)
          (entmakex
            (list
              '(0 . "TEXT")
              '(100 . "AcDbEntity")
              (cons 8 lay)
              '(100 . "AcDbText")
              (list 10 px py 0.0)
              (cons 40 h)
              (cons 1 lbl)
              '(50 . 0.0)
              '(72 . 1)
              (list 11 px py 0.0)
              '(73 . 2)
            )
          )
          (setq undo-flag nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (princ (strcat "\nPlaced arc length label: " lbl))
        )
      )
    )
  )

  (if old-dimzin (setvar "DIMZIN" old-dimzin))
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
