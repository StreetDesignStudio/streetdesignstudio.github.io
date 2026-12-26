; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R063
; Command : C:SDSPTATSTA
; Title   : Place point marker and label at exact entered Station and Offset
; Usage   : Run SDSPTATSTA, pick centerline curve, enter starting station,
;           target station, and signed offset (+Left / -Right).

(vl-load-com)

(defun sds:ptatsta-layer-locked-p (lay / tbl flg)
  (and lay
       (= (type lay) 'STR)
       (setq tbl (tblsearch "LAYER" lay))
       (setq flg (cdr (assoc 70 tbl)))
       (= 4 (logand 4 flg))
  )
)

(defun sds:ptatsta-is-curve-p (ent / ed etype)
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

(defun sds:ptatsta-format-station (sta / neg aval hundreds remVal remStr)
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

(defun sds:ptatsta-make-point (pt lay)
  (entmakex
    (list
      '(0 . "POINT")
      '(100 . "AcDbEntity")
      (cons 8 lay)
      '(100 . "AcDbPoint")
      (list 10 (float (car pt)) (float (cadr pt)) 0.0)
    )
  )
)

(defun sds:ptatsta-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun sds:ptatsta-make-text (pt txt h rot lay)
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

(defun c:SDSPTATSTA (/ *error* old-cmdecho old-dimzin undo-flag
                       sel ent startSta targetSta off endParam totalLen
                       dist distUse pt param deriv tx ty dlen ux uy nx ny
                       ucsX ucsY ucsRot txtH pTarget pLbl staStr offStr lblTxt lay sds-undo-doc)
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
    ((not (sds:ptatsta-is-curve-p (setq ent (car sel))))
     (princ "\nSelected object is not a supported centerline curve.")
    )
    (T
     (setq startSta (getreal "\nStarting station <0.0>: "))
     (if (null startSta) (setq startSta 0.0))
     (setq targetSta (getreal "\nTarget station: "))
     (if (null targetSta)
       (princ "\nNo target station entered.")
       (progn
         (setq off (getreal "\nSigned offset (+Left / -Right) <0.0>: "))
         (if (null off) (setq off 0.0))
         (setq endParam (vlax-curve-getEndParam ent)
               totalLen (vlax-curve-getDistAtParam ent endParam)
               dist (- (float targetSta) (float startSta))
               lay (getvar "CLAYER"))
         (cond
           ((or (null totalLen) (<= totalLen 1e-9))
            (princ "\nSelected centerline has zero length.")
           )
           ((or (< dist -1e-6) (> dist (+ totalLen 1e-6)))
            (princ
              (strcat "\nTarget station " (sds:ptatsta-format-station targetSta)
                      " is outside curve range ["
                      (sds:ptatsta-format-station startSta) " to "
                      (sds:ptatsta-format-station (+ (float startSta) totalLen)) "]."))
           )
           ((sds:ptatsta-layer-locked-p lay)
            (princ (strcat "\nCurrent layer \"" lay "\" is locked. Unlock or switch layers first."))
           )
           (T
            (setq distUse (cond ((< dist 0.0) 0.0) ((> dist totalLen) totalLen) (T dist))
                  pt (vlax-curve-getPointAtDist ent distUse)
                  param (vlax-curve-getParamAtDist ent distUse)
                  deriv (if param (vlax-curve-getFirstDeriv ent param) nil))
            (if (or (null pt) (null deriv))
              (princ "\nCould not evaluate point or tangent at target station.")
              (progn
                (setq tx (float (car deriv))
                      ty (float (cadr deriv))
                      dlen (sqrt (+ (* tx tx) (* ty ty))))
                (if (<= dlen 1e-12)
                  (princ "\nDegenerate zero-length tangent at target station.")
                  (progn
                    (setq ux (/ tx dlen)
                          uy (/ ty dlen)
                          nx (- uy)
                          ny ux
                          ucsX (trans '(1.0 0.0 0.0) 1 0 T)
                          ucsY (trans '(0.0 1.0 0.0) 1 0 T)
                          ucsRot (angle '(0.0 0.0 0.0) ucsX)
                          txtH (sds:ptatsta-textsize)
                          pTarget (list (+ (float (car pt)) (* nx (float off)))
                                        (+ (float (cadr pt)) (* ny (float off)))
                                        0.0)
                          pLbl (list (+ (car pTarget) (float (car ucsX)) (float (car ucsY)))
                                     (+ (cadr pTarget) (float (cadr ucsX)) (float (cadr ucsY)))
                                     0.0)
                          staStr (sds:ptatsta-format-station targetSta)
                          offStr (rtos (float off) 2 2)
                          lblTxt (strcat "STA " staStr " OFF " offStr))
                    (vla-StartUndoMark sds-undo-doc)
                    (setq undo-flag T)
                    (sds:ptatsta-make-point pTarget lay)
                    (sds:ptatsta-make-text pLbl lblTxt txtH ucsRot lay)
                    (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                    (setq undo-flag nil)
                    (princ (strcat "\nPlaced point and label: " lblTxt))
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
