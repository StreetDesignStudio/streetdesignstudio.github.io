; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R056
; Command : SDSSELTYP (C:SDSSELTYP)
; Title   : Select all objects matching picked type
; Usage   : Run SDSSELTYP and pick an object to select and highlight all entities of that DXF type in the current space.
(vl-load-com)

(defun C:SDSSELTYP ( / *error* old-cmdecho undo-flag sel ent ed etype ss sds-undo-doc)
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

  (setq sel (entsel "\nSelect object of target type: "))
  (cond
    ((not sel)
      (princ "\nNo object selected.")
      (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    )
    (T
      (setq ent   (car sel)
            ed    (entget ent)
            etype (cdr (assoc 0 ed))
      )
      (if (= (type etype) 'STR)
        (progn
          (setq ss (ssget "_X" (list (cons 0 etype) (cons 410 (getvar "CTAB")))))
          (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
          (if ss
            (progn
              (sssetfirst nil ss)
              (princ (strcat "\nSelected " (itoa (sslength ss)) " " etype " object(s) in current tab."))
            )
            (princ (strcat "\nNo " etype " objects found in current tab."))
          )
        )
        (progn
          (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
          (princ "\nUnable to determine object type.")
        )
      )
    )
  )

  (princ)
)

(princ)
