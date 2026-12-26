; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R051
; Command : SDSHATCHM (C:SDSHATCHM)
; Title   : Move hatch origin and geometry by displacement
; Usage   : Run SDSHATCHM, pick an unlocked HATCH, then specify base and destination points.
(vl-load-com)

(defun sds:hatchm-layer-locked-p (lay / rec)
  (and (= (type lay) 'STR)
       (setq rec (tblsearch "LAYER" lay))
       (assoc 70 rec)
       (= 4 (logand 4 (cdr (assoc 70 rec))))
  )
)

(defun C:SDSHATCHM ( / *error* old-cmdecho undo-flag sel ent ed
                       etype lay p1 p2 p1w p2w dx dy dz sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (member (strcase msg) '("FUNCTION CANCELLED" "QUIT / EXIT ABORT" "CONSOLE BREAK"))))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        undo-flag   nil
  )
  (if old-cmdecho (setvar "CMDECHO" 0))

  (setq sel (entsel "\nSelect HATCH entity to move: "))
  (cond
    ((not sel)
      (princ "\nNo object selected.")
    )
    (T
      (setq ent   (car sel)
            ed    (entget ent)
            etype (cdr (assoc 0 ed))
            lay   (cdr (assoc 8 ed))
      )
      (cond
        ((/= etype "HATCH")
          (princ "\nSelected object is not a HATCH.")
        )
        ((sds:hatchm-layer-locked-p lay)
          (princ (strcat "\nHATCH is on locked layer \"" lay "\". Skipped."))
        )
        (T
          (setq p1 (getpoint "\nSpecify base point: "))
          (if (not p1)
            (princ "\nCancelled.")
            (progn
              (setq p2 (getpoint p1 "\nSpecify destination point: "))
              (if (not p2)
                (princ "\nCancelled.")
                (progn
                  (setq p1w (trans p1 1 0)
                        p2w (trans p2 1 0)
                        p1w (list (float (car p1w))
                                  (float (cadr p1w))
                                  (if (numberp (caddr p1w)) (float (caddr p1w)) 0.0))
                        p2w (list (float (car p2w))
                                  (float (cadr p2w))
                                  (if (numberp (caddr p2w)) (float (caddr p2w)) 0.0))
                        dx  (- (car p2w) (car p1w))
                        dy  (- (cadr p2w) (cadr p1w))
                        dz  (- (caddr p2w) (caddr p1w))
                  )
                  (vla-StartUndoMark sds-undo-doc)
                  (setq undo-flag T)
                  (vla-Move (vlax-ename->vla-object ent)
                            (vlax-3d-point p1w)
                            (vlax-3d-point p2w))
                  (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                  (setq undo-flag nil)
                  (princ
                    (strcat
                      "\nMoved HATCH by ("
                      (rtos dx 2 4) ", " (rtos dy 2 4) ", " (rtos dz 2 4) ")."
                    )
                  )
                )
              )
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
