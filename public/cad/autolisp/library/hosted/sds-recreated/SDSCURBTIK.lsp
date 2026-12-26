;;; SDSCURBTIK.lsp — Project centerline station ticks perpendicularly onto both curb faces
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:curbtik-curve-len (ent / res)
  (setq res (vl-catch-all-apply
              '(lambda ()
                 (vlax-curve-getDistAtParam ent (vlax-curve-getEndParam ent)))))
  (if (or (vl-catch-all-error-p res) (not (numberp res)))
    nil
    res
  )
)

(defun sds:curbtik-left-normal (ent dist / par dv tx ty mag)
  (setq par (vlax-curve-getParamAtDist ent dist)
        dv  (vlax-curve-getFirstDeriv ent par)
        tx  (car dv)
        ty  (cadr dv)
        mag (sqrt (+ (* tx tx) (* ty ty)))
  )
  (if (> mag 1e-9)
    (list (/ (- ty) mag) (/ tx mag))
    nil
  )
)

(defun sds:curbtik-make-tick (base-pt dx dy tick-len / pz end-pt)
  (setq pz     (if (caddr base-pt) (caddr base-pt) 0.0)
        end-pt (list (+ (car base-pt) (* dx tick-len))
                     (+ (cadr base-pt) (* dy tick-len))
                     pz)
  )
  (entmakex
    (list
      '(0 . "LINE")
      '(100 . "AcDbEntity")
      '(100 . "AcDbLine")
      (cons 10 base-pt)
      (cons 11 end-pt)
    )
  )
)

(defun C:SDSCURBTIK (/ *error* old-echo undo-open sel-cl sel-l sel-r
                       cl-ent left-ent right-ent cl-len l-len r-len
                       interval tick-len step-k d pt nvec nx ny c-l c-r ticks sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq old-echo  (getvar "CMDECHO")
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
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSCURBTIK error: " msg))
    )
    (princ)
  )

  (setq sel-cl (entsel "\nSelect centerline curve: "))
  (cond
    ((null sel-cl)
     (princ "\nNo centerline selected.")
    )
    ((null (setq cl-len (sds:curbtik-curve-len (setq cl-ent (car sel-cl)))))
     (princ "\nCenterline object is not a valid curve.")
    )
    ((<= cl-len 1e-6)
     (princ "\nCenterline curve has zero length.")
    )
    (t
     (setq sel-l (entsel "\nSelect left curb curve: "))
     (cond
       ((null sel-l)
        (princ "\nNo left curb selected.")
       )
       ((null (setq l-len (sds:curbtik-curve-len (setq left-ent (car sel-l)))))
        (princ "\nLeft curb object is not a valid curve.")
       )
       ((<= l-len 1e-6)
        (princ "\nLeft curb curve has zero length.")
       )
       (t
        (setq sel-r (entsel "\nSelect right curb curve: "))
        (cond
          ((null sel-r)
           (princ "\nNo right curb selected.")
          )
          ((null (setq r-len (sds:curbtik-curve-len (setq right-ent (car sel-r)))))
           (princ "\nRight curb object is not a valid curve.")
          )
          ((<= r-len 1e-6)
           (princ "\nRight curb curve has zero length.")
          )
          (t
           (setq interval (getreal "\nStation interval <50.0>: "))
           (if (null interval) (setq interval 50.0))
           (setq tick-len (getreal "\nTick length <2.0>: "))
           (if (null tick-len) (setq tick-len 2.0))
           (if (or (<= interval 0.0) (<= tick-len 0.0))
             (princ "\nStation interval and tick length must both be positive.")
             (progn
               (setvar "CMDECHO" 0)
               (vla-StartUndoMark sds-undo-doc)
               (setq undo-open t
                     step-k    0
                     ticks     0
               )
               (while (<= (setq d (* step-k interval)) (+ cl-len 1e-6))
                 (if (> d cl-len) (setq d cl-len))
                 (setq pt   (vlax-curve-getPointAtDist cl-ent d)
                       nvec (sds:curbtik-left-normal cl-ent d)
                 )
                 (if (and pt nvec)
                   (progn
                     (setq nx  (car nvec)
                           ny  (cadr nvec)
                           c-l (vlax-curve-getClosestPointTo left-ent pt)
                           c-r (vlax-curve-getClosestPointTo right-ent pt)
                     )
                     (if (and c-l (sds:curbtik-make-tick c-l nx ny tick-len))
                       (setq ticks (1+ ticks))
                     )
                     (if (and c-r (sds:curbtik-make-tick c-r (- nx) (- ny) tick-len))
                       (setq ticks (1+ ticks))
                     )
                   )
                 )
                 (setq step-k (1+ step-k))
               )
               (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
               (setq undo-open nil)
               (princ (strcat "\nCreated " (itoa ticks) " curb station tick(s)."))
             )
           )
          )
        )
       )
     )
    )
  )

  (if old-echo (setvar "CMDECHO" old-echo))
  (princ)
)

(princ)
