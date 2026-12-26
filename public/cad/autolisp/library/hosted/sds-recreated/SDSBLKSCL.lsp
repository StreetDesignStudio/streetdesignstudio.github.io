; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R037
; Command : C:SDSBLKSCL
; Title   : Set uniform scale on selected blocks
; Usage   : Select INSERT entities and enter a positive uniform scale
;           factor (default 1.0) to update DXF 41, 42, and 43 on all
;           unlocked block insertions.
(vl-load-com)

(defun sds:blkscl-layer-locked-p (lay / tbl flags)
  (if (and lay
           (= (type lay) 'STR)
           (setq tbl (tblsearch "LAYER" lay))
           (setq flags (cdr (assoc 70 tbl))))
    (= 4 (logand 4 flags))
    nil
  )
)

(defun sds:blkscl-set-dxf (edata code val)
  (if (assoc code edata)
    (subst (cons code val) (assoc code edata) edata)
    (append edata (list (cons code val)))
  )
)

(defun C:SDSBLKSCL ( / *error* old-cmdecho undo-flag ss scl i ent edata
                       lay cnt skipped sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho
      (setvar "CMDECHO" old-cmdecho)
    )
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and msg
             (/= msg "")
             (not (member (strcase msg)
                          '("FUNCTION CANCELLED" "QUIT / EXIT ABORT" "CONSOLE BREAK"))))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        undo-flag   nil)
  (setvar "CMDECHO" 0)

  (princ "\nSelect block insertions to scale: ")
  (setq ss (ssget '((0 . "INSERT"))))

  (if (and ss (> (sslength ss) 0))
    (progn
      (setq scl (getreal "\nUniform scale factor <1.0>: "))
      (if (null scl)
        (setq scl 1.0)
        (setq scl (float scl))
      )
      (if (<= scl 0.0)
        (princ "\nScale factor must be greater than zero. No changes made.")
        (progn
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-flag T
                i         0
                cnt       0
                skipped   0)

          (while (< i (sslength ss))
            (setq ent   (ssname ss i)
                  edata (entget ent)
                  lay   (cdr (assoc 8 edata)))
            (if (sds:blkscl-layer-locked-p lay)
              (setq skipped (1+ skipped))
              (progn
                (setq edata (sds:blkscl-set-dxf edata 41 scl))
                (setq edata (sds:blkscl-set-dxf edata 42 scl))
                (setq edata (sds:blkscl-set-dxf edata 43 scl))
                (if (entmod edata)
                  (progn
                    (if (= 1 (cond ((cdr (assoc 66 edata))) (0)))
                      (entupd ent)
                    )
                    (setq cnt (1+ cnt))
                  )
                )
              )
            )
            (setq i (1+ i))
          )

          (if undo-flag
            (progn
              (setq undo-flag nil)
              (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
            )
          )

          (princ (strcat "\nSet uniform scale " (rtos scl 2 4) " on "
                         (itoa cnt) " block(s)."))
          (if (> skipped 0)
            (princ (strcat " Skipped " (itoa skipped) " on locked layer(s)."))
          )
        )
      )
    )
    (princ "\nNo block insertions selected.")
  )

  (if old-cmdecho
    (setvar "CMDECHO" old-cmdecho)
  )
  (princ)
)

(princ)
