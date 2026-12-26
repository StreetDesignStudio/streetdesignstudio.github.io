; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R061
; Command : C:SDSSTAOFF
; Title   : Read and label Station + Offset along a centerline polyline
; Usage   : Run SDSSTAOFF, pick centerline curve, enter starting station,
;           pick target point, and optionally pick label point (Enter to skip).

(vl-load-com)

(defun sds:staoff-layer-locked-p (lay / tbl flg)
  (and lay
       (= (type lay) 'STR)
       (setq tbl (tblsearch "LAYER" lay))
       (setq flg (cdr (assoc 70 tbl)))
       (= 4 (logand 4 flg))
  )
)

(defun sds:staoff-is-curve-p (ent / ed etype err)
  (if (and ent (setq ed (entget ent)))
    (progn
      (setq etype (cdr (assoc 0 ed)))
      (if (member etype '("LINE" "LWPOLYLINE" "ARC" "SPLINE"))
        (not (vl-catch-all-error-p
               (vl-catch-all-apply 'vlax-curve-getEndParam (list ent))))
        nil
      )
    )
    nil
  )
)

(defun sds:staoff-format-station (sta / neg aval hundreds remVal remStr)
  (setq neg (< sta -1e-9))
  (setq aval (abs (float sta)))
  (setq hundreds (fix (/ aval 100.0)))
  (setq remVal (- aval (* (float hundreds) 100.0)))
  (setq remVal (/ (float (fix (+ (* remVal 100.0) 0.5))) 100.0))
  (if (>= remVal 99.995)
    (progn
      (setq hundreds (1+ hundreds))
      (setq remVal 0.0)
    )
  )
  (setq remStr (rtos remVal 2 2))
  (if (< remVal 9.995)
    (setq remStr (strcat "0" remStr))
  )
  (if (and neg (or (> hundreds 0) (> remVal 0.0)))
    (strcat "-" (itoa hundreds) "+" remStr)
    (strcat (itoa hundreds) "+" remStr)
  )
)

(defun sds:staoff-make-line (p1 p2 lay)
  (entmakex
    (list
      '(0 . "LINE")
      '(100 . "AcDbEntity")
      (cons 8 lay)
      '(100 . "AcDbLine")
      (list 10 (float (car p1)) (float (cadr p1)) 0.0)
      (list 11 (float (car p2)) (float (cadr p2)) 0.0)
    )
  )
)

(defun sds:staoff-make-text (pt txt h rot lay)
  (entmakex
    (list
      '(0 . "TEXT")
      '(100 . "AcDbEntity")
      (cons 8 lay)
      '(100 . "AcDbText")
      (list 10 (float (car pt)) (float (cadr pt)) 0.0)
      (cons 40 (float h))
      (cons 1 txt)
      (cons 50 (float rot))
      (cons 7 (getvar "TEXTSTYLE"))
      '(100 . "AcDbText")
    )
  )
)

(defun sds:staoff-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun c:SDSSTAOFF (/ *error* old-cmdecho old-dimzin undo-flag
                      sel ent startSta ptU ptW pLblU pLblW
                      cPt param dist deriv tx ty dlen ux uy
                      signedOff absOff sideStr sta staStr offStr ucsRot txtH lay sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-dimzin (setvar "DIMZIN" old-dimzin))
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and msg
             (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        old-dimzin  (getvar "DIMZIN")
        undo-flag   nil)
  (setvar "CMDECHO" 0)
  (setvar "DIMZIN" 0)

  (setq sel (entsel "\nSelect centerline curve (LINE, LWPOLYLINE, ARC, SPLINE): "))
  (cond
    ((null sel)
     (princ "\nNo centerline selected.")
    )
    ((not (sds:staoff-is-curve-p (setq ent (car sel))))
     (princ "\nSelected object is not a supported centerline curve.")
    )
    (T
     (setq startSta (getreal "\nStarting station <0.0>: "))
     (if (null startSta) (setq startSta 0.0))
     (setq ptU (getpoint "\nSelect target point to measure: "))
     (if (null ptU)
       (princ "\nNo target point selected.")
       (progn
         (setq ptW (trans ptU 1 0))
         (setq cPt (vlax-curve-getClosestPointTo ent ptW))
         (if (null cPt)
           (princ "\nCould not project point onto centerline.")
           (progn
             (setq param (vlax-curve-getParamAtPoint ent cPt))
             (setq dist (vlax-curve-getDistAtPoint ent cPt))
             (if (and (null dist) param)
               (setq dist (vlax-curve-getDistAtParam ent param))
             )
             (setq deriv (if param (vlax-curve-getFirstDeriv ent param) nil))
             (if (or (null dist) (null deriv))
               (princ "\nCould not evaluate station or tangent on centerline.")
               (progn
                 (setq tx (float (car deriv))
                       ty (float (cadr deriv))
                       dlen (sqrt (+ (* tx tx) (* ty ty))))
                 (if (<= dlen 1e-12)
                   (princ "\nDegenerate zero-length tangent at projected point.")
                   (progn
                     (setq ux (/ tx dlen)
                           uy (/ ty dlen)
                           signedOff (- (* ux (- (float (cadr ptW)) (float (cadr cPt))))
                                        (* uy (- (float (car ptW)) (float (car cPt)))))
                           absOff (abs signedOff))
                     (cond
                       ((< absOff 1e-6)
                        (setq sideStr "CL"
                              absOff  0.0)
                       )
                       ((> signedOff 0.0)
                        (setq sideStr "L")
                       )
                       (T
                        (setq sideStr "R")
                       )
                     )
                     (setq sta (+ (float startSta) (float dist))
                           staStr (sds:staoff-format-station sta)
                           offStr (rtos absOff 2 2))
                     (princ (strcat "\nSTA " staStr " OFF " offStr " " sideStr))

                     (setq pLblU (getpoint ptU "\nSelect label placement point <Enter to skip>: "))
                     (if pLblU
                       (progn
                         (setq lay (getvar "CLAYER"))
                         (if (sds:staoff-layer-locked-p lay)
                           (princ (strcat "\nCurrent layer \"" lay "\" is locked; label skipped."))
                           (progn
                             (setq pLblW  (trans pLblU 1 0)
                                   ucsRot (angle '(0.0 0.0 0.0) (trans '(1.0 0.0 0.0) 1 0 T))
                                   txtH   (sds:staoff-textsize))
                             (vla-StartUndoMark sds-undo-doc)
                             (setq undo-flag T)
                             (sds:staoff-make-line ptW pLblW lay)
                             (sds:staoff-make-text
                               pLblW
                               (strcat "STA " staStr " / " offStr " " sideStr)
                               txtH
                               ucsRot
                               lay
                             )
                             (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                             (setq undo-flag nil)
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
       )
     )
    )
  )

  (if old-dimzin (setvar "DIMZIN" old-dimzin))
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
