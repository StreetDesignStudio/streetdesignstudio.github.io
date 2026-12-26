;;; SDSSTASEG.lsp — Tabulate station-to-station delta distances between picked points
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:staseg-curve-len (ent / res)
  (setq res (vl-catch-all-apply
              '(lambda ()
                 (vlax-curve-getDistAtParam ent (vlax-curve-getEndParam ent)))))
  (if (or (vl-catch-all-error-p res) (not (numberp res)))
    nil
    res
  )
)

(defun sds:staseg-pad2 (n)
  (if (< n 10)
    (strcat "0" (itoa n))
    (itoa n)
  )
)

(defun sds:staseg-fmt-sta (val / neg aval hund remv cents whole frac)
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
          (itoa hund)
          "+"
          (sds:staseg-pad2 whole)
          "."
          (sds:staseg-pad2 frac)
  )
)

(defun sds:staseg-fmt-num (val / neg aval cents whole frac)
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
  (strcat (if neg "-" "")
          (itoa whole)
          "."
          (sds:staseg-pad2 cents)
  )
)

(defun sds:staseg-lpad (txt width)
  (while (< (strlen txt) width)
    (setq txt (strcat " " txt))
  )
  txt
)

(defun sds:staseg-project (ent pt / cp dist)
  (setq cp (vl-catch-all-apply 'vlax-curve-getClosestPointTo (list ent pt)))
  (if (or (vl-catch-all-error-p cp) (null cp))
    nil
    (progn
      (setq dist (vl-catch-all-apply 'vlax-curve-getDistAtPoint (list ent cp)))
      (if (or (vl-catch-all-error-p dist) (not (numberp dist)))
        nil
        dist
      )
    )
  )
)

(defun C:SDSSTASEG (/ *error* old-echo sel cl-ent total-len start-sta
                      pts raw-pt wcs-pt dist sta rows first-sta prev-sta
                      idx delta cum-dist span-dist)
  (setq old-echo (getvar "CMDECHO"))

  (defun *error* (msg)
    (if old-echo (setvar "CMDECHO" old-echo))
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSSTASEG error: " msg))
    )
    (princ)
  )

  (setq sel (entsel "\nSelect centerline curve: "))
  (cond
    ((null sel)
     (princ "\nNo entity selected.")
    )
    ((null (setq total-len (sds:staseg-curve-len (setq cl-ent (car sel)))))
     (princ "\nSelected object is not a valid curve.")
    )
    ((<= total-len 1e-6)
     (princ "\nSelected curve has zero length.")
    )
    (t
     (setq start-sta (getreal "\nStarting station <0.0>: "))
     (if (null start-sta) (setq start-sta 0.0))

     (setq pts '())
     (while (setq raw-pt (getpoint
                           (strcat "\nPick corridor point #"
                                   (itoa (1+ (length pts)))
                                   " (Enter to finish): ")))
       (setq wcs-pt (trans raw-pt 1 0)
             dist   (sds:staseg-project cl-ent wcs-pt)
       )
       (if dist
         (setq pts (cons (+ start-sta dist) pts))
         (princ "\nUnable to project picked point onto centerline.")
       )
     )
     (setq pts (reverse pts))

     (if (< (length pts) 2)
       (princ "\nAt least 2 points are required to tabulate station deltas.")
       (progn
         (setq first-sta (car pts)
               prev-sta  nil
               idx       0
         )
         (princ "\n")
         (princ "\n--- SDS Station Segment Table ---")
         (princ (strcat "\n"
                        (sds:staseg-lpad "Pt#" 4) " | "
                        (sds:staseg-lpad "Station" 12) " | "
                        (sds:staseg-lpad "Delta" 11) " | "
                        (sds:staseg-lpad "Cumulative" 12)))
         (princ "\n-----+--------------+-------------+-------------")
         (foreach sta pts
           (setq idx      (1+ idx)
                 delta    (if prev-sta (- sta prev-sta) 0.0)
                 cum-dist (- sta first-sta)
           )
           (princ (strcat "\n"
                          (sds:staseg-lpad (itoa idx) 4) " | "
                          (sds:staseg-lpad (sds:staseg-fmt-sta sta) 12) " | "
                          (sds:staseg-lpad
                            (if prev-sta (sds:staseg-fmt-num delta) "--")
                            11)
                          " | "
                          (sds:staseg-lpad (sds:staseg-fmt-num cum-dist) 12)))
           (setq prev-sta sta)
         )
         (setq span-dist (abs (- prev-sta first-sta)))
         (princ "\n-----+--------------+-------------+-------------")
         (princ (strcat "\nTotal span (" (itoa (length pts)) " points): "
                        (sds:staseg-fmt-num span-dist)
                        "  (Net delta: "
                        (sds:staseg-fmt-num (- prev-sta first-sta)) ")"))
       )
     )
    )
  )

  (if old-echo (setvar "CMDECHO" old-echo))
  (princ)
)

(princ)
