; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R062
; Command : C:SDSSTATICK
; Title   : Place perpendicular station ticks and 0+00 labels along centerline
; Usage   : Run SDSSTATICK, pick centerline curve, enter start station,
;           station interval, tick half-length, and text height.

(vl-load-com)

(defun sds:statick-layer-locked-p (lay / tbl flg)
  (and lay
       (= (type lay) 'STR)
       (setq tbl (tblsearch "LAYER" lay))
       (setq flg (cdr (assoc 70 tbl)))
       (= 4 (logand 4 flg))
  )
)

(defun sds:statick-is-curve-p (ent / ed etype)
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

(defun sds:statick-format-station (sta / neg aval hundreds remVal remStr)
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

(defun sds:statick-readable-angle (ang / two-pi half-pi)
  (setq two-pi (* 2.0 pi)
        half-pi (/ pi 2.0))
  (while (< ang 0.0) (setq ang (+ ang two-pi)))
  (while (>= ang two-pi) (setq ang (- ang two-pi)))
  (if (and (> ang (+ half-pi 1e-6)) (<= ang (+ (* 1.5 pi) 1e-6)))
    (setq ang (- ang pi))
  )
  (while (< ang 0.0) (setq ang (+ ang two-pi)))
  ang
)

(defun sds:statick-make-line (p1 p2 lay)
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

(defun sds:statick-make-text (pt txt h rot lay)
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

(defun sds:statick-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun c:SDSSTATICK (/ *error* old-cmdecho old-dimzin undo-flag
                       sel ent startSta interval tickHalf defH txtH
                       endParam totalLen lay k d dUse pt param deriv
                       tx ty dlen ux uy nx ny pA pB pLbl rot cnt sds-undo-doc)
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
    ((not (sds:statick-is-curve-p (setq ent (car sel))))
     (princ "\nSelected object is not a supported centerline curve.")
    )
    (T
     (setq startSta (getreal "\nStarting station <0.0>: "))
     (if (null startSta) (setq startSta 0.0))
     (setq interval (getreal "\nStation interval <100.0>: "))
     (if (null interval) (setq interval 100.0))
     (setq tickHalf (getreal "\nTick half-length <3.0>: "))
     (if (null tickHalf) (setq tickHalf 3.0))
     (setq defH (sds:statick-textsize))
     (setq txtH (getreal (strcat "\nText height <" (rtos defH 2 2) ">: ")))
     (if (null txtH) (setq txtH defH))
     (setq lay (getvar "CLAYER"))
     (cond
       ((<= interval 0.0)
        (princ "\nStation interval must be greater than 0.")
       )
       ((<= tickHalf 0.0)
        (princ "\nTick half-length must be greater than 0.")
       )
       ((<= txtH 0.0)
        (princ "\nText height must be greater than 0.")
       )
       ((sds:statick-layer-locked-p lay)
        (princ (strcat "\nCurrent layer \"" lay "\" is locked. Unlock or switch layers first."))
       )
       (T
        (setq endParam (vlax-curve-getEndParam ent)
              totalLen (vlax-curve-getDistAtParam ent endParam))
        (if (or (null totalLen) (<= totalLen 1e-9))
          (princ "\nSelected centerline has zero length.")
          (progn
            (vla-StartUndoMark sds-undo-doc)
            (setq undo-flag T
                  k 0
                  cnt 0)
            (while (<= (setq d (* (float k) (float interval))) (+ totalLen 1e-6))
              (setq dUse (if (> d totalLen) totalLen d)
                    pt (vlax-curve-getPointAtDist ent dUse)
                    param (vlax-curve-getParamAtDist ent dUse)
                    deriv (if param (vlax-curve-getFirstDeriv ent param) nil))
              (if (and pt deriv)
                (progn
                  (setq tx (float (car deriv))
                        ty (float (cadr deriv))
                        dlen (sqrt (+ (* tx tx) (* ty ty))))
                  (if (> dlen 1e-12)
                    (progn
                      (setq ux (/ tx dlen)
                            uy (/ ty dlen)
                            nx (- uy)
                            ny ux
                            pA (list (- (float (car pt)) (* nx (float tickHalf)))
                                     (- (float (cadr pt)) (* ny (float tickHalf)))
                                     0.0)
                            pB (list (+ (float (car pt)) (* nx (float tickHalf)))
                                     (+ (float (cadr pt)) (* ny (float tickHalf)))
                                     0.0)
                            pLbl (list (+ (float (car pt)) (* nx (+ (float tickHalf) (* 0.6 (float txtH)))))
                                       (+ (float (cadr pt)) (* ny (+ (float tickHalf) (* 0.6 (float txtH)))))
                                       0.0)
                            rot (sds:statick-readable-angle (atan ny nx)))
                      (sds:statick-make-line pA pB lay)
                      (sds:statick-make-text
                        pLbl
                        (sds:statick-format-station (+ (float startSta) dUse))
                        (float txtH)
                        rot
                        lay
                      )
                      (setq cnt (1+ cnt))
                    )
                  )
                )
              )
              (setq k (1+ k))
            )
            (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
            (setq undo-flag nil)
            (princ (strcat "\nPlaced " (itoa cnt) " station tick(s) and label(s)."))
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
