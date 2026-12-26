;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSLAYMATCH — Match selected objects cleanly onto the layer of a picked target object
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:laymat-locked-p (layName / tbl flg)
  (setq tbl (if layName (tblsearch "LAYER" layName) nil))
  (if tbl
    (progn
      (setq flg (cdr (assoc 70 tbl)))
      (if flg (> (logand flg 4) 0) nil)
    )
    nil
  )
)

(defun C:SDSLAYMATCH (/ *error* old-ce sds-undo-doc undo-on ss tgtPick tgtLayer
                        idx len en ed srcLayer moved skipped)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSLAYMATCH error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (princ "\nSelect objects to move onto target layer: ")
  (setq ss (ssget))
  (cond
    ((null ss)
      (princ "\nNo objects selected.")
    )
    (T
      (setq tgtPick (entsel "\nSelect sample object on target layer: "))
      (cond
        ((null tgtPick)
          (princ "\nNo target object selected.")
        )
        (T
          (setq tgtLayer (cdr (assoc 8 (entget (car tgtPick)))))
          (if (sds:laymat-locked-p tgtLayer)
            (princ (strcat "\nTarget layer \"" tgtLayer "\" is locked."))
            (progn
              (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
              (vla-StartUndoMark sds-undo-doc)
              (setq undo-on T
                    idx 0
                    len (sslength ss)
                    moved 0
                    skipped 0
              )
              (while (< idx len)
                (setq en (ssname ss idx)
                      ed (entget en)
                      srcLayer (cdr (assoc 8 ed))
                )
                (if (sds:laymat-locked-p srcLayer)
                  (setq skipped (1+ skipped))
                  (if (entmod (subst (cons 8 tgtLayer) (assoc 8 ed) ed))
                    (setq moved (1+ moved))
                  )
                )
                (setq idx (1+ idx))
              )
              (princ (strcat "\nSDSLAYMATCH: Moved " (itoa moved)
                             " object(s) to layer \"" tgtLayer "\""
                             (if (> skipped 0)
                               (strcat " (" (itoa skipped) " skipped on locked layer(s)).")
                               "."
                             )
                     )
              )
            )
          )
        )
      )
    )
  )

  (if old-ce (setvar "CMDECHO" old-ce))
  (if (and undo-on sds-undo-doc)
    (progn
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-on nil)
    )
  )
  (princ)
)

(princ)
