;;; SDSSKIP.lsp — Convert a centerline or lane line into MUTCD broken skip dashes
;;; Reference: MUTCD 11th Ed. (2023) §3A.06 & §3B.01 (Broken Line Markings)
;;; Note: Default dimensions are starting values only — governing agency standards apply.
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:skip-curve-info (ent / ed etype lay obj ep len)
  (if ent
    (progn
      (setq ed (entget ent)
            etype (cdr (assoc 0 ed))
            lay (cdr (assoc 8 ed))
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
                (list obj etype lay len)
              )
            )
          )
        )
      )
    )
  )
)

(defun sds:skip-pt-at-dist (obj len dist / param)
  (cond
    ((<= dist 1e-9) (vlax-curve-getStartPoint obj))
    ((>= dist (- len 1e-9)) (vlax-curve-getEndPoint obj))
    (T
     (setq param (vlax-curve-getParamAtDist obj dist))
     (if param
       (vlax-curve-getPointAtParam obj param)
       (vlax-curve-getEndPoint obj)
     )
    )
  )
)

(defun sds:skip-make-pline (pts lay)
  (if (>= (length pts) 2)
    (entmakex
      (append
        (list
          '(0 . "LWPOLYLINE")
          '(100 . "AcDbEntity")
          (cons 8 lay)
          '(100 . "AcDbPolyline")
          (cons 90 (length pts))
          '(70 . 0)
        )
        (mapcar (function (lambda (p) (list 10 (car p) (cadr p)))) pts)
      )
    )
  )
)

(defun C:SDSSKIP (/ *error* old-cmdecho undo-open sel info obj etype srcLay len
                    dashL gapL tmp step nSamp d dEnd i s pt pts created sds-undo-doc)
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

  (setq sel (entsel "\nSelect source curve: "))
  (cond
    ((null sel)
     (princ "\nNo source curve selected.")
    )
    ((null (setq info (sds:skip-curve-info (car sel))))
     (princ "\nSelected object is not a valid curve.")
    )
    (T
     (setq obj (car info)
           etype (cadr info)
           srcLay (caddr info)
           len (cadddr info)
           tmp (getreal "\nDash length <10.0>: ")
           dashL (if tmp tmp 10.0)
           tmp (getreal "\nGap length <30.0>: ")
           gapL (if tmp tmp 30.0)
     )
     (if (or (<= dashL 0.0) (<= gapL 0.0))
       (princ "\nDash length and gap length must be positive.")
       (progn
         (setq step (+ dashL gapL)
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
               (setq pts nil
                     i 0
               )
               (while (< i nSamp)
                 (setq s (+ d (* (- dEnd d) (/ (float i) (float (1- nSamp)))))
                       pt (sds:skip-pt-at-dist obj len s)
                 )
                 (if pt
                   (setq pts (cons (list (car pt) (cadr pt)) pts))
                 )
                 (setq i (1+ i))
               )
               (if (sds:skip-make-pline (reverse pts) srcLay)
                 (setq created (1+ created))
               )
             )
           )
           (setq d (+ d step))
         )

         (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
         (setq undo-open nil)
         (princ (strcat "\nCreated " (itoa created) " skip dash(es) on layer " srcLay "."))
       )
     )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
