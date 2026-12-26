;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSSHTIDX — Generate formatted Sheet Index table listing every Paper Space layout
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:shtidx-default-txth (/ h)
  (setq h (getvar "TEXTSIZE"))
  (if (or (null h) (<= h 0.0))
    (setq h 2.0)
  )
  h
)

(defun sds:shtidx-collect-layouts (doc / lay items nm)
  (setq items nil)
  (vlax-for lay (vla-get-Layouts doc)
    (setq nm (vla-get-Name lay))
    (if (/= (strcase nm) "MODEL")
      (setq items (cons (cons (vla-get-TabOrder lay) nm) items))
    )
  )
  (if items
    (vl-sort items '(lambda (a b) (< (car a) (car b))))
    nil
  )
)

(defun sds:shtidx-pt (orig ux uy dx dy)
  (list
    (+ (car orig) (* dx (car ux)) (* dy (car uy)))
    (+ (cadr orig) (* dx (cadr ux)) (* dy (cadr uy)))
    (+ (if (caddr orig) (caddr orig) 0.0)
       (* dx (if (caddr ux) (caddr ux) 0.0))
       (* dy (if (caddr uy) (caddr uy) 0.0)))
  )
)

(defun sds:shtidx-line (p1 p2)
  (entmakex
    (list
      '(0 . "LINE")
      '(100 . "AcDbEntity")
      '(100 . "AcDbLine")
      (cons 10 p1)
      (cons 11 p2)
    )
  )
)

(defun sds:shtidx-text (pt txt h rot hAlign)
  (entmakex
    (list
      '(0 . "TEXT")
      '(100 . "AcDbEntity")
      '(100 . "AcDbText")
      (cons 10 pt)
      (cons 40 h)
      (cons 1 txt)
      (cons 50 rot)
      (cons 72 hAlign)
      (cons 11 pt)
      '(210 0.0 0.0 1.0)
      '(100 . "AcDbText")
      '(73 . 2)
    )
  )
)

(defun C:SDSSHTIDX ( / *error* old-ce sds-undo-doc undo-on
                       layouts pInsU pIns defH defRow rawRow rowH txtH
                       ux uy ucsRot maxLen item col1W col2W totW
                       nRows totalH rIdx yTop yMid idx layName)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSSHTIDX error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (setq layouts (sds:shtidx-collect-layouts sds-undo-doc))
  (if (null layouts)
    (princ "\nSDSSHTIDX: No Paper Space layouts found.")
    (progn
      (setq pInsU (getpoint "\nSpecify Sheet Index upper-left corner: "))
      (if (null pInsU)
        (princ "\nSDSSHTIDX: Cancelled - no insertion point specified.")
        (progn
          (setq defH (sds:shtidx-default-txth))
          (setq defRow (* 2.0 defH))
          (setq rawRow (getreal (strcat "\nRow height <" (rtos defRow 2 2) ">: ")))
          (setq rowH (if (null rawRow) defRow rawRow))
          (if (<= rowH 0.0)
            (princ "\nSDSSHTIDX: Row height must be positive.")
            (progn
              (setq pIns (trans pInsU 1 0))
              (setq ux (trans '(1.0 0.0 0.0) 1 0 T))
              (setq uy (trans '(0.0 1.0 0.0) 1 0 T))
              (setq ucsRot (angle '(0.0 0.0 0.0) ux))
              (setq txtH (* 0.45 rowH))
              (setq maxLen 12)
              (foreach item layouts
                (if (> (strlen (cdr item)) maxLen)
                  (setq maxLen (strlen (cdr item)))
                )
              )
              (setq col1W (* 4.5 rowH))
              (setq col2W (max (* 8.0 rowH) (* (+ maxLen 4) txtH 0.85)))
              (setq totW (+ col1W col2W))
              (setq nRows (+ 2 (length layouts)))
              (setq totalH (* nRows rowH))

              ;; Horizontal borders and row dividers
              (setq rIdx 0)
              (while (<= rIdx nRows)
                (setq yTop (- (* rIdx rowH)))
                (sds:shtidx-line
                  (sds:shtidx-pt pIns ux uy 0.0 yTop)
                  (sds:shtidx-pt pIns ux uy totW yTop)
                )
                (setq rIdx (1+ rIdx))
              )

              ;; Outer vertical borders and column divider below title row
              (sds:shtidx-line
                (sds:shtidx-pt pIns ux uy 0.0 0.0)
                (sds:shtidx-pt pIns ux uy 0.0 (- totalH))
              )
              (sds:shtidx-line
                (sds:shtidx-pt pIns ux uy totW 0.0)
                (sds:shtidx-pt pIns ux uy totW (- totalH))
              )
              (sds:shtidx-line
                (sds:shtidx-pt pIns ux uy col1W (- rowH))
                (sds:shtidx-pt pIns ux uy col1W (- totalH))
              )

              ;; Title and column headers
              (sds:shtidx-text
                (sds:shtidx-pt pIns ux uy (* 0.5 totW) (* -0.5 rowH))
                "SHEET INDEX"
                txtH
                ucsRot
                1
              )
              (sds:shtidx-text
                (sds:shtidx-pt pIns ux uy (* 0.5 col1W) (* -1.5 rowH))
                "SHEET #"
                txtH
                ucsRot
                1
              )
              (sds:shtidx-text
                (sds:shtidx-pt pIns ux uy (+ col1W (* 0.5 col2W)) (* -1.5 rowH))
                "LAYOUT NAME"
                txtH
                ucsRot
                1
              )

              ;; Sequential layout rows 1..N
              (setq idx 1)
              (foreach item layouts
                (setq layName (cdr item))
                (setq yMid (* (- (+ idx 1.5)) rowH))
                (sds:shtidx-text
                  (sds:shtidx-pt pIns ux uy (* 0.5 col1W) yMid)
                  (itoa idx)
                  txtH
                  ucsRot
                  1
                )
                (sds:shtidx-text
                  (sds:shtidx-pt pIns ux uy (+ col1W (* 0.35 rowH)) yMid)
                  layName
                  txtH
                  ucsRot
                  0
                )
                (setq idx (1+ idx))
              )

              (princ (strcat "\nSDSSHTIDX: Generated Sheet Index for "
                             (itoa (length layouts)) " layout(s)."))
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
