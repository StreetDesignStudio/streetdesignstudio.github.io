;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSOFFSEC — Offset only a picked sub-section between two points on a polyline
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:offsec-curve-p (ent / ed tp)
  (if ent
    (progn
      (setq ed (entget ent)
            tp (if ed (cdr (assoc 0 ed)) nil)
      )
      (if (member tp '("LINE" "ARC" "CIRCLE" "ELLIPSE" "LWPOLYLINE" "POLYLINE" "SPLINE"))
        T
        nil
      )
    )
    nil
  )
)

(defun sds:offsec-total-len (ent / ep res)
  (setq ep (vl-catch-all-apply 'vlax-curve-getEndParam (list ent)))
  (if (not (vl-catch-all-error-p ep))
    (progn
      (setq res (vl-catch-all-apply 'vlax-curve-getDistAtParam (list ent ep)))
      (if (not (vl-catch-all-error-p res)) res nil)
    )
    nil
  )
)

(defun sds:offsec-proj-dist (ent ptW / cp par d)
  (setq cp (vl-catch-all-apply 'vlax-curve-getClosestPointTo (list ent ptW)))
  (if (and (not (vl-catch-all-error-p cp)) cp)
    (progn
      (setq par (vl-catch-all-apply 'vlax-curve-getParamAtPoint (list ent cp)))
      (if (not (vl-catch-all-error-p par))
        (progn
          (setq d (vl-catch-all-apply 'vlax-curve-getDistAtParam (list ent par)))
          (if (not (vl-catch-all-error-p d)) d nil)
        )
        nil
      )
    )
    nil
  )
)

(defun sds:offsec-sample-pt (ent dist totalLen offDist / d pt par drv tx ty tlen)
  (setq d dist)
  (if (< d 0.0) (setq d 0.0))
  (if (> d totalLen) (setq d totalLen))
  (setq pt (vl-catch-all-apply 'vlax-curve-getPointAtDist (list ent d))
        par (vl-catch-all-apply 'vlax-curve-getParamAtDist (list ent d))
  )
  (if (and (not (vl-catch-all-error-p pt))
           (not (vl-catch-all-error-p par))
      )
    (progn
      (setq drv (vl-catch-all-apply 'vlax-curve-getFirstDeriv (list ent par)))
      (if (and (not (vl-catch-all-error-p drv)) drv)
        (progn
          (setq tx (car drv)
                ty (cadr drv)
                tlen (sqrt (+ (* tx tx) (* ty ty)))
          )
          (if (> tlen 1e-12)
            (progn
              (setq tx (/ tx tlen)
                    ty (/ ty tlen)
              )
              (list
                (+ (car pt) (* (- ty) offDist))
                (+ (cadr pt) (* tx offDist))
              )
            )
            nil
          )
        )
        nil
      )
    )
    nil
  )
)

(defun sds:offsec-make-lw (pts / vPairs p)
  (setq vPairs nil)
  (foreach p pts
    (setq vPairs (cons (cons 10 p) vPairs))
  )
  (entmakex
    (append
      (list
        '(0 . "LWPOLYLINE")
        '(100 . "AcDbEntity")
        (cons 8 (getvar "CLAYER"))
        '(100 . "AcDbPolyline")
        (cons 90 (length pts))
        '(70 . 0)
      )
      (reverse vPairs)
    )
  )
)

(defun C:SDSOFFSEC (/ *error* old-ce sds-undo-doc undo-on sel ent totalLen p1U p2U p1W p2W offDist d1 d2 dStart dEnd nSegs i dist spt pts)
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

  (setq sel (entsel "\nSelect source curve: "))
  (if (and sel (sds:offsec-curve-p (car sel)))
    (progn
      (setq ent (car sel)
            totalLen (sds:offsec-total-len ent)
      )
      (if (and totalLen (> totalLen 1e-9))
        (progn
          (setq p1U (getpoint "\nPick start point near curve: "))
          (if p1U
            (progn
              (setq p1W (trans p1U 1 0)
                    p2U (getpoint p1U "\nPick end point near curve: ")
              )
              (if p2U
                (progn
                  (setq p2W (trans p2U 1 0)
                        offDist (getreal "\nSigned offset distance (+Left / -Right) <11.0>: ")
                  )
                  (if (null offDist) (setq offDist 11.0))
                  (if (> (abs offDist) 1e-9)
                    (progn
                      (setq d1 (sds:offsec-proj-dist ent p1W)
                            d2 (sds:offsec-proj-dist ent p2W)
                      )
                      (if (and d1 d2 (> (abs (- d2 d1)) 1e-6))
                        (progn
                          (if (< d1 d2)
                            (setq dStart d1 dEnd d2)
                            (setq dStart d2 dEnd d1)
                          )
                          (setq nSegs 16
                                i 0
                                pts nil
                          )
                          (while (<= i nSegs)
                            (setq dist (+ dStart (* (/ (float i) (float nSegs)) (- dEnd dStart)))
                                  spt (sds:offsec-sample-pt ent dist totalLen offDist)
                            )
                            (if spt (setq pts (cons spt pts)))
                            (setq i (1+ i))
                          )
                          (setq pts (reverse pts))
                          (if (>= (length pts) 2)
                            (progn
                              (sds:offsec-make-lw pts)
                              (princ (strcat "\nSDSOFFSEC: Created offset sub-section (" (itoa (length pts)) " vertices)."))
                            )
                            (princ "\nSDSOFFSEC: Unable to sample curve sub-section.")
                          )
                        )
                        (princ "\nSDSOFFSEC: Projected stations are coincident or invalid.")
                      )
                    )
                    (princ "\nSDSOFFSEC: Offset distance cannot be zero.")
                  )
                )
                (princ "\nSDSOFFSEC: Cancelled.")
              )
            )
            (princ "\nSDSOFFSEC: Cancelled.")
          )
        )
        (princ "\nSDSOFFSEC: Selected curve has zero length.")
      )
    )
    (princ "\nSDSOFFSEC: Selected entity is not a valid curve.")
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
