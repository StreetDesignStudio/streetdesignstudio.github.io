; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R057
; Command : SDSBYLAY (C:SDSBYLAY)
; Title   : Set color and linetype of selection to ByLayer
; Usage   : Run SDSBYLAY and select objects to reset color (DXF 62) and linetype (DXF 6) to ByLayer.
(vl-load-com)

(defun sds:bylay-layer-locked-p (lay / rec)
  (and (= (type lay) 'STR)
       (setq rec (tblsearch "LAYER" lay))
       (assoc 70 rec)
       (= 4 (logand 4 (cdr (assoc 70 rec))))
  )
)

(defun sds:bylay-strip-codes (ed codes / out pair)
  (setq out nil)
  (foreach pair ed
    (if (not (member (car pair) codes))
      (setq out (cons pair out))
    )
  )
  (reverse out)
)

(defun C:SDSBYLAY ( / *error* old-cmdecho undo-flag ss i ent ed lay
                      col-pair lt-pair cnt skip-cnt sds-undo-doc)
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
        cnt         0
        skip-cnt    0
  )
  (if old-cmdecho (setvar "CMDECHO" 0))

  (princ "\nSelect objects to set color and linetype to ByLayer: ")
  (setq ss (ssget))
  (cond
    ((or (not ss) (= (sslength ss) 0))
      (princ "\nNo objects selected.")
    )
    (T
      (setq i 0)
      (while (< i (sslength ss))
        (setq ent (ssname ss i)
              ed  (entget ent)
              lay (cdr (assoc 8 ed))
        )
        (if (sds:bylay-layer-locked-p lay)
          (setq skip-cnt (1+ skip-cnt))
          (progn
            (if (not undo-flag)
              (progn
                (vla-StartUndoMark sds-undo-doc)
                (setq undo-flag T)
              )
            )
            ; Remove true-color / color-book overrides if present
            (setq ed (sds:bylay-strip-codes ed '(420 430)))
            (setq col-pair (assoc 62 ed))
            (if col-pair
              (setq ed (subst (cons 62 256) col-pair ed))
              (setq ed (append ed (list (cons 62 256))))
            )
            (setq lt-pair (assoc 6 ed))
            (if lt-pair
              (setq ed (subst (cons 6 "BYLAYER") lt-pair ed))
              (setq ed (append ed (list (cons 6 "BYLAYER"))))
            )
            (if (entmod ed)
              (setq cnt (1+ cnt))
            )
          )
        )
        (setq i (1+ i))
      )

      (if undo-flag
        (progn
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (setq undo-flag nil)
        )
      )

      (if (> skip-cnt 0)
        (princ
          (strcat "\n" (itoa cnt) " object(s) set to ByLayer (" (itoa skip-cnt) " skipped on locked layers).")
        )
        (princ (strcat "\n" (itoa cnt) " object(s) set to ByLayer."))
      )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
