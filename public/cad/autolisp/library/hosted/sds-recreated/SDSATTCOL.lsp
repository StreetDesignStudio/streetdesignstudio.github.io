; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R034
; Command : C:SDSATTCOL
; Title   : Set color of attributes in selected blocks
; Usage   : Select INSERT entities and enter an ACI color integer
;           (1..255 or 256 ByLayer, default 1) to update DXF group 62
;           on all unlocked ATTRIB subentities and refresh parent blocks.
(vl-load-com)

(defun sds:attcol-layer-locked-p (lay / tbl flags)
  (if (and lay
           (= (type lay) 'STR)
           (setq tbl (tblsearch "LAYER" lay))
           (setq flags (cdr (assoc 70 tbl))))
    (= 4 (logand 4 flags))
    nil
  )
)

(defun sds:attcol-set-dxf (edata code val)
  (if (assoc code edata)
    (subst (cons code val) (assoc code edata) edata)
    (append edata (list (cons code val)))
  )
)

(defun C:SDSATTCOL ( / *error* old-cmdecho undo-flag ss rawAci aci i ent
                       edata lay sub subData subType subLay insChanged
                       attCnt blkCnt skipped sds-undo-doc)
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

  (princ "\nSelect attributed block insertions: ")
  (setq ss (ssget '((0 . "INSERT"))))

  (if (and ss (> (sslength ss) 0))
    (progn
      (setq rawAci (getint "\nAttribute ACI color (1-255, or 256 for ByLayer) <1>: "))
      (if (null rawAci)
        (setq aci 1)
        (setq aci rawAci)
      )
      (if (< aci 1)
        (setq aci 1)
      )
      (if (> aci 256)
        (setq aci 256)
      )

      (vla-StartUndoMark sds-undo-doc)
      (setq undo-flag T
            i         0
            attCnt    0
            blkCnt    0
            skipped   0)

      (while (< i (sslength ss))
        (setq ent   (ssname ss i)
              edata (entget ent)
              lay   (cdr (assoc 8 edata)))
        (if (sds:attcol-layer-locked-p lay)
          (setq skipped (1+ skipped))
          (if (= 1 (cond ((cdr (assoc 66 edata))) (0)))
            (progn
              (setq sub        (entnext ent)
                    insChanged nil)
              (while (and sub
                          (setq subData (entget sub))
                          (/= (setq subType (cdr (assoc 0 subData))) "SEQEND"))
                (if (= subType "ATTRIB")
                  (progn
                    (setq subLay (cdr (assoc 8 subData)))
                    (if (sds:attcol-layer-locked-p subLay)
                      (setq skipped (1+ skipped))
                      (if (entmod (sds:attcol-set-dxf subData 62 aci))
                        (setq attCnt     (1+ attCnt)
                              insChanged T)
                      )
                    )
                  )
                )
                (setq sub (entnext sub))
              )
              (if insChanged
                (progn
                  (entupd ent)
                  (setq blkCnt (1+ blkCnt))
                )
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

      (princ (strcat "\nSet ACI " (itoa aci) " on " (itoa attCnt)
                     " attribute(s) across " (itoa blkCnt) " block(s)."))
      (if (> skipped 0)
        (princ (strcat " Skipped " (itoa skipped) " on locked layer(s)."))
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
