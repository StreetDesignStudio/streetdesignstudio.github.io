; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R013
; Command : C:SDSDIMOV
; Title   : Reset dimension text overrides
; Usage   : Run SDSDIMOV and select DIMENSION entities to clear non-empty
;           manual text overrides (DXF group 1) on unlocked layers.
(vl-load-com)

(defun sds:dimov-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun C:SDSDIMOV ( / *error* old-cmdecho undo-flag ss i n ent edata lay
                      g1 new-edata clear-cnt lock-cnt sds-undo-doc)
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
      (princ (strcat "\nSDSDIMOV error: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO"))
  (if old-cmdecho (setvar "CMDECHO" 0))
  (setq undo-flag nil
        clear-cnt 0
        lock-cnt  0
  )

  (princ "\nSelect dimensions to reset text overrides: ")
  (setq ss (ssget '((0 . "DIMENSION"))))
  (if (null ss)
    (princ "\nNo dimensions selected.")
    (progn
      (setq i 0
            n (sslength ss)
      )
      (while (< i n)
        (setq ent   (ssname ss i)
              edata (entget ent)
              lay   (cdr (assoc 8 edata))
        )
        (if (sds:dimov-layer-locked-p lay)
          (setq lock-cnt (+ lock-cnt 1))
          (progn
            (setq g1 (assoc 1 edata))
            (if (and g1 (= (type (cdr g1)) 'STR) (/= (cdr g1) ""))
              (progn
                (setq new-edata (subst (cons 1 "") g1 edata))
                (if (not undo-flag)
                  (progn
                    (vla-StartUndoMark sds-undo-doc)
                    (setq undo-flag T)
                  )
                )
                (if (entmod new-edata)
                  (progn
                    (entupd ent)
                    (setq clear-cnt (+ clear-cnt 1))
                  )
                )
              )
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
      (princ (strcat "\nCleared " (itoa clear-cnt) " dimension text override(s)."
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
