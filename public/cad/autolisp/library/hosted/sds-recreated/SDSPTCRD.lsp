; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R014
; Command : C:SDSPTCRD
; Title   : Label point X/Y coordinates
; Usage   : Run SDSPTCRD, pick a coordinate point and a label location to
;           draw a leader LINE and an MTEXT callout ("E = <x>\PN = <y>") in WCS.
(vl-load-com)

(defun sds:ptcrd-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun sds:ptcrd-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun C:SDSPTCRD ( / *error* old-cmdecho old-dimzin undo-flag lay p1 p2 p1w p2w
                      ux ucsRot txtH x1 y1 z1 x2 y2 z2 lbl sds-undo-doc)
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
      (princ (strcat "\nSDSPTCRD error: " msg))
    )
    (princ)
  )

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
    ((sds:ptcrd-layer-locked-p lay)
      (princ (strcat "\nCurrent layer \"" lay "\" is locked."))
    )
    ((null (setq p1 (getpoint "\nSpecify coordinate point: ")))
      (princ "\nCancelled.")
    )
    ((null (setq p2 (getpoint p1 "\nSpecify label location: ")))
      (princ "\nCancelled.")
    )
    (T
      (setq p1w    (trans p1 1 0)
            p2w    (trans p2 1 0)
            ux     (trans '(1.0 0.0 0.0) 1 0 T)
            ucsRot (angle '(0.0 0.0 0.0) ux)
            txtH   (sds:ptcrd-textsize)
            x1     (float (car p1w))
            y1     (float (cadr p1w))
            z1     (if (caddr p1w) (float (caddr p1w)) 0.0)
            x2     (float (car p2w))
            y2     (float (cadr p2w))
            z2     (if (caddr p2w) (float (caddr p2w)) 0.0)
            lbl    (strcat "E = " (rtos x1 2 2) "\\PN = " (rtos y1 2 2))
      )
      (vla-StartUndoMark sds-undo-doc)
      (setq undo-flag T)
      (entmakex
        (list
          '(0 . "LINE")
          '(100 . "AcDbEntity")
          (cons 8 lay)
          '(100 . "AcDbLine")
          (list 10 x1 y1 z1)
          (list 11 x2 y2 z2)
        )
      )
      (entmakex
        (list
          '(0 . "MTEXT")
          '(100 . "AcDbEntity")
          (cons 8 lay)
          '(100 . "AcDbMText")
          (list 10 x2 y2 z2)
          (cons 40 txtH)
          '(41 . 0.0)
          '(71 . 1)
          '(72 . 1)
          (cons 1 lbl)
          (cons 50 ucsRot)
        )
      )
      (setq undo-flag nil)
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (princ (strcat "\nPlaced WCS coordinate callout: E = " (rtos x1 2 2) ", N = " (rtos y1 2 2)))
    )
  )

  (if old-dimzin (setvar "DIMZIN" old-dimzin))
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
