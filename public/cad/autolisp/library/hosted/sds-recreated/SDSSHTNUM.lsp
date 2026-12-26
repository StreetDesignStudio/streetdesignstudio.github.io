;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSSHTNUM — Auto-populate SHEET X OF Y attributes across every layout title block
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:shtnum-locked-p (layName / tbl flg)
  (setq tbl (tblsearch "LAYER" layName))
  (if tbl
    (progn
      (setq flg (cdr (assoc 70 tbl)))
      (and flg (= 4 (logand flg 4)))
    )
    nil
  )
)

(defun sds:shtnum-str-default (raw fallback / clean)
  (if (and (= (type raw) 'STR)
           (> (strlen (setq clean (vl-string-trim " \t" raw))) 0))
    clean
    fallback
  )
)

(defun sds:shtnum-block-name (ent ed / raw obj eff)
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

(defun sds:shtnum-layout-map (doc / lay raw sorted idx mapping item)
  (setq raw nil)
  (vlax-for lay (vla-get-Layouts doc)
    (if (/= (strcase (vla-get-Name lay)) "MODEL")
      (setq raw (cons (cons (vla-get-TabOrder lay) (strcase (vla-get-Name lay))) raw))
    )
  )
  (setq sorted (if raw (vl-sort raw '(lambda (a b) (< (car a) (car b)))) nil))
  (setq idx 1)
  (setq mapping nil)
  (foreach item sorted
    (setq mapping (cons (cons (cdr item) idx) mapping))
    (setq idx (1+ idx))
  )
  (reverse mapping)
)

(defun sds:shtnum-apply-attribs (insEnt uNumTag uTotTag numStr totStr
                                 / sub subEd subType tag changed)
  (setq changed nil)
  (setq sub (entnext insEnt))
  (while (and sub
              (setq subEd (entget sub))
              (setq subType (if (assoc 0 subEd) (cdr (assoc 0 subEd)) ""))
              (/= subType "SEQEND"))
    (if (and (= subType "ATTRIB")
             (not (sds:shtnum-locked-p (if (assoc 8 subEd) (cdr (assoc 8 subEd)) ""))))
      (progn
        (setq tag (strcase (if (assoc 2 subEd) (cdr (assoc 2 subEd)) "")))
        (cond
          ((= tag uNumTag)
            (if (entmod (subst (cons 1 numStr) (assoc 1 subEd) subEd))
              (setq changed T)
            )
          )
          ((= tag uTotTag)
            (if (entmod (subst (cons 1 totStr) (assoc 1 subEd) subEd))
              (setq changed T)
            )
          )
        )
      )
    )
    (setq sub (entnext sub))
  )
  (if changed (entupd insEnt))
  changed
)

(defun C:SDSSHTNUM ( / *error* old-ce sds-undo-doc undo-on
                       rawBlk blkName numTag totTag uBlk uNumTag uTotTag
                       layMap totalCnt totStr lay obj layTab ent ed tabTmp tabName
                       mapEntry layName blkCnt)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSSHTNUM error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (setq layMap (sds:shtnum-layout-map sds-undo-doc))
  (if (null layMap)
    (princ "\nSDSSHTNUM: No Paper Space layouts found.")
    (progn
      (setq rawBlk (getstring T "\nTitle block name: "))
      (setq blkName (if (= (type rawBlk) 'STR) (vl-string-trim " \t" rawBlk) ""))
      (if (= blkName "")
        (princ "\nSDSSHTNUM: Title block name cannot be blank.")
        (progn
          (setq numTag (sds:shtnum-str-default
                         (getstring T "\nSheet-number attribute tag <SHEET_NO>: ")
                         "SHEET_NO"))
          (setq totTag (sds:shtnum-str-default
                         (getstring T "\nTotal-sheets attribute tag <TOTAL_SHEETS>: ")
                         "TOTAL_SHEETS"))
          (setq uBlk (strcase blkName))
          (setq uNumTag (strcase numTag))
          (setq uTotTag (strcase totTag))
          (setq totalCnt (length layMap))
          (setq totStr (itoa totalCnt))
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
                             (not (sds:shtnum-locked-p layName))
                             (= (strcase (sds:shtnum-block-name ent ed)) uBlk)
                             (= 1 (if (assoc 66 ed) (cdr (assoc 66 ed)) 0))
                             (setq mapEntry (assoc (strcase tabName) layMap)))
                      (if (sds:shtnum-apply-attribs
                            ent uNumTag uTotTag (itoa (cdr mapEntry)) totStr)
                        (setq blkCnt (1+ blkCnt))
                      )
                    )
                  )
                )
              )
            )
          )

          (princ (strcat "\nSDSSHTNUM: Numbered " (itoa blkCnt)
                         " title block(s) across " totStr " sheet(s)."))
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
