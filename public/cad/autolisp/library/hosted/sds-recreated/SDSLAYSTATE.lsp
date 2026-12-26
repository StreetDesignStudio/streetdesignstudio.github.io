;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSLAYSTATE — Save and restore quick layer visibility/freeze/lock snapshot
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:layst-set-dxf (ed code val / pair)
  (setq pair (assoc code ed))
  (if pair
    (subst (cons code val) pair ed)
    (append ed (list (cons code val)))
  )
)

(defun sds:layst-capture (/ row name col62 flg70 snap)
  (setq snap nil
        row (tblnext "LAYER" T)
  )
  (while row
    (setq name (cdr (assoc 2 row))
          col62 (if (cdr (assoc 62 row)) (cdr (assoc 62 row)) 7)
          flg70 (if (cdr (assoc 70 row)) (cdr (assoc 70 row)) 0)
    )
    (if name
      (setq snap (cons (list name col62 flg70) snap))
    )
    (setq row (tblnext "LAYER"))
  )
  (reverse snap)
)

(defun sds:layst-apply (snap / curLay item name col62 flg70 layEnt ed cur70 new70 cnt)
  (setq curLay (strcase (getvar "CLAYER"))
        cnt 0
  )
  (foreach item snap
    (setq name (car item)
          col62 (cadr item)
          flg70 (caddr item)
          layEnt (tblobjname "LAYER" name)
    )
    (if layEnt
      (progn
        (if (and (= (strcase name) curLay) (> (logand flg70 1) 0))
          (setq flg70 (logand flg70 (~ 1)))
        )
        (setq ed (entget layEnt)
              cur70 (if (cdr (assoc 70 ed)) (cdr (assoc 70 ed)) 0)
              new70 (logior (logand cur70 (~ 5)) (logand flg70 5))
              ed (sds:layst-set-dxf ed 62 col62)
              ed (sds:layst-set-dxf ed 70 new70)
        )
        (if (entmod ed)
          (setq cnt (1+ cnt))
        )
      )
    )
  )
  cnt
)

(defun C:SDSLAYSTATE (/ *error* old-ce sds-undo-doc undo-on kw cnt)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSLAYSTATE error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (initget "Save Restore")
  (setq kw (getkword "\nLayer state mode [Save/Restore] <Save>: "))
  (if (null kw) (setq kw "Save"))

  (cond
    ((= kw "Save")
      (setq *sds-laystate-snap* (sds:layst-capture))
      (princ (strcat "\nSDSLAYSTATE: Saved snapshot of "
                     (itoa (length *sds-laystate-snap*)) " layer(s)."))
    )
    ((= kw "Restore")
      (if (null *sds-laystate-snap*)
        (princ "\nSDSLAYSTATE: No saved layer state snapshot found. Run Save first.")
        (progn
          (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-on T)
          (setq cnt (sds:layst-apply *sds-laystate-snap*))
          (princ (strcat "\nSDSLAYSTATE: Restored " (itoa cnt) " layer(s)."))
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
