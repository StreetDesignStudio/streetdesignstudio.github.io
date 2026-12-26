;;; SDSRUMBLE.lsp — Draw transverse or shoulder rumble strip bars along a curve
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:rumble-curve-info (ent / ed etype obj ep len)
  (if ent
    (progn
      (setq ed (entget ent)
            etype (cdr (assoc 0 ed))
      )
      (if (member etype '("LINE" "LWPOLYLINE" "POLYLINE" "ARC" "ELLIPSE" "SPLINE"))
        (progn
          (setq obj (vlax-ename->vla-object ent)
                ep (vl-catch-all-apply 'vlax-curve-getEndParam (list obj))
          )
          (if (not (vl-catch-all-error-p ep))
            (progn
              (setq len (vl-catch-all-apply 'vlax-curve-getDistAtParam (list obj ep)))
              (if (and (not (vl-catch-all-error-p len))
                       (numberp len)
                       (> len 1e-8))
                (list obj len)
              )
            )
          )
        )
      )
    )
  )
)

(defun sds:rumble-eval (obj len dist / sp ep param pt deriv dx dy mag altd)
  (setq sp (vlax-curve-getStartParam obj)
        ep (vlax-curve-getEndParam obj)
  )
  (cond
    ((<= dist 1e-9)
     (setq param sp
           pt (vlax-curve-getStartPoint obj)
     )
    )
    ((>= dist (- len 1e-9))
     (setq param ep
           pt (vlax-curve-getEndPoint obj)
     )
    )
    (T
     (setq param (vlax-curve-getParamAtDist obj dist))
     (if (null param) (setq param ep))
     (setq pt (vlax-curve-getPointAtParam obj param))
    )
  )
  (setq deriv (vlax-curve-getFirstDeriv obj param)
        dx (car deriv)
        dy (cadr deriv)
        mag (sqrt (+ (* dx dx) (* dy dy)))
  )
  (if (< mag 1e-12)
    (progn
      (setq altd (if (< dist (* 0.5 len))
                   (min len (+ dist 1e-4))
                   (max 0.0 (- dist 1e-4))
                 )
            param (vlax-curve-getParamAtDist obj altd)
      )
      (if param
        (setq deriv (vlax-curve-getFirstDeriv obj param)
              dx (car deriv)
              dy (cadr deriv)
              mag (sqrt (+ (* dx dx) (* dy dy)))
        )
      )
    )
  )
  (if (and pt (> mag 1e-12))
    (list pt (/ (- dy) mag) (/ dx mag))
  )
)

(defun sds:rumble-make-line (pa pb)
  (entmakex
    (list
      '(0 . "LINE")
      '(100 . "AcDbEntity")
      (cons 8 (getvar "CLAYER"))
      '(100 . "AcDbLine")
      (list 10 (car pa) (cadr pa) 0.0)
      (list 11 (car pb) (cadr pb) 0.0)
    )
  )
)

(defun C:SDSRUMBLE (/ *error* old-cmdecho undo-open sel info obj len
                      barLen spacing startTrim endTrim tmp endDist halfBar
                      d dUse sample pt nx ny pa pb created sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-open
      (progn
        (setq undo-open nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and msg
             (not (wcmatch (strcase msg) "*BREAK,*CANCEL*,*EXIT*"))
             (not (= msg "Function cancelled"))
             (not (= msg "quit / exit abort")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        undo-open nil
  )
  (setvar "CMDECHO" 0)

  (setq sel (entsel "\nSelect guide curve: "))
  (cond
    ((null sel)
     (princ "\nNo guide curve selected.")
    )
    ((null (setq info (sds:rumble-curve-info (car sel))))
     (princ "\nSelected object is not a valid curve.")
    )
    (T
     (setq obj (car info)
           len (cadr info)
           tmp (getreal "\nRumble bar length <2.0>: ")
           barLen (if tmp tmp 2.0)
           tmp (getreal "\nBar spacing <1.0>: ")
           spacing (if tmp tmp 1.0)
           tmp (getreal "\nStart trim <0.0>: ")
           startTrim (if tmp tmp 0.0)
           tmp (getreal "\nEnd trim <0.0>: ")
           endTrim (if tmp tmp 0.0)
     )
     (cond
       ((or (<= barLen 0.0) (<= spacing 0.0))
        (princ "\nBar length and spacing must be positive.")
       )
       ((or (< startTrim 0.0) (< endTrim 0.0))
        (princ "\nStart and end trims cannot be negative.")
       )
       ((>= (+ startTrim endTrim) (- len 1e-6))
        (princ "\nSum of start and end trims must be less than curve length.")
       )
       (T
        (setq endDist (- len endTrim)
              halfBar (* 0.5 barLen)
              d startTrim
              created 0
        )
        (vla-StartUndoMark sds-undo-doc)
        (setq undo-open T)

        (while (<= d (+ endDist 1e-6))
          (setq dUse (min endDist d)
                sample (sds:rumble-eval obj len dUse)
          )
          (if sample
            (progn
              (setq pt (car sample)
                    nx (cadr sample)
                    ny (caddr sample)
                    pa (list (- (car pt) (* nx halfBar))
                             (- (cadr pt) (* ny halfBar)))
                    pb (list (+ (car pt) (* nx halfBar))
                             (+ (cadr pt) (* ny halfBar)))
              )
              (if (sds:rumble-make-line pa pb)
                (setq created (1+ created))
              )
            )
          )
          (setq d (+ d spacing))
        )

        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-open nil)
        (princ (strcat "\nCreated " (itoa created) " rumble strip bar(s)."))
       )
     )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
