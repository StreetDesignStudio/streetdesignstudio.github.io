;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSBARSCL — Draw graphic bar scale automatically matched to viewport engineering scale
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:barscl-default-txth (/ h)
  (setq h (getvar "TEXTSIZE"))
  (if (or (null h) (<= h 0.0))
    (setq h 2.0)
  )
  h
)

(defun sds:barscl-pt (orig ux uy dx dy)
  (list
    (+ (car orig) (* dx (car ux)) (* dy (car uy)))
    (+ (cadr orig) (* dx (cadr ux)) (* dy (cadr uy)))
    (+ (if (caddr orig) (caddr orig) 0.0)
       (* dx (if (caddr ux) (caddr ux) 0.0))
       (* dy (if (caddr uy) (caddr uy) 0.0)))
  )
)

(defun sds:barscl-fmt (val / s)
  (setq s (rtos val 2 2))
  (if (vl-string-position (ascii ".") s)
    (progn
      (while (and (> (strlen s) 1) (= (substr s (strlen s) 1) "0"))
        (setq s (substr s 1 (1- (strlen s))))
      )
      (if (= (substr s (strlen s) 1) ".")
        (setq s (substr s 1 (1- (strlen s))))
      )
    )
  )
  (if (and (> (strlen s) 0) (= (substr s 1 1) "."))
    (setq s (strcat "0" s))
  )
  s
)

(defun sds:barscl-rect (p00 p10 p11 p01 / elev)
  (setq elev (if (caddr p00) (caddr p00) 0.0))
  (entmakex
    (list
      '(0 . "LWPOLYLINE")
      '(100 . "AcDbEntity")
      '(100 . "AcDbPolyline")
      '(90 . 4)
      '(70 . 1)
      (cons 38 elev)
      (cons 10 (list (car p00) (cadr p00)))
      (cons 10 (list (car p10) (cadr p10)))
      (cons 10 (list (car p11) (cadr p11)))
      (cons 10 (list (car p01) (cadr p01)))
      '(210 0.0 0.0 1.0)
    )
  )
)

(defun sds:barscl-fill (p00 p10 p01 p11)
  (entmakex
    (list
      '(0 . "SOLID")
      '(100 . "AcDbEntity")
      '(100 . "AcDbTrace")
      (cons 10 p00)
      (cons 11 p10)
      (cons 12 p01)
      (cons 13 p11)
      '(210 0.0 0.0 1.0)
    )
  )
)

(defun sds:barscl-label (pt txt h rot)
  (entmakex
    (list
      '(0 . "TEXT")
      '(100 . "AcDbEntity")
      '(100 . "AcDbText")
      (cons 10 pt)
      (cons 40 h)
      (cons 1 txt)
      (cons 50 rot)
      '(72 . 1)
      (cons 11 pt)
      '(210 0.0 0.0 1.0)
      '(100 . "AcDbText")
      '(73 . 1)
    )
  )
)

(defun C:SDSBARSCL ( / *error* old-ce sds-undo-doc undo-on
                       pick ent ed kind paperH viewH scaleN
                       pInsU pIns ux uy ucsRot defH rawLen barLen
                       barH segW txtH segIdx x0 x1 p00 p10 p11 p01
                       tickY headY tickDefs pair frac lbl)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSBARSCL error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (setq pick (entsel "\nSelect reference Paper Space viewport: "))
  (if (null pick)
    (princ "\nSDSBARSCL: No viewport selected.")
    (progn
      (setq ent (car pick))
      (setq ed (entget ent))
      (setq kind (if (assoc 0 ed) (strcase (cdr (assoc 0 ed))) ""))
      (setq paperH (cdr (assoc 41 ed)))
      (setq viewH (cdr (assoc 45 ed)))
      (cond
        ((/= kind "VIEWPORT")
          (princ "\nSDSBARSCL: Selected object is not a VIEWPORT.")
        )
        ((or (null paperH) (<= paperH 0.0) (null viewH) (<= viewH 0.0))
          (princ "\nSDSBARSCL: Degenerate viewport scale geometry.")
        )
        (T
          (setq scaleN (/ viewH paperH))
          (setq pInsU (getpoint "\nSpecify bar scale lower-left point: "))
          (if (null pInsU)
            (princ "\nSDSBARSCL: Cancelled - no insertion point specified.")
            (progn
              (setq defH (sds:barscl-default-txth))
              (setq rawLen (getreal "\nEnter bar paper length <2.0>: "))
              (setq barLen (if (null rawLen) 2.0 rawLen))
              (if (<= barLen 0.0)
                (princ "\nSDSBARSCL: Bar length must be positive.")
                (progn
                  (setq pIns (trans pInsU 1 0))
                  (setq ux (trans '(1.0 0.0 0.0) 1 0 T))
                  (setq uy (trans '(0.0 1.0 0.0) 1 0 T))
                  (setq ucsRot (angle '(0.0 0.0 0.0) ux))
                  (setq barH (* 0.08 barLen))
                  (setq segW (* 0.25 barLen))
                  (setq txtH (* 0.08 barLen))
                  (if (<= txtH 0.0) (setq txtH defH))

                  ;; Four alternating bar segments
                  (setq segIdx 0)
                  (while (< segIdx 4)
                    (setq x0 (* segIdx segW))
                    (setq x1 (* (1+ segIdx) segW))
                    (setq p00 (sds:barscl-pt pIns ux uy x0 0.0))
                    (setq p10 (sds:barscl-pt pIns ux uy x1 0.0))
                    (setq p11 (sds:barscl-pt pIns ux uy x1 barH))
                    (setq p01 (sds:barscl-pt pIns ux uy x0 barH))
                    (sds:barscl-rect p00 p10 p11 p01)
                    (if (= (rem segIdx 2) 0)
                      (sds:barscl-fill p00 p10 p01 p11)
                    )
                    (setq segIdx (1+ segIdx))
                  )

                  ;; Five numeric tick labels along the bar
                  (setq tickY (+ barH (* 0.5 txtH)))
                  (setq tickDefs
                    (list
                      (cons 0.0 "0")
                      (cons 0.25 (sds:barscl-fmt (* scaleN 0.25 barLen)))
                      (cons 0.50 (sds:barscl-fmt (* scaleN 0.50 barLen)))
                      (cons 0.75 (sds:barscl-fmt (* scaleN 0.75 barLen)))
                      (cons 1.00 (strcat (sds:barscl-fmt (* scaleN barLen)) " FT"))
                    )
                  )
                  (foreach pair tickDefs
                    (setq frac (car pair))
                    (setq lbl (cdr pair))
                    (sds:barscl-label
                      (sds:barscl-pt pIns ux uy (* frac barLen) tickY)
                      lbl
                      txtH
                      ucsRot
                    )
                  )

                  ;; Engineering scale header label
                  (setq headY (+ barH (* 2.3 txtH)))
                  (sds:barscl-label
                    (sds:barscl-pt pIns ux uy (* 0.5 barLen) headY)
                    (strcat "SCALE: 1\" = " (sds:barscl-fmt scaleN) "'")
                    txtH
                    ucsRot
                  )

                  (princ (strcat "\nSDSBARSCL: Created 1\" = "
                                 (sds:barscl-fmt scaleN) "' graphic bar scale."))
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
