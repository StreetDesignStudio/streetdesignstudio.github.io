;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSREPBLK — Replace selected block references with another block keeping transform
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:repblk-locked-p (layName / rec flg)
  (setq rec (tblsearch "LAYER" layName))
  (if rec
    (progn
      (setq flg (cdr (assoc 70 rec)))
      (and (= (type flg) 'INT) (/= (logand flg 4) 0))
    )
    nil
  )
)

(defun sds:repblk-swap (en targetBlk / ed)
  (setq ed (entget en))
  (if (and ed (= (cdr (assoc 0 ed)) "INSERT"))
    (if (sds:repblk-locked-p (cdr (assoc 8 ed)))
      'LOCKED
      (progn
        (entmod (subst (cons 2 targetBlk) (assoc 2 ed) ed))
        (entupd en)
        'OK
      )
    )
    'SKIP
  )
)

(defun C:SDSREPBLK ( / *error* old-ce sds-undo-doc undo-on ss pick sampleEd
                       targetBlk idx cnt replaced skipped status)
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
      (princ (strcat "\nSDSREPBLK error: " msg))
    )
    (princ)
  )

  (setq old-ce       (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on      nil
  )
  (setvar "CMDECHO" 0)

  (princ "\nSelect block references to replace: ")
  (setq ss (ssget '((0 . "INSERT"))))
  (cond
    ((null ss)
     (princ "\nSDSREPBLK: No block references selected.")
    )
    (T
     (setq pick (entsel "\nSelect sample replacement block reference: "))
     (cond
       ((null pick)
        (princ "\nSDSREPBLK: No sample replacement block selected.")
       )
       ((progn
          (setq sampleEd (entget (car pick)))
          (or (null sampleEd) (/= (cdr (assoc 0 sampleEd)) "INSERT"))
        )
        (princ "\nSDSREPBLK: Sample object must be a block INSERT.")
       )
       (T
        (setq targetBlk (cdr (assoc 2 sampleEd)))
        (if (or (null targetBlk) (= targetBlk ""))
          (princ "\nSDSREPBLK: Could not read replacement block name.")
          (progn
            (vla-StartUndoMark sds-undo-doc)
            (setq undo-on  T
                  idx      0
                  cnt      (sslength ss)
                  replaced 0
                  skipped  0
            )
            (while (< idx cnt)
              (setq status (sds:repblk-swap (ssname ss idx) targetBlk))
              (cond
                ((= status 'OK)     (setq replaced (1+ replaced)))
                ((= status 'LOCKED) (setq skipped  (1+ skipped)))
              )
              (setq idx (1+ idx))
            )
            (princ
              (strcat
                "\nSDSREPBLK: Replaced "
                (itoa replaced)
                " block reference(s) with '"
                targetBlk
                "'"
                (if (> skipped 0)
                  (strcat " (" (itoa skipped) " on locked layer(s) skipped).")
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
