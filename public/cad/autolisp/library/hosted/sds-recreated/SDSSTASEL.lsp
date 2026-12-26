;;; SDSSTASEL.lsp — Select all objects whose projection falls within a station range
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:stasel-curve-len (ent / res)
  (setq res (vl-catch-all-apply
              '(lambda ()
                 (vlax-curve-getDistAtParam ent (vlax-curve-getEndParam ent)))))
  (if (or (vl-catch-all-error-p res) (not (numberp res)))
    nil
    res
  )
)

(defun sds:stasel-in-space-p (ed cur-tab in-model / lay410 sp67)
  (setq lay410 (cdr (assoc 410 ed))
        sp67   (cdr (assoc 67 ed))
  )
  (cond
    ((= (type lay410) 'STR) (= (strcase lay410) cur-tab))
    (in-model (or (null sp67) (= sp67 0)))
    (t (= sp67 1))
  )
)

(defun sds:stasel-ref-point (ent ed / et p10 elev)
  (setq p10 (cdr (assoc 10 ed)))
  (if (null p10)
    nil
    (progn
      (setq et (cdr (assoc 0 ed)))
      (cond
        ((= et "LWPOLYLINE")
         (setq elev (if (cdr (assoc 38 ed)) (cdr (assoc 38 ed)) 0.0))
         (trans (list (car p10) (cadr p10) elev) ent 0)
        )
        ((member et '("CIRCLE" "ARC" "INSERT" "TEXT"))
         (trans (list (car p10) (cadr p10) (if (caddr p10) (caddr p10) 0.0)) ent 0)
        )
        (t
         (list (car p10) (cadr p10) (if (caddr p10) (caddr p10) 0.0))
        )
      )
    )
  )
)

(defun sds:stasel-eval (cl-ent ref-pt / cp dist)
  (setq cp (vl-catch-all-apply 'vlax-curve-getClosestPointTo (list cl-ent ref-pt)))
  (if (or (vl-catch-all-error-p cp) (null cp))
    nil
    (progn
      (setq dist (vl-catch-all-apply 'vlax-curve-getDistAtPoint (list cl-ent cp)))
      (if (or (vl-catch-all-error-p dist) (not (numberp dist)))
        nil
        (cons dist (distance ref-pt cp))
      )
    )
  )
)

(defun C:SDSSTASEL (/ *error* old-echo sel cl-ent total-len start-sta
                      sta-a sta-b lo-sta hi-sta max-hw cur-tab in-model
                      out-ss e ed et ref-pt proj sta off cnt)
  (setq old-echo (getvar "CMDECHO"))

  (defun *error* (msg)
    (if old-echo (setvar "CMDECHO" old-echo))
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSSTASEL error: " msg))
    )
    (princ)
  )

  (setq sel (entsel "\nSelect centerline curve: "))
  (cond
    ((null sel)
     (princ "\nNo entity selected.")
    )
    ((null (setq total-len (sds:stasel-curve-len (setq cl-ent (car sel)))))
     (princ "\nSelected object is not a valid curve.")
    )
    ((<= total-len 1e-6)
     (princ "\nSelected curve has zero length.")
    )
    (t
     (setq start-sta (getreal "\nStarting station <0.0>: "))
     (if (null start-sta) (setq start-sta 0.0))
     (setq sta-a (getreal "\nRange start station: "))
     (if (null sta-a)
       (princ "\nRange start station is required.")
       (progn
         (setq sta-b (getreal "\nRange end station: "))
         (if (null sta-b)
           (princ "\nRange end station is required.")
           (progn
             (setq max-hw (getreal "\nMax corridor half-width <60.0>: "))
             (if (null max-hw) (setq max-hw 60.0))
             (if (<= max-hw 0.0)
               (princ "\nCorridor half-width must be greater than zero.")
               (progn
                 (setq lo-sta   (min sta-a sta-b)
                       hi-sta   (max sta-a sta-b)
                       cur-tab  (strcase (getvar "CTAB"))
                       in-model (= cur-tab "MODEL")
                       out-ss   (ssadd)
                       e        (entnext)
                 )
                 (while e
                   (if (not (equal e cl-ent))
                     (progn
                       (setq ed (entget e)
                             et (cdr (assoc 0 ed))
                       )
                       (if (and (not (member et '("VERTEX" "SEQEND" "ATTRIB")))
                                (sds:stasel-in-space-p ed cur-tab in-model))
                         (progn
                           (setq ref-pt (sds:stasel-ref-point e ed))
                           (if ref-pt
                             (progn
                               (setq proj (sds:stasel-eval cl-ent ref-pt))
                               (if proj
                                 (progn
                                   (setq sta (+ start-sta (car proj))
                                         off (cdr proj)
                                   )
                                   (if (and (>= sta (- lo-sta 1e-6))
                                            (<= sta (+ hi-sta 1e-6))
                                            (<= off (+ max-hw 1e-6)))
                                     (ssadd e out-ss)
                                   )
                                 )
                               )
                             )
                           )
                         )
                       )
                     )
                   )
                   (setq e (entnext e))
                 )
                 (setq cnt (sslength out-ss))
                 (if (> cnt 0)
                   (progn
                     (sssetfirst nil out-ss)
                     (princ (strcat "\nSelected " (itoa cnt)
                                    " object(s) between stations "
                                    (rtos lo-sta 2 2) " and " (rtos hi-sta 2 2)
                                    " within +/-" (rtos max-hw 2 2) "."))
                   )
                   (progn
                     (sssetfirst nil nil)
                     (princ "\n0 objects matched the specified station range and corridor width.")
                   )
                 )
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
