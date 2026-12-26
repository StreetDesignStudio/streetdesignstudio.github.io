;;; SDSGRDINT.lsp — Interpolate spot elevation linearly between two known station elevations
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:grdint-curve-len (ent / res)
  (setq res (vl-catch-all-apply
              '(lambda ()
                 (vlax-curve-getDistAtParam ent (vlax-curve-getEndParam ent)))))
  (if (or (vl-catch-all-error-p res) (not (numberp res)))
    nil
    res
  )
)

(defun sds:grdint-pad2 (n)
  (if (< n 10)
    (strcat "0" (itoa n))
    (itoa n)
  )
)

(defun sds:grdint-fmt2 (val / neg aval whole cents)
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
  (strcat (if neg "-" "") (itoa whole) "." (sds:grdint-pad2 cents))
)

(defun sds:grdint-fmt-sta (val / neg aval hund remv cents whole frac)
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
          (sds:grdint-pad2 whole) "."
          (sds:grdint-pad2 frac))
)

(defun sds:grdint-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun sds:grdint-place-spot (cl-ent total-len start-el end-el pct txt-h ucs-rot wcs-pt
                              / cp dist elev label)
  (setq cp     (vlax-curve-getClosestPointTo cl-ent wcs-pt)
        dist   (vlax-curve-getDistAtPoint cl-ent cp)
        elev   (+ start-el (* (- end-el start-el) (/ dist total-len)))
        label  (strcat "EL " (sds:grdint-fmt2 elev)
                       " (" (sds:grdint-fmt2 pct) "%)")
  )
  (entmakex
    (list
      '(0 . "TEXT")
      '(100 . "AcDbEntity")
      '(100 . "AcDbText")
      (cons 10 wcs-pt)
      (cons 40 (float txt-h))
      (cons 1 label)
      (cons 50 (float ucs-rot))
    )
  )
  (princ (strcat "\nSta " (sds:grdint-fmt-sta dist)
                 " | Grade " (sds:grdint-fmt2 pct) "%"
                 " | " label))
  t
)

(defun C:SDSGRDINT (/ *error* old-echo undo-open sel cl-ent total-len
                      start-el end-el pct txt-h ucs-rot pt wcs-pt placed sds-undo-doc)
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
      (princ (strcat "\nSDSGRDINT error: " msg))
    )
    (princ)
  )

  (setq sel (entsel "\nSelect centerline curve: "))
  (cond
    ((null sel)
     (princ "\nNo entity selected.")
    )
    ((null (setq total-len (sds:grdint-curve-len (setq cl-ent (car sel)))))
     (princ "\nSelected object is not a valid curve.")
    )
    ((<= total-len 1e-6)
     (princ "\nSelected curve has zero length.")
    )
    (t
     (setq start-el (getreal "\nStart elevation: "))
     (if (null start-el)
       (princ "\nStart elevation is required.")
       (progn
         (setq end-el (getreal "\nEnd elevation: "))
         (if (null end-el)
           (princ "\nEnd elevation is required.")
           (progn
             (setq pct     (* 100.0 (/ (- end-el start-el) total-len))
                   txt-h   (sds:grdint-textsize)
                   ucs-rot (angle '(0.0 0.0 0.0) (trans '(1.0 0.0 0.0) 1 0 T))
             )
             (setq pt (getpoint "\nPick first target point (Enter to cancel): "))
             (if (null pt)
               (princ "\nNo points picked.")
               (progn
                 (setq wcs-pt (trans pt 1 0))
                 (setvar "CMDECHO" 0)
                 (vla-StartUndoMark sds-undo-doc)
                 (setq undo-open t
                       placed    0
                 )
                 (while wcs-pt
                   (if (sds:grdint-place-spot cl-ent total-len start-el end-el pct txt-h ucs-rot wcs-pt)
                     (setq placed (1+ placed))
                   )
                   (setq pt     (getpoint "\nPick next target point (Enter to finish): ")
                         wcs-pt (if pt (trans pt 1 0) nil)
                   )
                 )
                 (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                 (setq undo-open nil)
                 (princ (strcat "\nCreated " (itoa placed) " interpolated spot elevation label(s)."))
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
