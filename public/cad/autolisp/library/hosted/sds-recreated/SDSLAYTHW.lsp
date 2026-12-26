; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R044
; Command : SDSLAYTHW (C:SDSLAYTHW)
; Title   : Thaw all frozen layers
; Usage   : Run SDSLAYTHW to thaw every frozen layer in the drawing.
(vl-load-com)

(defun sds:laythw-collect-table-names (tbl / rec names nm)
  (setq rec (tblnext tbl T))
  (while rec
    (setq nm (cdr (assoc 2 rec)))
    (if (= (type nm) 'STR)
      (setq names (cons nm names))
    )
    (setq rec (tblnext tbl))
  )
  (reverse names)
)

(defun C:SDSLAYTHW ( / *error* old-cmdecho undo-flag lay-names lay lyr-ent
                       lyr-data flg-pair flg new-flg cnt sds-undo-doc)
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

  (setq old-cmdecho (getvar "CMDECHO"))
  (if old-cmdecho (setvar "CMDECHO" 0))
  (setq undo-flag nil
        cnt       0
        lay-names (sds:laythw-collect-table-names "LAYER")
  )

  (foreach lay lay-names
    (if (and (setq lyr-ent (tblobjname "LAYER" lay))
             (setq lyr-data (entget lyr-ent))
             (setq flg-pair (assoc 70 lyr-data))
             (/= 0 (logand (setq flg (cdr flg-pair)) 1)))
      (progn
        (if (not undo-flag)
          (progn
            (vla-StartUndoMark sds-undo-doc)
            (setq undo-flag T)
          )
        )
        (setq new-flg (logand flg (~ 1)))
        (entmod (subst (cons 70 new-flg) flg-pair lyr-data))
        (setq cnt (1+ cnt))
      )
    )
  )

  (if undo-flag
    (progn
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-flag nil)
    )
  )

  (princ (strcat "\n" (itoa cnt) " layer(s) thawed."))
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
