;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSLAYFLD — Place layout tab name text label at identical spot on every layout
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:layfld-default-txth (/ h)
  (setq h (getvar "TEXTSIZE"))
  (if (or (null h) (<= h 0.0))
    (setq h 2.0)
  )
  h
)

(defun sds:layfld-point3d (pt)
  (list
    (car pt)
    (cadr pt)
    (if (caddr pt) (caddr pt) 0.0)
  )
)

(defun sds:layfld-place-on-layout (lay pIns3d txtH rot / layName blk txtObj)
  (setq layName (vla-get-Name lay))
  (setq blk (vla-get-Block lay))
  (setq txtObj (vla-AddText blk layName (vlax-3d-point pIns3d) txtH))
  (if txtObj
    (progn
      (vla-put-Rotation txtObj rot)
      T
    )
    nil
  )
)

(defun C:SDSLAYFLD ( / *error* old-ce sds-undo-doc undo-on
                       pInsU pIns pIns3d ux ucsRot defH rawH txtH
                       lay madeCnt)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSLAYFLD error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (setq pInsU (getpoint "\nSpecify Paper Space placement point for layout label: "))
  (if (null pInsU)
    (princ "\nSDSLAYFLD: Cancelled - no placement point specified.")
    (progn
      (setq defH (sds:layfld-default-txth))
      (setq rawH (getreal (strcat "\nSpecify text height <" (rtos defH 2 2) ">: ")))
      (setq txtH (if (null rawH) defH rawH))
      (if (<= txtH 0.0)
        (princ "\nSDSLAYFLD: Text height must be positive.")
        (progn
          (setq pIns (trans pInsU 1 0))
          (setq pIns3d (sds:layfld-point3d pIns))
          (setq ux (trans '(1.0 0.0 0.0) 1 0 T))
          (setq ucsRot (angle '(0.0 0.0 0.0) ux))
          (setq madeCnt 0)
          (vlax-for lay (vla-get-Layouts sds-undo-doc)
            (if (/= (strcase (vla-get-Name lay)) "MODEL")
              (if (sds:layfld-place-on-layout lay pIns3d txtH ucsRot)
                (setq madeCnt (1+ madeCnt))
              )
            )
          )
          (princ (strcat "\nSDSLAYFLD: Placed layout name label on "
                         (itoa madeCnt) " Paper Space layout(s)."))
        )
      )
    )
  )

  (if old-ce (setvar "CMDECHO" old-ce))
  (if (and undo-on sds-undo-doc)
    (progn
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-on nil)
    )
  )
  (princ)
)

(princ)
