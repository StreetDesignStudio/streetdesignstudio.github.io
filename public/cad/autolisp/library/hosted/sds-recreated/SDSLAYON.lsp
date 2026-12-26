; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R042
; Command : SDSLAYON (C:SDSLAYON)
; Title   : Turn on all drawing layers
; Usage   : Run SDSLAYON to turn on every layer currently turned off.
(vl-load-com)

(defun sds:layon-collect-table-names (tbl / rec names nm)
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

(defun C:SDSLAYON ( / *error* old-cmdecho undo-flag lay-names lay lyr-ent
                      lyr-data col-pair col cnt sds-undo-doc)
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
        lay-names (sds:layon-collect-table-names "LAYER")
  )

  (foreach lay lay-names
    (if (and (setq lyr-ent (tblobjname "LAYER" lay))
             (setq lyr-data (entget lyr-ent))
             (setq col-pair (assoc 62 lyr-data))
             (< (setq col (cdr col-pair)) 0))
      (progn
        (if (not undo-flag)
          (progn
            (vla-StartUndoMark sds-undo-doc)
            (setq undo-flag T)
          )
        )
        (entmod (subst (cons 62 (abs col)) col-pair lyr-data))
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

  (princ (strcat "\n" (itoa cnt) " layer(s) turned on."))
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
