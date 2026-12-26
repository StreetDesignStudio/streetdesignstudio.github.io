;;; SDSBATSTA.lsp — Batch-label Station and Offset for selected signs, ramps, or blocks
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:batsta-curve-len (ent / res)
  (setq res (vl-catch-all-apply
              '(lambda ()
                 (vlax-curve-getDistAtParam ent (vlax-curve-getEndParam ent)))))
  (if (or (vl-catch-all-error-p res) (not (numberp res)))
    nil
    res
  )
)

(defun sds:batsta-pad2 (n)
  (if (< n 10)
    (strcat "0" (itoa n))
    (itoa n)
  )
)

(defun sds:batsta-fmt2 (val / neg aval whole cents)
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
  (strcat (if neg "-" "") (itoa whole) "." (sds:batsta-pad2 cents))
)

(defun sds:batsta-fmt-sta (val / neg aval hund remv cents whole frac)
  (setq neg   (< val 0.0)
        aval  (abs val)
        hund  (fix (/ aval 100.0))
        remv  (- aval (* 100.0 hund))
        cents (fix (+ (* remv 100.0) 0.5))
  )
  (if (>= cents 10000)
    (setq hund  (1+ hund)
          cents (- cents 10000)
    )
  )
  (setq whole (/ cents 100)
        frac  (rem cents 100)
  )
  (strcat (if neg "-" "")
          (itoa hund) "+"
          (sds:batsta-pad2 whole) "."
          (sds:batsta-pad2 frac))
)

(defun sds:batsta-item-pt (ent ed / et p10)
  (setq et  (cdr (assoc 0 ed))
        p10 (cdr (assoc 10 ed))
  )
  (cond
    ((null p10) nil)
    ((= et "INSERT") (trans p10 ent 0))
    (t (list (car p10) (cadr p10) (if (caddr p10) (caddr p10) 0.0)))
  )
)

(defun sds:batsta-label-one (cl-ent start-sta ent txt-h / ed pt cp dist par dv
                                                          tx ty vx vy cross
                                                          off side sta ins label)
  (setq ed (entget ent)
        pt (sds:batsta-item-pt ent ed)
  )
  (if (null pt)
    nil
    (progn
      (setq cp   (vlax-curve-getClosestPointTo cl-ent pt)
            dist (vlax-curve-getDistAtPoint cl-ent cp)
            par  (vlax-curve-getParamAtDist cl-ent dist)
            dv   (vlax-curve-getFirstDeriv cl-ent par)
            tx   (car dv)
            ty   (cadr dv)
            vx   (- (car pt) (car cp))
            vy   (- (cadr pt) (cadr cp))
            off  (distance pt cp)
            cross (- (* tx vy) (* ty vx))
            side (cond
                   ((< off 1e-4) "CL")
                   ((>= cross 0.0) "L")
                   (t "R")
                 )
            sta  (+ start-sta dist)
            ins  (list (+ (car pt) (* 0.5 txt-h))
                       (+ (cadr pt) (* 0.5 txt-h))
                       (if (caddr pt) (caddr pt) 0.0))
            label (strcat "STA " (sds:batsta-fmt-sta sta)
                          " / " (sds:batsta-fmt2 off) " " side)
      )
      (entmakex
        (list
          '(0 . "TEXT")
          '(100 . "AcDbEntity")
          '(100 . "AcDbText")
          (cons 10 ins)
          (cons 40 txt-h)
          (cons 1 label)
          '(50 . 0.0)
        )
      )
    )
  )
)

(defun sds:batsta-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun C:SDSBATSTA (/ *error* old-echo undo-open sel cl-ent total-len
                      start-sta ss def-h txt-h idx placed sds-undo-doc)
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
      (princ (strcat "\nSDSBATSTA error: " msg))
    )
    (princ)
  )

  (setq sel (entsel "\nSelect centerline curve: "))
  (cond
    ((null sel)
     (princ "\nNo centerline selected.")
    )
    ((null (setq total-len (sds:batsta-curve-len (setq cl-ent (car sel)))))
     (princ "\nSelected object is not a valid curve.")
    )
    ((<= total-len 1e-6)
     (princ "\nSelected curve has zero length.")
    )
    (t
     (setq start-sta (getreal "\nStarting station <0.0>: "))
     (if (null start-sta) (setq start-sta 0.0))
     (princ "\nSelect INSERT (block) and POINT entities to label: ")
     (setq ss (ssget '((0 . "INSERT,POINT"))))
     (if (or (null ss) (= (sslength ss) 0))
       (princ "\nNo INSERT or POINT entities selected.")
       (progn
         (setq def-h (sds:batsta-textsize))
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
               (if (sds:batsta-label-one cl-ent start-sta (ssname ss idx) txt-h)
                 (setq placed (1+ placed))
               )
               (setq idx (1+ idx))
             )
             (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
             (setq undo-open nil)
             (princ (strcat "\nPlaced " (itoa placed) " station/offset label(s)."))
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
