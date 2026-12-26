;;; SDSXSECTLN.lsp — Draw perpendicular cross-section reference lines at regular stations
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:xsect-curve-len (ent / res)
  (setq res (vl-catch-all-apply
              '(lambda ()
                 (vlax-curve-getDistAtParam ent (vlax-curve-getEndParam ent)))))
  (if (or (vl-catch-all-error-p res) (not (numberp res)))
    nil
    res
  )
)

(defun sds:xsect-left-normal (ent dist / par dv tx ty mag)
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

(defun C:SDSXSECTLN (/ *error* old-echo undo-open sel cl-ent total-len
                       interval left-w right-w step-k d pt nvec nx ny pz
                       p-right p-left created sds-undo-doc)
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
      (princ (strcat "\nSDSXSECTLN error: " msg))
    )
    (princ)
  )

  (setq sel (entsel "\nSelect centerline curve: "))
  (cond
    ((null sel)
     (princ "\nNo entity selected.")
    )
    ((null (setq total-len (sds:xsect-curve-len (setq cl-ent (car sel)))))
     (princ "\nSelected object is not a valid curve.")
    )
    ((<= total-len 1e-6)
     (princ "\nSelected curve has zero length.")
    )
    (t
     (setq interval (getreal "\nStation interval <50.0>: "))
     (if (null interval) (setq interval 50.0))
     (setq left-w (getreal "\nLeft half-width <30.0>: "))
     (if (null left-w) (setq left-w 30.0))
     (setq right-w (getreal "\nRight half-width <30.0>: "))
     (if (null right-w) (setq right-w 30.0))

     (if (or (<= interval 0.0) (<= left-w 0.0) (<= right-w 0.0))
       (princ "\nInterval, left half-width, and right half-width must all be positive.")
       (progn
         (setvar "CMDECHO" 0)
         (vla-StartUndoMark sds-undo-doc)
         (setq undo-open t
               step-k    0
               created   0
         )
         (while (<= (setq d (* step-k interval)) (+ total-len 1e-6))
           (if (> d total-len) (setq d total-len))
           (setq pt   (vlax-curve-getPointAtDist cl-ent d)
                 nvec (sds:xsect-left-normal cl-ent d)
           )
           (if (and pt nvec)
             (progn
               (setq nx      (car nvec)
                     ny      (cadr nvec)
                     pz      (if (caddr pt) (caddr pt) 0.0)
                     p-right (list (- (car pt) (* nx right-w))
                                   (- (cadr pt) (* ny right-w))
                                   pz)
                     p-left  (list (+ (car pt) (* nx left-w))
                                   (+ (cadr pt) (* ny left-w))
                                   pz)
               )
               (if (entmakex
                     (list
                       '(0 . "LINE")
                       '(100 . "AcDbEntity")
                       '(100 . "AcDbLine")
                       (cons 10 p-right)
                       (cons 11 p-left)
                     ))
                 (setq created (1+ created))
               )
             )
           )
           (setq step-k (1+ step-k))
         )
         (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
         (setq undo-open nil)
         (princ (strcat "\nCreated " (itoa created) " cross-section line(s)."))
       )
     )
    )
  )

  (if old-echo (setvar "CMDECHO" old-echo))
  (princ)
)

(princ)
