; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R009
; Command : C:SDSPLCLS
; Title   : Close open lightweight polylines
; Usage   : Run SDSPLCLS and select LWPOLYLINE entities to set the closed
;           flag (DXF 70 bit 1) on open unlocked polylines with >= 3 vertices.
(vl-load-com)

(defun sds:plcls-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun sds:plcls-vertex-count (edata / g90 cnt pair)
  (if (setq g90 (assoc 90 edata))
    (cdr g90)
    (progn
      (setq cnt 0)
      (foreach pair edata
        (if (= (car pair) 10)
          (setq cnt (+ cnt 1))
        )
      )
      cnt
    )
  )
)

(defun C:SDSPLCLS ( / *error* old-cmdecho undo-flag ss i n ent edata lay
                      vcnt g70 flg new-edata closed-cnt lock-cnt sds-undo-doc)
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
      (princ (strcat "\nSDSPLCLS error: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO"))
  (if old-cmdecho (setvar "CMDECHO" 0))
  (setq undo-flag  nil
        closed-cnt 0
        lock-cnt   0
  )

  (princ "\nSelect lightweight polylines to close: ")
  (setq ss (ssget '((0 . "LWPOLYLINE"))))
  (if (null ss)
    (princ "\nNo lightweight polylines selected.")
    (progn
      (setq i 0
            n (sslength ss)
      )
      (while (< i n)
        (setq ent   (ssname ss i)
              edata (entget ent)
              lay   (cdr (assoc 8 edata))
        )
        (if (sds:plcls-layer-locked-p lay)
          (setq lock-cnt (+ lock-cnt 1))
          (progn
            (setq vcnt (sds:plcls-vertex-count edata)
                  g70  (assoc 70 edata)
                  flg  (if g70 (cdr g70) 0)
            )
            (if (and (>= vcnt 3) (= 0 (logand flg 1)))
              (progn
                (if g70
                  (setq new-edata (subst (cons 70 (logior flg 1)) g70 edata))
                  (setq new-edata (append edata (list (cons 70 (logior flg 1)))))
                )
                (if (not undo-flag)
                  (progn
                    (vla-StartUndoMark sds-undo-doc)
                    (setq undo-flag T)
                  )
                )
                (if (entmod new-edata)
                  (setq closed-cnt (+ closed-cnt 1))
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
      (princ (strcat "\nClosed " (itoa closed-cnt) " polyline(s)."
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
