;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSDIMCHRD — Label arc chord length, radius, arc length, and central delta angle
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:dimch-norm-delta (a1 a2 / d twoPi)
  (setq twoPi (* 2.0 pi)
        d (- a2 a1)
  )
  (while (< d 0.0) (setq d (+ d twoPi)))
  (while (> d twoPi) (setq d (- d twoPi)))
  d
)

(defun sds:dimch-format (rad delta / arcLen chordLen deltaDeg)
  (setq arcLen (* rad delta)
        chordLen (* 2.0 rad (sin (* 0.5 delta)))
        deltaDeg (* delta (/ 180.0 pi))
  )
  (strcat
    "R=" (rtos rad 2 2)
    "\\PL=" (rtos arcLen 2 2)
    "\\PCH=" (rtos chordLen 2 2)
    "\\PD=" (rtos deltaDeg 2 2) " deg"
  )
)

(defun sds:dimch-make-mtext (pLbl txtH ucsRot lblTxt)
  (entmakex
    (list
      '(0 . "MTEXT")
      '(100 . "AcDbEntity")
      '(100 . "AcDbMText")
      (cons 10 pLbl)
      (cons 40 txtH)
      '(41 . 0.0)
      '(71 . 1)
      '(72 . 5)
      (cons 1 lblTxt)
      (cons 50 ucsRot)
    )
  )
)

(defun C:SDSDIMCHRD (/ *error* old-ce sds-undo-doc undo-on sel ent ed rad a1 a2 pLblU pLbl defH txtH delta lblTxt ucsRot)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )
  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vl-catch-all-apply 'vla-StartUndoMark (list sds-undo-doc))
  (setq undo-on T)

  (setq sel (entsel "\nSelect ARC entity to label: "))
  (if sel
    (progn
      (setq ent (car sel)
            ed (entget ent)
      )
      (if (= (cdr (assoc 0 ed)) "ARC")
        (progn
          (setq rad (cdr (assoc 40 ed))
                a1 (cdr (assoc 50 ed))
                a2 (cdr (assoc 51 ed))
                pLblU (getpoint "\nPick label placement point: ")
          )
          (if pLblU
            (progn
              (setq pLbl (trans pLblU 1 0)
                    defH (getvar "TEXTSIZE")
              )
              (if (or (null defH) (<= defH 0.0)) (setq defH 2.0))
              (initget 6)
              (setq txtH (getreal (strcat "\nText height <" (rtos defH 2 2) ">: ")))
              (if (null txtH) (setq txtH defH))
              (if (> txtH 0.0)
                (progn
                  (setq delta (sds:dimch-norm-delta a1 a2)
                        lblTxt (sds:dimch-format rad delta)
                        ucsRot (angle '(0.0 0.0 0.0) (trans '(1.0 0.0 0.0) 1 0 T))
                  )
                  (sds:dimch-make-mtext pLbl txtH ucsRot lblTxt)
                  (princ "\nSDSDIMCHRD: Placed arc geometry label.")
                )
                (princ "\nSDSDIMCHRD: Text height must be greater than zero.")
              )
            )
            (princ "\nSDSDIMCHRD: Cancelled.")
          )
        )
        (princ "\nSDSDIMCHRD: Selected entity is not an ARC.")
      )
    )
    (princ "\nSDSDIMCHRD: No ARC selected.")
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
