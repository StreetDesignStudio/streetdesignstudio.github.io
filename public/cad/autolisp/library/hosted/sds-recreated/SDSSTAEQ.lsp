;;; SDSSTAEQ.lsp — Convert between Back and Ahead station values across a station equation
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:staeq-curve-len (ent / res)
  (setq res (vl-catch-all-apply
              '(lambda ()
                 (vlax-curve-getDistAtParam ent (vlax-curve-getEndParam ent)))))
  (if (or (vl-catch-all-error-p res) (not (numberp res)))
    nil
    res
  )
)

(defun sds:staeq-pad2 (n)
  (if (< n 10)
    (strcat "0" (itoa n))
    (itoa n)
  )
)

(defun sds:staeq-fmt-sta (val / neg aval hund remv cents whole frac)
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
          (sds:staeq-pad2 whole) "."
          (sds:staeq-pad2 frac))
)

(defun sds:staeq-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun C:SDSSTAEQ (/ *error* old-echo undo-open sel cl-ent total-len
                     start-sta back-sta ahead-sta raw-pt wcs-pt cp dist
                     raw-sta eff-sta sfx txt-h ucs-rot label sds-undo-doc)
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
      (princ (strcat "\nSDSSTAEQ error: " msg))
    )
    (princ)
  )

  (setq sel (entsel "\nSelect centerline curve: "))
  (cond
    ((null sel)
     (princ "\nNo entity selected.")
    )
    ((null (setq total-len (sds:staeq-curve-len (setq cl-ent (car sel)))))
     (princ "\nSelected object is not a valid curve.")
    )
    ((<= total-len 1e-6)
     (princ "\nSelected curve has zero length.")
    )
    (t
     (setq start-sta (getreal "\nStarting station <0.0>: "))
     (if (null start-sta) (setq start-sta 0.0))
     (setq back-sta (getreal "\nBack equation station: "))
     (if (null back-sta)
       (princ "\nBack equation station is required.")
       (progn
         (setq ahead-sta (getreal "\nAhead equation station: "))
         (if (null ahead-sta)
           (princ "\nAhead equation station is required.")
           (progn
             (setq raw-pt (getpoint "\nPick target point to label: "))
             (if (null raw-pt)
               (princ "\nNo target point selected.")
               (progn
                 (setq wcs-pt  (trans raw-pt 1 0)
                       cp      (vlax-curve-getClosestPointTo cl-ent wcs-pt)
                       dist    (vlax-curve-getDistAtPoint cl-ent cp)
                       raw-sta (+ start-sta dist)
                 )
                 (if (< raw-sta back-sta)
                   (setq eff-sta raw-sta
                         sfx     "BK"
                   )
                   (setq eff-sta (+ ahead-sta (- raw-sta back-sta))
                         sfx     "AH"
                   )
                 )
                 (setq txt-h   (sds:staeq-textsize)
                       ucs-rot (angle '(0.0 0.0 0.0) (trans '(1.0 0.0 0.0) 1 0 T))
                       label   (strcat "STA " (sds:staeq-fmt-sta eff-sta) " " sfx)
                 )

                 (setvar "CMDECHO" 0)
                 (vla-StartUndoMark sds-undo-doc)
                 (setq undo-open t)
                 (entmakex
                   (list
                     '(0 . "TEXT")
                     '(100 . "AcDbEntity")
                     '(100 . "AcDbText")
                     (cons 10 wcs-pt)
                     (cons 40 txt-h)
                     (cons 1 label)
                     (cons 50 ucs-rot)
                   )
                 )
                 (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                 (setq undo-open nil)

                 (princ (strcat "\nEquation: " (sds:staeq-fmt-sta back-sta)
                                " BK = " (sds:staeq-fmt-sta ahead-sta) " AH"))
                 (princ (strcat "\nRaw station: " (sds:staeq-fmt-sta raw-sta)
                                " -> Effective: " label))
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
