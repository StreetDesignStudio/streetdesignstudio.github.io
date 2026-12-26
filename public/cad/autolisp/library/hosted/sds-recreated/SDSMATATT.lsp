;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSMATATT — Match attribute tag values from one source block onto target blocks
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:matatt-locked-p (layName / rec flg)
  (setq rec (tblsearch "LAYER" layName))
  (if rec
    (progn
      (setq flg (cdr (assoc 70 rec)))
      (and (= (type flg) 'INT) (/= (logand flg 4) 0))
    )
    nil
  )
)

(defun sds:matatt-read-map (insEn / sub sed tag val pairs)
  (setq sub   (entnext insEn)
        pairs nil
  )
  (while (and sub (setq sed (entget sub)) (/= (cdr (assoc 0 sed)) "SEQEND"))
    (if (= (cdr (assoc 0 sed)) "ATTRIB")
      (progn
        (setq tag (strcase (cdr (assoc 2 sed)))
              val (if (assoc 1 sed) (cdr (assoc 1 sed)) "")
        )
        (if (null (assoc tag pairs))
          (setq pairs (cons (cons tag val) pairs))
        )
      )
    )
    (setq sub (entnext sub))
  )
  (reverse pairs)
)

(defun sds:matatt-sync-block (tgtEn srcMap / ed sub sed aTag hit cnt)
  (setq ed  (entget tgtEn)
        cnt 0
  )
  (if (and ed
           (= (cdr (assoc 0 ed)) "INSERT")
           (= (cdr (assoc 66 ed)) 1)
           (not (sds:matatt-locked-p (cdr (assoc 8 ed))))
      )
    (progn
      (setq sub (entnext tgtEn))
      (while (and sub (setq sed (entget sub)) (/= (cdr (assoc 0 sed)) "SEQEND"))
        (if (and (= (cdr (assoc 0 sed)) "ATTRIB")
                 (not (sds:matatt-locked-p (cdr (assoc 8 sed))))
            )
          (progn
            (setq aTag (strcase (cdr (assoc 2 sed)))
                  hit  (assoc aTag srcMap)
            )
            (if hit
              (progn
                (entmod (subst (cons 1 (cdr hit)) (assoc 1 sed) sed))
                (setq cnt (1+ cnt))
              )
            )
          )
        )
        (setq sub (entnext sub))
      )
      (if (> cnt 0)
        (entupd tgtEn)
      )
    )
  )
  cnt
)

(defun C:SDSMATATT ( / *error* old-ce sds-undo-doc undo-on pick srcEn srcEd
                       srcMap ss idx cnt tgtEn blkSync totSync totBlks)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*"))
        )
      (princ (strcat "\nSDSMATATT error: " msg))
    )
    (princ)
  )

  (setq old-ce       (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on      nil
  )
  (setvar "CMDECHO" 0)

  (setq pick (entsel "\nSelect source attributed block: "))
  (cond
    ((null pick)
     (princ "\nSDSMATATT: No source block selected.")
    )
    ((progn
       (setq srcEn (car pick)
             srcEd (entget srcEn)
       )
       (or (null srcEd)
           (/= (cdr (assoc 0 srcEd)) "INSERT")
           (/= (cdr (assoc 66 srcEd)) 1)
       )
     )
     (princ "\nSDSMATATT: Source object must be an attributed block INSERT.")
    )
    ((null (setq srcMap (sds:matatt-read-map srcEn)))
     (princ "\nSDSMATATT: Source block contains no attributes.")
    )
    (T
     (princ "\nSelect target attributed blocks: ")
     (setq ss (ssget '((0 . "INSERT") (66 . 1))))
     (if (null ss)
       (princ "\nSDSMATATT: No target blocks selected.")
       (progn
         (vla-StartUndoMark sds-undo-doc)
         (setq undo-on T
               idx     0
               cnt     (sslength ss)
               totSync 0
               totBlks 0
         )
         (while (< idx cnt)
           (setq tgtEn (ssname ss idx))
           (if (not (equal tgtEn srcEn))
             (progn
               (setq blkSync (sds:matatt-sync-block tgtEn srcMap))
               (if (> blkSync 0)
                 (setq totSync (+ totSync blkSync)
                       totBlks (1+ totBlks)
                 )
               )
             )
           )
           (setq idx (1+ idx))
         )
         (princ
           (strcat
             "\nSDSMATATT: Synchronized "
             (itoa totSync)
             " attribute(s) across "
             (itoa totBlks)
             " target block(s)."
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
