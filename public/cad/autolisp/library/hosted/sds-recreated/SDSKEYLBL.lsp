;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSKEYLBL — Place sequential circled construction keynote bubble with leader
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:keylbl-make-one (pArr pCtr rad num ucsRot / dist ux uy uz pEnd)
  (setq dist (distance pArr pCtr))
  (if (> dist (+ rad 1e-6))
    (progn
      (setq ux (/ (- (car pCtr) (car pArr)) dist)
            uy (/ (- (cadr pCtr) (cadr pArr)) dist)
            uz (/ (- (caddr pCtr) (caddr pArr)) dist)
            pEnd (list
                   (- (car pCtr) (* ux rad))
                   (- (cadr pCtr) (* uy rad))
                   (- (caddr pCtr) (* uz rad))
                 )
      )
      (entmakex
        (list
          '(0 . "LINE")
          '(100 . "AcDbEntity")
          '(100 . "AcDbLine")
          (cons 10 pArr)
          (cons 11 pEnd)
        )
      )
    )
  )
  (entmakex
    (list
      '(0 . "CIRCLE")
      '(100 . "AcDbEntity")
      '(100 . "AcDbCircle")
      (cons 10 pCtr)
      (cons 40 rad)
    )
  )
  (entmakex
    (list
      '(0 . "TEXT")
      (cons 10 pCtr)
      (cons 40 (* 0.8 rad))
      (cons 1 (itoa num))
      (cons 50 ucsRot)
      '(72 . 1)
      (cons 11 pCtr)
      '(73 . 2)
    )
  )
)

(defun C:SDSKEYLBL (/ *error* old-ce sds-undo-doc undo-on defH defR num rad ucsRot pArrU pCtrU pArr pCtr placed keepGoing)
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

  (setq defH (getvar "TEXTSIZE"))
  (if (or (null defH) (<= defH 0.0)) (setq defH 2.0))
  (setq defR (* 1.25 defH))

  (setq num (getint "\nStarting keynote number <1>: "))
  (if (null num) (setq num 1))

  (initget 6)
  (setq rad (getreal (strcat "\nBubble radius <" (rtos defR 2 2) ">: ")))
  (if (null rad) (setq rad defR))

  (if (> rad 0.0)
    (progn
      (setq ucsRot (angle '(0.0 0.0 0.0) (trans '(1.0 0.0 0.0) 1 0 T))
            placed 0
            keepGoing T
      )
      (while keepGoing
        (setq pArrU (getpoint (strcat "\nArrow tip for keynote #" (itoa num) " (Enter to finish): ")))
        (if pArrU
          (progn
            (setq pArr (trans pArrU 1 0)
                  pCtrU (getpoint pArrU "\nBubble center point: ")
            )
            (if pCtrU
              (progn
                (setq pCtr (trans pCtrU 1 0))
                (sds:keylbl-make-one pArr pCtr rad num ucsRot)
                (setq num (1+ num)
                      placed (1+ placed)
                )
              )
              (setq keepGoing nil)
            )
          )
          (setq keepGoing nil)
        )
      )
      (princ (strcat "\nSDSKEYLBL: Placed " (itoa placed) " keynote bubble(s)."))
    )
    (princ "\nSDSKEYLBL: Bubble radius must be greater than zero.")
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
