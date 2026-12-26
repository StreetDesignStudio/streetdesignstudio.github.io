; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R038
; Command : C:SDSBLKROT
; Title   : Rotate selected blocks about own insertion point
; Usage   : Select INSERT entities and enter a rotation angle (radians via
;           getangle) to update DXF group 50 on each unlocked block while
;           preserving insertion point and scale factors.
(vl-load-com)

(defun sds:blkrot-layer-locked-p (lay / tbl flags)
  (if (and lay
           (= (type lay) 'STR)
           (setq tbl (tblsearch "LAYER" lay))
           (setq flags (cdr (assoc 70 tbl))))
    (= 4 (logand 4 flags))
    nil
  )
)

(defun sds:blkrot-set-dxf (edata code val)
  (if (assoc code edata)
    (subst (cons code val) (assoc code edata) edata)
    (append edata (list (cons code val)))
  )
)

(defun sds:blkrot-norm-ang (a / two-pi)
  (setq two-pi (* 2.0 pi))
  (while (< a 0.0) (setq a (+ a two-pi)))
  (while (>= a two-pi) (setq a (- a two-pi)))
  a
)

(defun C:SDSBLKROT ( / *error* old-cmdecho undo-flag ss ang ucsRot i ent edata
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

  (princ "\nSelect block insertions to rotate: ")
  (setq ss (ssget '((0 . "INSERT"))))

  (if (and ss (> (sslength ss) 0))
    (progn
      (setq ang (getangle "\nRotation angle: "))
      (if (null ang)
        (princ "\nNo rotation angle specified. No changes made.")
        (progn
          (setq ucsRot (angle '(0.0 0.0 0.0) (trans '(1.0 0.0 0.0) 1 0 T))
                ang    (sds:blkrot-norm-ang (+ (float ang) ucsRot)))
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-flag T
                i         0
                cnt       0
                skipped   0)

          (while (< i (sslength ss))
            (setq ent   (ssname ss i)
                  edata (entget ent)
                  lay   (cdr (assoc 8 edata)))
            (if (sds:blkrot-layer-locked-p lay)
              (setq skipped (1+ skipped))
              (if (entmod (sds:blkrot-set-dxf edata 50 ang))
                (progn
                  (if (= 1 (cond ((cdr (assoc 66 edata))) (0)))
                    (entupd ent)
                  )
                  (setq cnt (1+ cnt))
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

          (princ (strcat "\nUpdated rotation on " (itoa cnt) " block(s)."))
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
