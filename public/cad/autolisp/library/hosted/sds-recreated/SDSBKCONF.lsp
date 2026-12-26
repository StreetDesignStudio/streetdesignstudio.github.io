;;; SDSBKCONF.lsp — Draw paired dashed bike-lane conflict-zone extension across intersection
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:bkconf-curve-info (ent / ed etype obj ep len)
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
                (list obj etype len)
              )
            )
          )
        )
      )
    )
  )
)

(defun sds:bkconf-eval (obj len dist / sp ep param pt deriv dx dy mag altd)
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

(defun sds:bkconf-make-pline (pts)
  (if (>= (length pts) 2)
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
        (mapcar (function (lambda (p) (list 10 (car p) (cadr p)))) pts)
      )
    )
  )
)

(defun C:SDSBKCONF (/ *error* old-cmdecho undo-open sel info obj etype len
                      laneW dashL gapL tmp hw step d dEnd nSamp i s
                      sample pt nx ny ptsL ptsR created sds-undo-doc)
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

  (setq sel (entsel "\nSelect conflict-zone centerline curve: "))
  (cond
    ((null sel)
     (princ "\nNo centerline curve selected.")
    )
    ((null (setq info (sds:bkconf-curve-info (car sel))))
     (princ "\nSelected object is not a valid curve.")
    )
    (T
     (setq obj (car info)
           etype (cadr info)
           len (caddr info)
           tmp (getreal "\nBike lane width <5.0>: ")
           laneW (if tmp tmp 5.0)
           tmp (getreal "\nDash length <2.0>: ")
           dashL (if tmp tmp 2.0)
           tmp (getreal "\nGap length <4.0>: ")
           gapL (if tmp tmp 4.0)
     )
     (if (or (<= laneW 0.0) (<= dashL 0.0) (<= gapL 0.0))
       (princ "\nBike lane width, dash length, and gap length must all be positive.")
       (progn
         (setq hw (* 0.5 laneW)
               step (+ dashL gapL)
               nSamp (if (= etype "LINE") 2 5)
               d 0.0
               created 0
         )
         (vla-StartUndoMark sds-undo-doc)
         (setq undo-open T)

         (while (< d (- len 1e-6))
           (setq dEnd (min len (+ d dashL)))
           (if (> (- dEnd d) 1e-6)
             (progn
               (setq ptsL nil
                     ptsR nil
                     i 0
               )
               (while (< i nSamp)
                 (setq s (+ d (* (- dEnd d) (/ (float i) (float (1- nSamp)))))
                       sample (sds:bkconf-eval obj len s)
                 )
                 (if sample
                   (setq pt (car sample)
                         nx (cadr sample)
                         ny (caddr sample)
                         ptsL (cons (list (+ (car pt) (* nx hw))
                                          (+ (cadr pt) (* ny hw)))
                                    ptsL)
                         ptsR (cons (list (- (car pt) (* nx hw))
                                          (- (cadr pt) (* ny hw)))
                                    ptsR)
                   )
                 )
                 (setq i (1+ i))
               )
               (if (sds:bkconf-make-pline (reverse ptsL))
                 (setq created (1+ created))
               )
               (if (sds:bkconf-make-pline (reverse ptsR))
                 (setq created (1+ created))
               )
             )
           )
           (setq d (+ d step))
         )

         (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
         (setq undo-open nil)
         (princ (strcat "\nCreated " (itoa created) " bike-lane conflict dash segment(s)."))
       )
     )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
