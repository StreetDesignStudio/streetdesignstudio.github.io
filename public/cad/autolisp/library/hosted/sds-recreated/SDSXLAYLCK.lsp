;;; SDSXLAYLCK.lsp — Move all Xref inserts onto a dedicated XREF layer and lock it
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:xllk-layer-locked-p (layName / lrec flg)
  (if (and (= (type layName) 'STR)
           (setq lrec (tblsearch "LAYER" layName)))
    (progn
      (setq flg (cdr (assoc 70 lrec)))
      (and (= (type flg) 'INT) (= 4 (logand 4 flg)))
    )
    nil
  )
)

(defun sds:xllk-xref-block-p (bname / brec flg)
  (if (and (= (type bname) 'STR)
           (setq brec (tblsearch "BLOCK" bname)))
    (progn
      (setq flg (cdr (assoc 70 brec)))
      (and (= (type flg) 'INT) (= 4 (logand 4 flg)))
    )
    nil
  )
)

(defun sds:xllk-set-layer-lock (layName lockFlag / lEnt ed curFlg newFlg)
  (setq lEnt (tblobjname "LAYER" layName))
  (if lEnt
    (progn
      (setq ed (entget lEnt)
            curFlg (cdr (assoc 70 ed))
      )
      (if (= (type curFlg) 'INT)
        (progn
          (setq newFlg (if lockFlag
                         (logior curFlg 4)
                         (logand curFlg (lognot 4))
                       )
          )
          (if (/= newFlg curFlg)
            (entmod (subst (cons 70 newFlg) (assoc 70 ed) ed))
            T
          )
        )
        nil
      )
    )
    nil
  )
)

(defun sds:xllk-ensure-layer (layName)
  (if (not (tblsearch "LAYER" layName))
    (entmakex
      (list
        '(0 . "LAYER")
        '(100 . "AcDbSymbolTableRecord")
        '(100 . "AcDbLayerTableRecord")
        (cons 2 layName)
        '(70 . 0)
        '(62 . 7)
        '(6 . "Continuous")
      )
    )
    T
  )
)

(defun C:SDSXLAYLCK (/ *error* oldCmd undoOpen targetLay ent ed bname curLay cnt skipped sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if oldCmd (setvar "CMDECHO" oldCmd))
    (if undoOpen
      (progn
        (setq undoOpen nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSXLAYLCK error: " msg))
    )
    (princ)
  )

  (setq oldCmd (getvar "CMDECHO")
        undoOpen nil
        cnt 0
        skipped 0
  )
  (setvar "CMDECHO" 0)

  (setq targetLay (getstring T "\nTarget Xref layer name <XREF>: "))
  (if (or (null targetLay) (= targetLay ""))
    (setq targetLay "XREF")
  )

  (if (not (snvalid targetLay))
    (princ (strcat "\nSDSXLAYLCK: Invalid layer name \"" targetLay "\"."))
    (progn
      (setq undoOpen T)
      (vla-StartUndoMark sds-undo-doc)

      (sds:xllk-ensure-layer targetLay)
      (if (sds:xllk-layer-locked-p targetLay)
        (sds:xllk-set-layer-lock targetLay nil)
      )

      (setq ent (entnext))
      (while ent
        (setq ed (entget ent))
        (if (= "INSERT" (cdr (assoc 0 ed)))
          (progn
            (setq bname (cdr (assoc 2 ed)))
            (if (sds:xllk-xref-block-p bname)
              (progn
                (setq curLay (cdr (assoc 8 ed)))
                (if (sds:xllk-layer-locked-p curLay)
                  (setq skipped (1+ skipped))
                  (if (entmod (subst (cons 8 targetLay) (assoc 8 ed) ed))
                    (setq cnt (1+ cnt))
                  )
                )
              )
            )
          )
        )
        (setq ent (entnext ent))
      )

      (sds:xllk-set-layer-lock targetLay T)

      (setq undoOpen nil)
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (princ
        (strcat
          "\nSDSXLAYLCK: Organized "
          (itoa cnt)
          " Xref insert(s) onto layer \""
          targetLay
          "\" (now locked)."
          (if (> skipped 0)
            (strcat " Skipped " (itoa skipped) " on locked layer(s).")
            ""
          )
        )
      )
    )
  )

  (if oldCmd (setvar "CMDECHO" oldCmd))
  (princ)
)

(princ)
