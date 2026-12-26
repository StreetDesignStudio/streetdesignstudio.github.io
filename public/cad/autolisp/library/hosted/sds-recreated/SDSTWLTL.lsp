;;; SDSTWLTL.lsp — Draw Center Two-Way Left-Turn Lane (outer solid + inner skip double yellow)
;;; Reference: MUTCD 11th Ed. (2023) §3B.05 (Two-Way Left-Turn Lane Markings)
;;; Note: Default dimensions are starting values only — governing agency standards apply.
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:twltl-curve-info (ent / ed etype obj ep len)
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

(defun sds:twltl-eval (obj len dist / sp ep param pt deriv dx dy mag altd)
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

(defun sds:twltl-make-pline (pts)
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

(defun sds:twltl-draw-pair (obj totalLen d0 d1 off nSamp / i s sample pt nx ny ptsL ptsR cnt)
  (setq i 0
        ptsL nil
        ptsR nil
        cnt 0
  )
  (while (< i nSamp)
    (setq s (+ d0 (* (- d1 d0) (/ (float i) (float (1- nSamp)))))
          sample (sds:twltl-eval obj totalLen s)
    )
    (if sample
      (setq pt (car sample)
            nx (cadr sample)
            ny (caddr sample)
            ptsL (cons (list (+ (car pt) (* nx off))
                             (+ (cadr pt) (* ny off)))
                       ptsL)
            ptsR (cons (list (- (car pt) (* nx off))
                             (- (cadr pt) (* ny off)))
                       ptsR)
      )
    )
    (setq i (1+ i))
  )
  (if (sds:twltl-make-pline (reverse ptsL)) (setq cnt (1+ cnt)))
  (if (sds:twltl-make-pline (reverse ptsR)) (setq cnt (1+ cnt)))
  cnt
)

(defun C:SDSTWLTL (/ *error* old-cmdecho undo-open sel info obj etype len
                     totalW sep dashL gapL tmp halfW inOff nFull nDash
                     step d dEnd solidCnt dashCnt sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-open
      (progn
        (setq undo-open nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*"))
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

  (setq sel (entsel "\nSelect centerline curve: "))
  (cond
    ((null sel)
     (princ "\nNo centerline curve selected.")
    )
    ((null (setq info (sds:twltl-curve-info (car sel))))
     (princ "\nSelected object is not a valid curve.")
    )
    (T
     (setq obj (car info)
           etype (cadr info)
           len (caddr info)
           tmp (getreal "\nTotal TWLTL width <12.0>: ")
           totalW (if tmp tmp 12.0)
           tmp (getreal "\nDouble-line separation <0.5>: ")
           sep (if tmp tmp 0.5)
           tmp (getreal "\nSkip dash length <10.0>: ")
           dashL (if tmp tmp 10.0)
           tmp (getreal "\nSkip gap length <30.0>: ")
           gapL (if tmp tmp 30.0)
     )
     (cond
       ((or (<= totalW 0.0) (<= sep 0.0) (<= dashL 0.0) (<= gapL 0.0))
        (princ "\nTWLTL width, separation, dash length, and gap length must all be positive.")
       )
       ((>= sep (* 0.5 totalW))
        (princ "\nDouble-line separation must be strictly less than half the TWLTL width.")
       )
       (T
        (setq halfW (* 0.5 totalW)
              inOff (- halfW sep)
              nFull (if (= etype "LINE")
                      2
                      (max 16 (min 120 (+ (fix (/ len 4.0)) 1)))
                    )
              nDash (if (= etype "LINE") 2 5)
              step (+ dashL gapL)
              d 0.0
              dashCnt 0
        )
        (vla-StartUndoMark sds-undo-doc)
        (setq undo-open T)

        ;; Outer continuous solid lines at +W/2 and -W/2
        (setq solidCnt (sds:twltl-draw-pair obj len 0.0 len halfW nFull))

        ;; Inner broken skip dashes at +(W/2 - sep) and -(W/2 - sep)
        (while (< d (- len 1e-6))
          (setq dEnd (min len (+ d dashL)))
          (if (> (- dEnd d) 1e-6)
            (setq dashCnt (+ dashCnt (sds:twltl-draw-pair obj len d dEnd inOff nDash)))
          )
          (setq d (+ d step))
        )

        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-open nil)
        (princ (strcat "\nCreated TWLTL striping (" (itoa solidCnt)
                       " outer solid, " (itoa dashCnt) " inner skip dash(es))."))
       )
     )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
