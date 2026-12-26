;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSCLNLAY — Clone the active Paper Space layout N times with sequential names
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:clnlay-exists-p (layouts candidate / lay target found)
  (setq target (strcase candidate))
  (setq found nil)
  (vlax-for lay layouts
    (if (= (strcase (vla-get-Name lay)) target)
      (setq found T)
    )
  )
  found
)

(defun sds:clnlay-source-objs (srcLay / blk obj objs en ed isOverallVp)
  (setq blk (vla-get-Block srcLay))
  (setq objs nil)
  (vlax-for obj blk
    (setq en (vlax-vla-object->ename obj))
    (setq ed (if en (entget en) nil))
    (setq isOverallVp
      (and ed
           (= (cdr (assoc 0 ed)) "VIEWPORT")
           (= 1 (cdr (assoc 69 ed))))
    )
    (if (not isOverallVp)
      (setq objs (cons obj objs))
    )
  )
  (reverse objs)
)

(defun sds:clnlay-join (names / acc nm)
  (setq acc "")
  (foreach nm names
    (if (> (strlen acc) 0)
      (setq acc (strcat acc ", " nm))
      (setq acc nm)
    )
  )
  acc
)

(defun C:SDSCLNLAY ( / *error* old-ce sds-undo-doc undo-on
                       ctab rawCnt nCopies rawPref prefix layouts srcLay
                       srcObjs objArr i seq nm newLay created)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSCLNLAY error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (setq ctab (getvar "CTAB"))
  (if (= (strcase ctab) "MODEL")
    (princ "\nSDSCLNLAY: Active tab is Model Space. Switch to a Paper Space layout first.")
    (progn
      (setq rawCnt (getint "\nNumber of copies to create <2>: "))
      (setq nCopies (if (null rawCnt) 2 rawCnt))
      (if (< nCopies 1)
        (princ "\nSDSCLNLAY: Number of copies must be at least 1.")
        (progn
          (setq rawPref (getstring T "\nNew layout name prefix <SHEET->: "))
          (setq prefix (if (and (= (type rawPref) 'STR) (> (strlen rawPref) 0))
                         rawPref
                         "SHEET-"))
          (setq layouts (vla-get-Layouts sds-undo-doc))
          (setq srcLay (vla-Item layouts ctab))
          (setq srcObjs (sds:clnlay-source-objs srcLay))
          (setq objArr nil)
          (if (> (length srcObjs) 0)
            (progn
              (setq objArr (vlax-make-safearray vlax-vbObject
                             (cons 0 (1- (length srcObjs)))))
              (vlax-safearray-fill objArr srcObjs)
            )
          )

          (setq created nil)
          (setq seq 1)
          (setq i 0)
          (while (< i nCopies)
            (setq nm (strcat prefix (itoa seq)))
            (while (sds:clnlay-exists-p layouts nm)
              (setq seq (1+ seq))
              (setq nm (strcat prefix (itoa seq)))
            )
            (setq newLay (vla-Add layouts nm))
            (vl-catch-all-apply 'vla-CopyFrom (list newLay srcLay))
            (if objArr
              (vl-catch-all-apply 'vla-CopyObjects
                (list sds-undo-doc objArr (vla-get-Block newLay)))
            )
            (setq created (cons nm created))
            (setq seq (1+ seq))
            (setq i (1+ i))
          )

          (princ (strcat "\nSDSCLNLAY: Created " (itoa (length created))
                         " layout(s): " (sds:clnlay-join (reverse created))))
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
