;;; SDSMIDLEN.lsp — Place exact curve or segment length label at midpoint
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:midlen-pad2 (n)
  (if (< n 10)
    (strcat "0" (itoa n))
    (itoa n)
  )
)

(defun sds:midlen-fmt2 (val / neg aval whole cents)
  (setq neg   (< val 0.0)
        aval  (abs val)
        whole (fix aval)
        cents (fix (+ (* (- aval whole) 100.0) 0.5))
  )
  (if (>= cents 100)
    (setq whole (1+ whole)
          cents (- cents 100)
    )
  )
  (strcat (if neg "-" "") (itoa whole) "." (sds:midlen-pad2 cents))
)

(defun sds:midlen-readable-ang (ang / two-pi half-pi)
  (setq two-pi  (* 2.0 pi)
        half-pi (* 0.5 pi)
  )
  (while (< ang 0.0) (setq ang (+ ang two-pi)))
  (while (>= ang two-pi) (setq ang (- ang two-pi)))
  (if (and (> ang (+ half-pi 1e-6)) (<= ang (+ (* 1.5 pi) 1e-6)))
    (setq ang (- ang pi))
  )
  (if (< ang 0.0) (setq ang (+ ang two-pi)))
  ang
)

(defun sds:midlen-label-curve (ent txt-h / end-p total-len half-d mid-pt
                                           mid-p deriv ang rot norm-ang
                                           ins label)
  (setq end-p (vl-catch-all-apply 'vlax-curve-getEndParam (list ent)))
  (if (or (vl-catch-all-error-p end-p) (not (numberp end-p)))
    nil
    (progn
      (setq total-len (vl-catch-all-apply
                        'vlax-curve-getDistAtParam (list ent end-p)))
      (if (or (vl-catch-all-error-p total-len)
              (not (numberp total-len))
              (<= total-len 1e-6))
        nil
        (progn
          (setq half-d (* 0.5 total-len)
                mid-pt (vlax-curve-getPointAtDist ent half-d)
                mid-p  (vlax-curve-getParamAtDist ent half-d)
                deriv  (vlax-curve-getFirstDeriv ent mid-p)
                ang    (if (and deriv
                                (> (+ (* (car deriv) (car deriv))
                                      (* (cadr deriv) (cadr deriv)))
                                   1e-12))
                         (atan (cadr deriv) (car deriv))
                         0.0
                       )
                rot    (sds:midlen-readable-ang ang)
                norm-ang (+ rot (* 0.5 pi))
                ins    (list (+ (car mid-pt) (* 0.6 txt-h (cos norm-ang)))
                             (+ (cadr mid-pt) (* 0.6 txt-h (sin norm-ang)))
                             (if (caddr mid-pt) (caddr mid-pt) 0.0))
                label  (strcat (sds:midlen-fmt2 total-len) " FT")
          )
          (entmakex
            (list
              '(0 . "TEXT")
              '(100 . "AcDbEntity")
              '(100 . "AcDbText")
              (cons 10 ins)
              (cons 40 txt-h)
              (cons 1 label)
              (cons 50 rot)
              '(72 . 1)
              (cons 11 ins)
              '(100 . "AcDbText")
              '(73 . 2)
            )
          )
        )
      )
    )
  )
)

(defun sds:midlen-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun C:SDSMIDLEN (/ *error* old-echo undo-open ss def-h txt-h idx placed sds-undo-doc)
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
      (princ (strcat "\nSDSMIDLEN error: " msg))
    )
    (princ)
  )

  (princ "\nSelect LINE, ARC, LWPOLYLINE, or SPLINE entities: ")
  (setq ss (ssget '((0 . "LINE,ARC,LWPOLYLINE,SPLINE"))))
  (cond
    ((or (null ss) (= (sslength ss) 0))
     (princ "\nNo eligible curves selected.")
    )
    (t
     (setq def-h (sds:midlen-textsize))
     (setq txt-h (getreal (strcat "\nText height <" (rtos def-h 2 2) ">: ")))
     (if (null txt-h) (setq txt-h def-h))
     (if (<= txt-h 0.0)
       (princ "\nText height must be greater than zero.")
       (progn
         (setvar "CMDECHO" 0)
         (vla-StartUndoMark sds-undo-doc)
         (setq undo-open t
               placed    0
               idx       0
         )
         (while (< idx (sslength ss))
           (if (sds:midlen-label-curve (ssname ss idx) txt-h)
             (setq placed (1+ placed))
           )
           (setq idx (1+ idx))
         )
         (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
         (setq undo-open nil)
         (princ (strcat "\nCreated " (itoa placed) " midpoint length label(s)."))
       )
     )
    )
  )

  (if old-echo (setvar "CMDECHO" old-echo))
  (princ)
)

(princ)
