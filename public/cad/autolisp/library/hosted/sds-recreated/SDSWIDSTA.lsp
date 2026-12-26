;;; SDSWIDSTA.lsp — Measure roadway width between two edge curves at regular stations
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:widsta-curve-len (ent / res)
  (setq res (vl-catch-all-apply
              '(lambda ()
                 (vlax-curve-getDistAtParam ent (vlax-curve-getEndParam ent)))))
  (if (or (vl-catch-all-error-p res) (not (numberp res)))
    nil
    res
  )
)

(defun sds:widsta-pad2 (n)
  (if (< n 10)
    (strcat "0" (itoa n))
    (itoa n)
  )
)

(defun sds:widsta-fmt2 (val / neg aval whole cents)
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
  (strcat (if neg "-" "") (itoa whole) "." (sds:widsta-pad2 cents))
)

(defun sds:widsta-fmt-sta (val / neg aval hund remv cents whole frac)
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
          (sds:widsta-pad2 whole) "."
          (sds:widsta-pad2 frac))
)

(defun sds:widsta-lpad (txt width)
  (while (< (strlen txt) width)
    (setq txt (strcat " " txt))
  )
  txt
)

(defun C:SDSWIDSTA (/ *error* old-echo sel-l sel-r left-ent right-ent
                      len-l len-r interval step-k dists d last-d
                      pt-l pt-r w min-w min-sta max-w max-sta sum-w cnt)
  (setq old-echo (getvar "CMDECHO"))

  (defun *error* (msg)
    (if old-echo (setvar "CMDECHO" old-echo))
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSWIDSTA error: " msg))
    )
    (princ)
  )

  (setq sel-l (entsel "\nSelect left edge curve: "))
  (cond
    ((null sel-l)
     (princ "\nNo left edge curve selected.")
    )
    ((null (setq len-l (sds:widsta-curve-len (setq left-ent (car sel-l)))))
     (princ "\nLeft edge object is not a valid curve.")
    )
    ((<= len-l 1e-6)
     (princ "\nLeft edge curve has zero length.")
    )
    (t
     (setq sel-r (entsel "\nSelect right edge curve: "))
     (cond
       ((null sel-r)
        (princ "\nNo right edge curve selected.")
       )
       ((null (setq len-r (sds:widsta-curve-len (setq right-ent (car sel-r)))))
        (princ "\nRight edge object is not a valid curve.")
       )
       ((<= len-r 1e-6)
        (princ "\nRight edge curve has zero length.")
       )
       (t
        (setq interval (getreal "\nSample interval <25.0>: "))
        (if (null interval) (setq interval 25.0))
        (if (<= interval 0.0)
          (princ "\nSample interval must be greater than zero.")
          (progn
            (setq dists  '()
                  step-k 0
                  last-d 0.0
            )
            (while (<= (setq d (* step-k interval)) (+ len-l 1e-6))
              (if (> d len-l) (setq d len-l))
              (setq dists  (cons d dists)
                    last-d d
                    step-k (1+ step-k)
              )
            )
            (if (> (- len-l last-d) 1e-6)
              (setq dists (cons len-l dists))
            )
            (setq dists   (reverse dists)
                  min-w   nil
                  min-sta 0.0
                  max-w   nil
                  max-sta 0.0
                  sum-w   0.0
                  cnt     0
            )
            (princ "\n")
            (princ "\n--- SDS Roadway Width Report ---")
            (princ (strcat "\n"
                           (sds:widsta-lpad "Station" 12) " | "
                           (sds:widsta-lpad "Width" 10)))
            (princ "\n-------------+-----------")
            (foreach d dists
              (setq pt-l (vlax-curve-getPointAtDist left-ent d)
                    pt-r (vlax-curve-getClosestPointTo right-ent pt-l)
              )
              (if (and pt-l pt-r)
                (progn
                  (setq w     (distance pt-l pt-r)
                        sum-w (+ sum-w w)
                        cnt   (1+ cnt)
                  )
                  (if (or (null min-w) (< w min-w))
                    (setq min-w   w
                          min-sta d
                    )
                  )
                  (if (or (null max-w) (> w max-w))
                    (setq max-w   w
                          max-sta d
                    )
                  )
                  (princ (strcat "\n"
                                 (sds:widsta-lpad (sds:widsta-fmt-sta d) 12) " | "
                                 (sds:widsta-lpad (sds:widsta-fmt2 w) 10)))
                )
              )
            )
            (princ "\n-------------+-----------")
            (if (> cnt 0)
              (progn
                (princ (strcat "\nSamples: " (itoa cnt)
                               " | Avg Width: " (sds:widsta-fmt2 (/ sum-w cnt))))
                (princ (strcat "\nMin Width (Pinch Point): " (sds:widsta-fmt2 min-w)
                               " at Sta " (sds:widsta-fmt-sta min-sta)))
                (princ (strcat "\nMax Width: " (sds:widsta-fmt2 max-w)
                               " at Sta " (sds:widsta-fmt-sta max-sta)))
              )
              (princ "\nNo valid width samples could be computed.")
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
