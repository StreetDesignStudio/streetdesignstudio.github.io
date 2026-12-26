;;; SDSBUSLANE.lsp — Draw bus-only transit lane border with dashed turn-mixing zone skips
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:busln-curve-info (ent / ed etype obj ep len)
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

(defun sds:busln-eval (obj len dist / sp ep param pt deriv dx dy mag altd)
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

(defun sds:busln-sample-span (obj totalLen d0 d1 off nSamp / i s sample pt nx ny pts)
  (setq i 0
        pts nil
  )
  (while (< i nSamp)
    (setq s (+ d0 (* (- d1 d0) (/ (float i) (float (1- nSamp)))))
          sample (sds:busln-eval obj totalLen s)
    )
    (if sample
      (setq pt (car sample)
            nx (cadr sample)
            ny (caddr sample)
            pts (cons (list (+ (car pt) (* nx off))
                            (+ (cadr pt) (* ny off)))
                      pts)
      )
    )
    (setq i (1+ i))
  )
  (reverse pts)
)

(defun sds:busln-make-pline (pts width)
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
          (cons 43 width)
        )
        (mapcar (function (lambda (p) (list 10 (car p) (cadr p)))) pts)
      )
    )
  )
)

(defun C:SDSBUSLANE (/ *error* old-cmdecho undo-open sel info obj etype len
                       laneW mixLen dashL gapL tmp solidEnd nSolid nDash
                       pts d dEnd step solidCnt dashCnt sds-undo-doc)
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

  (setq sel (entsel "\nSelect curb curve: "))
  (cond
    ((null sel)
     (princ "\nNo curb curve selected.")
    )
    ((null (setq info (sds:busln-curve-info (car sel))))
     (princ "\nSelected object is not a valid curve.")
    )
    (T
     (setq obj (car info)
           etype (cadr info)
           len (caddr info)
           tmp (getreal "\nSigned lane width (+Left/-Right) <11.0>: ")
           laneW (if tmp tmp 11.0)
           tmp (getreal "\nMixing-zone length at end <40.0>: ")
           mixLen (if tmp tmp 40.0)
           tmp (getreal "\nDash length <3.0>: ")
           dashL (if tmp tmp 3.0)
           tmp (getreal "\nGap length <9.0>: ")
           gapL (if tmp tmp 9.0)
     )
     (cond
       ((<= (abs laneW) 1e-9)
        (princ "\nLane width must be non-zero.")
       )
       ((< mixLen 0.0)
        (princ "\nMixing-zone length cannot be negative.")
       )
       ((or (<= dashL 0.0) (<= gapL 0.0))
        (princ "\nDash length and gap length must be positive.")
       )
       (T
        (setq solidEnd (max 0.0 (- len mixLen))
              solidCnt 0
              dashCnt 0
              step (+ dashL gapL)
              nDash (if (= etype "LINE") 2 5)
        )
        (vla-StartUndoMark sds-undo-doc)
        (setq undo-open T)

        ;; Solid span [0, solidEnd]
        (if (> solidEnd 1e-6)
          (progn
            (setq nSolid (if (= etype "LINE")
                           2
                           (max 8 (min 120 (+ (fix (/ solidEnd 4.0)) 1)))
                         )
                  pts (sds:busln-sample-span obj len 0.0 solidEnd laneW nSolid)
            )
            (if (sds:busln-make-pline pts 0.67)
              (setq solidCnt 1)
            )
          )
        )

        ;; Dashed mixing-zone span [solidEnd, len]
        (if (< solidEnd (- len 1e-6))
          (progn
            (setq d solidEnd)
            (while (< d (- len 1e-6))
              (setq dEnd (min len (+ d dashL)))
              (if (> (- dEnd d) 1e-6)
                (progn
                  (setq pts (sds:busln-sample-span obj len d dEnd laneW nDash))
                  (if (sds:busln-make-pline pts 0.67)
                    (setq dashCnt (1+ dashCnt))
                  )
                )
              )
              (setq d (+ d step))
            )
          )
        )

        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-open nil)
        (princ (strcat "\nCreated bus lane border (" (itoa solidCnt)
                       " solid segment, " (itoa dashCnt) " mixing-zone dash(es))."))
       )
     )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
