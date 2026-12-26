;;; SDSLGTPOLE.lsp — Space street lighting poles at uniform intervals along a curb line
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:lgtp-curve-len (ent / endp res)
  (if (and ent (= (type ent) 'ENAME))
    (progn
      (setq endp (vl-catch-all-apply 'vlax-curve-getEndParam (list ent)))
      (if (and (not (vl-catch-all-error-p endp)) (numberp endp))
        (progn
          (setq res (vl-catch-all-apply 'vlax-curve-getDistAtParam (list ent endp)))
          (if (and (not (vl-catch-all-error-p res)) (numberp res) (> res 1e-6))
            res
            nil
          )
        )
        nil
      )
    )
    nil
  )
)

(defun sds:lgtp-unit-2d (vec / vx vy mag)
  (setq vx (car vec)
        vy (cadr vec)
        mag (sqrt (+ (* vx vx) (* vy vy)))
  )
  (if (> mag 1e-12)
    (list (/ vx mag) (/ vy mag))
    nil
  )
)

(defun sds:lgtp-make-line (p1 p2)
  (entmakex
    (list
      (cons 0 "LINE")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbLine")
      (cons 10 (list (car p1) (cadr p1) 0.0))
      (cons 11 (list (car p2) (cadr p2) 0.0))
    )
  )
)

(defun sds:lgtp-make-circle (pt rad)
  (entmakex
    (list
      (cons 0 "CIRCLE")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbCircle")
      (cons 10 (list (car pt) (cadr pt) 0.0))
      (cons 40 rad)
    )
  )
)

(defun C:SDSLGTPOLE (/ *error* old-echo undo-open sel ent totLen pSide spacing armLen pMid parMid dMid uMid sideDot sideSign d dEval pt par dv uTan dirX dirY pTip count sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq old-echo (getvar "CMDECHO")
        undo-open nil
  )
  (defun *error* (msg)
    (if old-echo (setvar "CMDECHO" old-echo))
    (if undo-open
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-open nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (member msg '("Function cancelled" "quit / exit abort")))
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSLGTPOLE error: " msg))
    )
    (princ)
  )

  (setq sel (entsel "\nSelect curb curve: "))
  (cond
    ((null sel)
      (princ "\nSDSLGTPOLE cancelled.")
    )
    ((null (setq totLen (sds:lgtp-curve-len (setq ent (car sel)))))
      (princ "\nError: Selected entity is not a valid curve with positive length.")
    )
    ((null (setq pSide (getpoint "\nSpecify street side point: ")))
      (princ "\nSDSLGTPOLE cancelled.")
    )
    (T
      (setq pSide (trans pSide 1 0))
      (setq spacing (getreal "\nPole spacing <120.0>: "))
      (if (null spacing) (setq spacing 120.0))
      (setq armLen (getreal "\nLuminaire arm length <8.0>: "))
      (if (null armLen) (setq armLen 8.0))
      (if (or (<= spacing 0.0) (<= armLen 0.0))
        (princ "\nError: Pole spacing and luminaire arm length must both be positive.")
        (progn
          (setq pMid (vlax-curve-getPointAtDist ent (* 0.5 totLen))
                parMid (vlax-curve-getParamAtDist ent (* 0.5 totLen))
                dMid (vlax-curve-getFirstDeriv ent parMid)
                uMid (sds:lgtp-unit-2d dMid)
          )
          (if (null uMid)
            (princ "\nError: Could not evaluate curb curve tangent.")
            (progn
              (setq sideDot (+ (* (- (car pSide) (car pMid)) (- (cadr uMid)))
                               (* (- (cadr pSide) (cadr pMid)) (car uMid)))
                    sideSign (if (< sideDot 0.0) -1.0 1.0)
                    d (if (< totLen spacing) 0.0 (* 0.5 spacing))
                    count 0
              )
              (setvar "CMDECHO" 0)
              (vla-StartUndoMark sds-undo-doc)
              (setq undo-open T)

              (while (<= d (+ totLen 1e-6))
                (setq dEval (min d totLen)
                      pt (vlax-curve-getPointAtDist ent dEval)
                      par (vlax-curve-getParamAtDist ent dEval)
                      dv (vlax-curve-getFirstDeriv ent par)
                      uTan (sds:lgtp-unit-2d dv)
                )
                (if (and pt uTan)
                  (progn
                    (setq dirX (* sideSign (- (cadr uTan)))
                          dirY (* sideSign (car uTan))
                          pTip (list (+ (car pt) (* dirX armLen))
                                     (+ (cadr pt) (* dirY armLen))
                                     0.0)
                    )
                    (sds:lgtp-make-circle pt 1.0)
                    (sds:lgtp-make-line pt pTip)
                    (sds:lgtp-make-circle pTip 0.6)
                    (setq count (1+ count))
                  )
                )
                (setq d (+ d spacing))
              )

              (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
              (setq undo-open nil)
              (princ
                (strcat
                  "\nSDSLGTPOLE: Placed " (itoa count) " street light pole(s) at "
                  (rtos spacing 2 1) " spacing (arm = " (rtos armLen 2 1) ")."
                )
              )
            )
          )
        )
      )
    )
  )
  (setvar "CMDECHO" old-echo)
  (princ)
)

(princ)
