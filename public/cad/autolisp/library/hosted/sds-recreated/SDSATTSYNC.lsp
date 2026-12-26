; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R040
; Command : C:SDSATTSYNC
; Title   : Batch update attribute value by tag
; Usage   : Select INSERT entities, enter an attribute tag name (case-
;           insensitive match) and a new value string to update all
;           matching unlocked ATTRIB subentities and refresh blocks.
(vl-load-com)

(defun sds:attsync-layer-locked-p (lay / tbl flags)
  (if (and lay
           (= (type lay) 'STR)
           (setq tbl (tblsearch "LAYER" lay))
           (setq flags (cdr (assoc 70 tbl))))
    (= 4 (logand 4 flags))
    nil
  )
)

(defun sds:attsync-set-dxf (edata code val)
  (if (assoc code edata)
    (subst (cons code val) (assoc code edata) edata)
    (append edata (list (cons code val)))
  )
)

(defun C:SDSATTSYNC ( / *error* old-cmdecho undo-flag ss targetTag
                        targetUpper newVal i ent edata lay sub subData
                        subType subLay tag insChanged attCnt blkCnt skipped sds-undo-doc)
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
      (setq targetTag (getstring T "\nAttribute tag name: "))
      (if (or (null targetTag) (= targetTag ""))
        (princ "\nAttribute tag name is empty. No changes made.")
        (progn
          (setq newVal (getstring T "\nNew attribute value: "))
          (if (null newVal)
            (princ "\nCancelled. No changes made.")
            (progn
              (setq targetUpper (strcase targetTag))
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
                (if (sds:attsync-layer-locked-p lay)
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
                            (setq tag (cdr (assoc 2 subData)))
                            (if (and tag (= (strcase tag) targetUpper))
                              (progn
                                (setq subLay (cdr (assoc 8 subData)))
                                (if (sds:attsync-layer-locked-p subLay)
                                  (setq skipped (1+ skipped))
                                  (if (entmod (sds:attsync-set-dxf subData 1 newVal))
                                    (setq attCnt     (1+ attCnt)
                                          insChanged T)
                                  )
                                )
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

              (princ (strcat "\nUpdated " (itoa attCnt) " attribute(s) matching \""
                             targetTag "\" across " (itoa blkCnt) " block(s)."))
              (if (> skipped 0)
                (princ (strcat " Skipped " (itoa skipped) " on locked layer(s)."))
              )
            )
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
