;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSSIGNLBL — Place sign post symbol with MUTCD code callout and leader
;; License: MIT (Street Design Studio)
;; Reference: FHWA MUTCD 11th Edition (2023), Part 2 (Signs — Chapters 2B, 2C, 2D).
;; Sign codes (e.g., R1-1, W11-2), sizes, and actions are user-entered designations; agency standards govern.

(vl-load-com)

(defun sds:sgnlbl-offset2d (base ux uy u v)
  (list
    (+ (car base) (* u (car ux)) (* v (car uy)))
    (+ (cadr base) (* u (cadr ux)) (* v (cadr uy)))
  )
)

(defun sds:sgnlbl-draw (pPost pLbl code txtH ux uy ucsRot / txtW pad zElev c1 c2 c3 c4)
  (setq txtW  (max (* 2.0 txtH) (* (strlen code) 0.75 txtH))
        pad   (* 0.35 txtH)
        zElev (if (caddr pLbl) (caddr pLbl) 0.0)
        c1    (sds:sgnlbl-offset2d pLbl ux uy (- pad) (- pad))
        c2    (sds:sgnlbl-offset2d pLbl ux uy (+ txtW pad) (- pad))
        c3    (sds:sgnlbl-offset2d pLbl ux uy (+ txtW pad) (+ txtH pad))
        c4    (sds:sgnlbl-offset2d pLbl ux uy (- pad) (+ txtH pad))
  )
  (entmakex
    (list
      (cons 0 "CIRCLE")
      (cons 10 pPost)
      (cons 40 (* txtH 0.4))
      (cons 210 '(0.0 0.0 1.0))
    )
  )
  (entmakex
    (list
      (cons 0 "LINE")
      (cons 10 pPost)
      (cons 11 pLbl)
    )
  )
  (entmakex
    (list
      (cons 0 "TEXT")
      (cons 10 pLbl)
      (cons 40 txtH)
      (cons 1 code)
      (cons 50 ucsRot)
      (cons 72 0)
      (cons 73 0)
      (cons 210 '(0.0 0.0 1.0))
    )
  )
  (entmakex
    (list
      (cons 0 "LWPOLYLINE")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbPolyline")
      (cons 90 4)
      (cons 70 1)
      (cons 38 zElev)
      (cons 10 c1)
      (cons 10 c2)
      (cons 10 c3)
      (cons 10 c4)
      (cons 210 '(0.0 0.0 1.0))
    )
  )
)

(defun C:SDSSIGNLBL ( / *error* old-ce sds-undo-doc undo-on defH pPostRaw pPost
                        pLblRaw pLbl rawCode code txtH ux uy ucsRot)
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
      (princ (strcat "\nSDSSIGNLBL error: " msg))
    )
    (princ)
  )

  (setq old-ce       (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on      nil
        defH         (getvar "TEXTSIZE")
  )
  (if (or (null defH) (<= defH 0.0)) (setq defH 2.0))
  (setvar "CMDECHO" 0)

  (setq pPostRaw (getpoint "\nSpecify sign post location: "))
  (if (null pPostRaw)
    (princ "\nSDSSIGNLBL: Cancelled.")
    (progn
      (setq pPost   (trans pPostRaw 1 0)
            pLblRaw (getpoint pPostRaw "\nSpecify callout landing point: ")
      )
      (if (null pLblRaw)
        (princ "\nSDSSIGNLBL: Cancelled.")
        (progn
          (setq pLbl    (trans pLblRaw 1 0)
                rawCode (getstring T "\nEnter MUTCD sign code <R1-1>: ")
          )
          (cond
            ((null rawCode)
             (princ "\nSDSSIGNLBL: Cancelled.")
            )
            (T
             (setq code (if (= rawCode "")
                          "R1-1"
                          (vl-string-trim " \t\r\n" rawCode)
                        )
             )
             (if (= code "")
               (princ "\nSDSSIGNLBL: Blank sign code rejected.")
               (progn
                 (setq txtH (getreal (strcat "\nEnter text height <" (rtos defH 2 2) ">: ")))
                 (if (null txtH) (setq txtH defH))
                 (if (<= txtH 0.0)
                   (princ "\nSDSSIGNLBL: Text height must be greater than zero.")
                   (progn
                     (setq ux     (trans '(1.0 0.0 0.0) 1 0 T)
                           uy     (trans '(0.0 1.0 0.0) 1 0 T)
                           ucsRot (angle '(0.0 0.0 0.0) ux)
                     )
                     (vla-StartUndoMark sds-undo-doc)
                     (setq undo-on T)
                     (sds:sgnlbl-draw pPost pLbl code txtH ux uy ucsRot)
                     (princ (strcat "\nSDSSIGNLBL: Placed sign callout '" code "'."))
                   )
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
