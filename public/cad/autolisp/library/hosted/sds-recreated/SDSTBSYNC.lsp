;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSTBSYNC — Batch update a title block attribute tag across every layout tab
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:tbsync-locked-p (layName / tbl flg)
  (setq tbl (tblsearch "LAYER" layName))
  (if tbl
    (progn
      (setq flg (cdr (assoc 70 tbl)))
      (and flg (= 4 (logand flg 4)))
    )
    nil
  )
)

(defun sds:tbsync-block-name (ent ed / raw obj eff)
  (setq raw (if (assoc 2 ed) (cdr (assoc 2 ed)) ""))
  (if (and (= (type raw) 'STR) (> (strlen raw) 0) (= (substr raw 1 1) "*"))
    (progn
      (setq obj (vlax-ename->vla-object ent))
      (if (and obj (vlax-property-available-p obj 'EffectiveName))
        (setq eff (vl-catch-all-apply 'vla-get-EffectiveName (list obj)))
      )
      (if (and eff (not (vl-catch-all-error-p eff)) (= (type eff) 'STR))
        eff
        raw
      )
    )
    raw
  )
)

(defun sds:tbsync-update-attribs (insEnt uTag newVal / sub subEd subType changed)
  (setq changed nil)
  (setq sub (entnext insEnt))
  (while (and sub
              (setq subEd (entget sub))
              (setq subType (if (assoc 0 subEd) (cdr (assoc 0 subEd)) ""))
              (/= subType "SEQEND"))
    (if (and (= subType "ATTRIB")
             (not (sds:tbsync-locked-p (if (assoc 8 subEd) (cdr (assoc 8 subEd)) "")))
             (= (strcase (if (assoc 2 subEd) (cdr (assoc 2 subEd)) "")) uTag))
      (if (entmod (subst (cons 1 newVal) (assoc 1 subEd) subEd))
        (setq changed T)
      )
    )
    (setq sub (entnext sub))
  )
  (if changed (entupd insEnt))
  changed
)

(defun C:SDSTBSYNC ( / *error* old-ce sds-undo-doc undo-on
                       rawBlk rawTag blkName tagName newVal uBlk uTag
                       lay obj layTab ent ed tabTmp tabName layName blkCnt)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSTBSYNC error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (setq rawBlk (getstring T "\nTitle block name: "))
  (setq blkName (if (= (type rawBlk) 'STR) (vl-string-trim " \t" rawBlk) ""))
  (if (= blkName "")
    (princ "\nSDSTBSYNC: Title block name cannot be blank.")
    (progn
      (setq rawTag (getstring T "\nAttribute tag name: "))
      (setq tagName (if (= (type rawTag) 'STR) (vl-string-trim " \t" rawTag) ""))
      (if (= tagName "")
        (princ "\nSDSTBSYNC: Attribute tag name cannot be blank.")
        (progn
          (setq newVal (getstring T "\nNew attribute value: "))
          (if (not (= (type newVal) 'STR)) (setq newVal ""))
          (setq uBlk (strcase blkName))
          (setq uTag (strcase tagName))
          (setq blkCnt 0)

          (vlax-for lay (vla-get-Layouts sds-undo-doc)
            (setq layTab (vla-get-Name lay))
            (if (/= (strcase layTab) "MODEL")
              (vlax-for obj (vla-get-Block lay)
                (setq ent (vlax-vla-object->ename obj))
                (setq ed (if ent (entget ent) nil))
                (if (and ed (= (cdr (assoc 0 ed)) "INSERT"))
                  (progn
                    (setq tabTmp (cdr (assoc 410 ed)))
                    (setq tabName (if tabTmp tabTmp layTab))
                    (setq layName (if (assoc 8 ed) (cdr (assoc 8 ed)) ""))
                    (if (and (/= (strcase tabName) "MODEL")
                             (not (sds:tbsync-locked-p layName))
                             (= (strcase (sds:tbsync-block-name ent ed)) uBlk)
                             (= 1 (if (assoc 66 ed) (cdr (assoc 66 ed)) 0)))
                      (if (sds:tbsync-update-attribs ent uTag newVal)
                        (setq blkCnt (1+ blkCnt))
                      )
                    )
                  )
                )
              )
            )
          )

          (princ (strcat "\nSDSTBSYNC: Updated " (itoa blkCnt)
                         " title block(s) across Paper Space layouts."))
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
