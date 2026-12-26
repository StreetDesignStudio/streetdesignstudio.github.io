;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSSELLEN — Select lines, arcs, and polylines falling within a min/max length range
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:sellen-on-tab-p (ed ctab / tab)
  (setq tab (cdr (assoc 410 ed)))
  (if (null tab)
    T
    (= (strcase tab) (strcase ctab))
  )
)

(defun sds:sellen-curve-len (en / endP dist)
  (setq endP (vl-catch-all-apply 'vlax-curve-getEndParam (list en)))
  (if (or (vl-catch-all-error-p endP) (null endP))
    nil
    (progn
      (setq dist (vl-catch-all-apply 'vlax-curve-getDistAtParam (list en endP)))
      (if (or (vl-catch-all-error-p dist) (null dist)) nil (float dist))
    )
  )
)

(defun C:SDSSELLEN (/ *error* old-ce tmp minLen maxLen swap ctab outSS en ed etype clen cnt)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSSELLEN error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq tmp (getreal "\nMinimum length <0.0>: "))
  (setq minLen (if (null tmp) 0.0 (float tmp)))
  (setq tmp (getreal "\nMaximum length <50.0>: "))
  (setq maxLen (if (null tmp) 50.0 (float tmp)))

  (cond
    ((or (< minLen 0.0) (< maxLen 0.0))
      (princ "\nLengths cannot be negative.")
    )
    (T
      (if (> minLen maxLen)
        (setq swap minLen minLen maxLen maxLen swap)
      )
      (if (<= maxLen 0.0)
        (princ "\nMaximum length must be greater than zero.")
        (progn
          (setq ctab (getvar "CTAB")
                outSS (ssadd)
                cnt 0
                en (entnext)
          )
          (while en
            (setq ed (entget en)
                  etype (cdr (assoc 0 ed))
            )
            (if (and (member etype '("LINE" "ARC" "LWPOLYLINE"))
                     (sds:sellen-on-tab-p ed ctab))
              (progn
                (setq clen (sds:sellen-curve-len en))
                (if (and clen
                         (>= clen (- minLen 1e-9))
                         (<= clen (+ maxLen 1e-9)))
                  (progn
                    (ssadd en outSS)
                    (setq cnt (1+ cnt))
                  )
                )
              )
            )
            (setq en (entnext en))
          )
          (if (> cnt 0)
            (sssetfirst nil outSS)
            (sssetfirst nil nil)
          )
          (princ (strcat "\nSDSSELLEN: Selected " (itoa cnt)
                         " curve(s) in [" (rtos minLen 2 3) ", " (rtos maxLen 2 3) "]."))
        )
      )
    )
  )

  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
