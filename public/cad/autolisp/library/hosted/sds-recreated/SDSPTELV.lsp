; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R015
; Command : C:SDSPTELV
; Title   : Label POINT entity elevations
; Usage   : Run SDSPTELV and select POINT entities to create elevation TEXT
;           labels oriented to the current UCS using TEXTSIZE height showing Z.
(vl-load-com)

(defun sds:ptelv-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun sds:ptelv-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun C:SDSPTELV ( / *error* old-cmdecho old-dimzin undo-flag lay ss i n
                      ent edata pt x y z ux uy ucsRot txtH lbl cnt sds-undo-doc)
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
      (princ (strcat "\nSDSPTELV error: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        old-dimzin  (getvar "DIMZIN")
        undo-flag   nil
        cnt         0
  )
  (if old-cmdecho (setvar "CMDECHO" 0))
  (if old-dimzin (setvar "DIMZIN" 0))

  (setq lay (getvar "CLAYER"))
  (if (not (and lay (= (type lay) 'STR)))
    (setq lay "0")
  )

  (if (sds:ptelv-layer-locked-p lay)
    (princ (strcat "\nCurrent layer \"" lay "\" is locked."))
    (progn
      (princ "\nSelect POINT entities to label elevation: ")
      (setq ss (ssget '((0 . "POINT"))))
      (if (null ss)
        (princ "\nNo POINT entities selected.")
        (progn
          (setq ux     (trans '(1.0 0.0 0.0) 1 0 T)
                uy     (trans '(0.0 1.0 0.0) 1 0 T)
                ucsRot (angle '(0.0 0.0 0.0) ux)
                txtH   (sds:ptelv-textsize)
          )
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-flag T)
          (setq i 0
                n (sslength ss)
          )
          (while (< i n)
            (setq ent   (ssname ss i)
                  edata (entget ent)
                  pt    (cdr (assoc 10 edata))
            )
            (if pt
              (progn
                (setq x   (float (car pt))
                      y   (float (cadr pt))
                      z   (if (caddr pt) (float (caddr pt)) 0.0)
                      lbl (rtos z 2 2)
                )
                (if (entmakex
                      (list
                        '(0 . "TEXT")
                        '(100 . "AcDbEntity")
                        (cons 8 lay)
                        '(100 . "AcDbText")
                        (list 10
                              (+ x (float (car ux)) (float (car uy)))
                              (+ y (float (cadr ux)) (float (cadr uy)))
                              0.0)
                        (cons 40 txtH)
                        (cons 1 lbl)
                        (cons 50 ucsRot)
                      )
                    )
                  (setq cnt (+ cnt 1))
                )
              )
            )
            (setq i (+ i 1))
          )
          (setq undo-flag nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (princ (strcat "\nCreated " (itoa cnt) " elevation label(s)."))
        )
      )
    )
  )

  (if old-dimzin (setvar "DIMZIN" old-dimzin))
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
