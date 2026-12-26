;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSLAYMRG — Merge source layer(s) into a target layer across model space and blocks
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:laymrg-locked-p (layName / tbl flg)
  (setq tbl (if layName (tblsearch "LAYER" layName) nil))
  (if tbl
    (progn
      (setq flg (cdr (assoc 70 tbl)))
      (if flg (> (logand flg 4) 0) nil)
    )
    nil
  )
)

(defun sds:laymrg-retag (en srcUpper tgtLayer / ed lay)
  (setq ed (entget en)
        lay (cdr (assoc 8 ed))
  )
  (if (and lay
           (member (strcase lay) srcUpper)
           (not (sds:laymrg-locked-p lay)))
    (if (entmod (subst (cons 8 tgtLayer) (assoc 8 ed) ed)) 1 0)
    0
  )
)

(defun sds:laymrg-walk-blocks (srcUpper tgtLayer / bdef bname bflags ben moved)
  (setq moved 0
        bdef (tblnext "BLOCK" T)
  )
  (while bdef
    (setq bname (cdr (assoc 2 bdef))
          bflags (if (cdr (assoc 70 bdef)) (cdr (assoc 70 bdef)) 0)
    )
    (if (and bname
             (= (logand bflags 4) 0)
             (= (logand bflags 8) 0)
             (not (wcmatch bname "*|*"))
             (not (wcmatch (strcase bname) "`*MODEL_SPACE,`*PAPER_SPACE*")))
      (progn
        (setq ben (cdr (assoc -2 bdef)))
        (while ben
          (setq moved (+ moved (sds:laymrg-retag ben srcUpper tgtLayer)))
          (setq ben (entnext ben))
        )
      )
    )
    (setq bdef (tblnext "BLOCK"))
  )
  moved
)

(defun C:SDSLAYMRG (/ *error* old-ce sds-undo-doc undo-on ss tgtPick tgtLayer tgtUp
                      idx len en lay layUp srcUpper moved)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSLAYMRG error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (princ "\nSelect sample object(s) on source layer(s) to merge: ")
  (setq ss (ssget))
  (cond
    ((null ss)
      (princ "\nNo source objects selected.")
    )
    (T
      (setq tgtPick (entsel "\nSelect one sample object on target layer: "))
      (cond
        ((null tgtPick)
          (princ "\nNo target object selected.")
        )
        (T
          (setq tgtLayer (cdr (assoc 8 (entget (car tgtPick))))
                tgtUp (strcase tgtLayer)
          )
          (if (sds:laymrg-locked-p tgtLayer)
            (princ (strcat "\nTarget layer \"" tgtLayer "\" is locked."))
            (progn
              (setq idx 0
                    len (sslength ss)
                    srcUpper nil
              )
              (while (< idx len)
                (setq en (ssname ss idx)
                      lay (cdr (assoc 8 (entget en)))
                      layUp (if lay (strcase lay) "")
                )
                (if (and (/= layUp "")
                         (/= layUp "0")
                         (/= layUp tgtUp)
                         (not (sds:laymrg-locked-p lay))
                         (not (member layUp srcUpper)))
                  (setq srcUpper (cons layUp srcUpper))
                )
                (setq idx (1+ idx))
              )
              (if (null srcUpper)
                (princ "\nNo eligible unlocked source layers differ from target layer.")
                (progn
                  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
                  (vla-StartUndoMark sds-undo-doc)
                  (setq undo-on T
                        moved 0
                        en (entnext)
                  )
                  (while en
                    (setq moved (+ moved (sds:laymrg-retag en srcUpper tgtLayer)))
                    (setq en (entnext en))
                  )
                  (setq moved (+ moved (sds:laymrg-walk-blocks srcUpper tgtLayer)))
                  (princ (strcat "\nSDSLAYMRG: Moved " (itoa moved)
                                 " entity(ies) to layer \"" tgtLayer "\"."))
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
