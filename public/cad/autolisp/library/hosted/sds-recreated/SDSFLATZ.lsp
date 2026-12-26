; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R001
; Command : C:SDSFLATZ
; Title   : Flatten 3D coordinates to Z = 0
; Usage   : Run SDSFLATZ and select unlocked entities to project their Z
;           coordinates (DXF 10, 11, 12, 13) and elevation (DXF 38) to 0.0.
(vl-load-com)

(defun sds:flatz-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun sds:flatz-pair (pair / code val)
  (setq code (car pair)
        val  (cdr pair)
  )
  (cond
    ((and (member code '(10 11 12 13))
          (listp val)
          (>= (length val) 3))
      (list code (float (car val)) (float (cadr val)) 0.0)
    )
    ((= code 38)
      (cons 38 0.0)
    )
    (T pair)
  )
)

(defun C:SDSFLATZ ( / *error* old-cmdecho undo-flag ss i n ent edata lay
                      new-edata flat-cnt lock-cnt sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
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
      (princ (strcat "\nSDSFLATZ error: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO"))
  (if old-cmdecho (setvar "CMDECHO" 0))
  (setq undo-flag nil
        flat-cnt  0
        lock-cnt  0
  )

  (princ "\nSelect entities to flatten to Z = 0: ")
  (setq ss (ssget))
  (if (null ss)
    (princ "\nNo entities selected.")
    (progn
      (setq i 0
            n (sslength ss)
      )
      (while (< i n)
        (setq ent   (ssname ss i)
              edata (entget ent)
              lay   (cdr (assoc 8 edata))
        )
        (if (sds:flatz-layer-locked-p lay)
          (setq lock-cnt (+ lock-cnt 1))
          (progn
            (setq new-edata (mapcar 'sds:flatz-pair edata))
            (if (not undo-flag)
              (progn
                (vla-StartUndoMark sds-undo-doc)
                (setq undo-flag T)
              )
            )
            (if (entmod new-edata)
              (setq flat-cnt (+ flat-cnt 1))
            )
          )
        )
        (setq i (+ i 1))
      )
      (if undo-flag
        (progn
          (setq undo-flag nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        )
      )
      (princ (strcat "\nFlattened " (itoa flat-cnt) " entity(ies) to Z = 0."
                     (if (> lock-cnt 0)
                       (strcat " Skipped " (itoa lock-cnt) " on locked layer(s).")
                       ""
                     )))
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
