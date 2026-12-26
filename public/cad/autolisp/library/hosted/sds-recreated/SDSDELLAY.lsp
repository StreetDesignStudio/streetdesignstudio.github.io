;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSDELLAY — Delete matching objects across every Paper Space layout in one step
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:dellay-locked-p (layName / tbl flg)
  (setq tbl (tblsearch "LAYER" layName))
  (if tbl
    (progn
      (setq flg (cdr (assoc 70 tbl)))
      (and flg (= 4 (logand flg 4)))
    )
    nil
  )
)

(defun sds:dellay-block-name (ent ed / raw obj eff)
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

(defun sds:dellay-erase-pair (pair / en obj res)
  (setq en (car pair))
  (setq obj (cdr pair))
  (if (entdel en)
    T
    (progn
      (setq res (vl-catch-all-apply 'vla-Delete (list obj)))
      (not (vl-catch-all-error-p res))
    )
  )
)

(defun C:SDSDELLAY ( / *error* old-ce sds-undo-doc undo-on
                       pick srcEnt srcEd srcTabTmp srcTab tgtType tgtLayer
                       tgtBlk lay obj layTab ent ed tabTmp tabName eLay eType vpId
                       victims delCnt item)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSDELLAY error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (setq pick (entsel "\nSelect sample object on a Paper Space layout: "))
  (if (null pick)
    (princ "\nSDSDELLAY: No sample object selected.")
    (progn
      (setq srcEnt (car pick))
      (setq srcEd (entget srcEnt))
      (setq srcTabTmp (cdr (assoc 410 srcEd)))
      (setq srcTab (if srcTabTmp srcTabTmp "MODEL"))
      (if (= (strcase srcTab) "MODEL")
        (princ "\nSDSDELLAY: Sample object must be on a Paper Space layout, not Model Space.")
        (progn
          (setq tgtType (if (assoc 0 srcEd) (strcase (cdr (assoc 0 srcEd))) ""))
          (setq tgtLayer (if (assoc 8 srcEd) (strcase (cdr (assoc 8 srcEd))) ""))
          (setq tgtBlk (if (= tgtType "INSERT")
                         (strcase (sds:dellay-block-name srcEnt srcEd))
                         nil))
          (setq victims nil)

          (vlax-for lay (vla-get-Layouts sds-undo-doc)
            (setq layTab (vla-get-Name lay))
            (if (/= (strcase layTab) "MODEL")
              (vlax-for obj (vla-get-Block lay)
                (setq ent (vlax-vla-object->ename obj))
                (setq ed (if ent (entget ent) nil))
                (if ed
                  (progn
                    (setq tabTmp (cdr (assoc 410 ed)))
                    (setq tabName (if tabTmp tabTmp layTab))
                    (if (/= (strcase tabName) "MODEL")
                      (progn
                        (setq eType (if (assoc 0 ed) (strcase (cdr (assoc 0 ed))) ""))
                        (setq eLay (if (assoc 8 ed) (cdr (assoc 8 ed)) ""))
                        (setq vpId (cdr (assoc 69 ed)))
                        (if (and (= eType tgtType)
                                 (= (strcase eLay) tgtLayer)
                                 (not (sds:dellay-locked-p eLay))
                                 (not (and (= eType "VIEWPORT") (= vpId 1)))
                                 (or (/= tgtType "INSERT")
                                     (= (strcase (sds:dellay-block-name ent ed)) tgtBlk)))
                          (setq victims (cons (cons ent obj) victims))
                        )
                      )
                    )
                  )
                )
              )
            )
          )

          (setq delCnt 0)
          (foreach item victims
            (if (sds:dellay-erase-pair item)
              (setq delCnt (1+ delCnt))
            )
          )
          (princ (strcat "\nSDSDELLAY: Deleted " (itoa delCnt)
                         " matching object(s) across Paper Space layouts."))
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
