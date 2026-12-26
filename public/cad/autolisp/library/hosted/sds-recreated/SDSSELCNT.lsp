;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSSELCNT — Report breakdown of selected objects by entity type and layer
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:selcnt-extract-records (ss / pos ed rawType rawLay records)
  (setq records nil
        pos (sslength ss)
  )
  (while (> pos 0)
    (setq pos (1- pos)
          ed (entget (ssname ss pos))
          rawType (cdr (assoc 0 ed))
          rawLay (cdr (assoc 8 ed))
          records (cons
                    (list pos
                          (if (= (type rawType) 'STR) rawType "UNKNOWN")
                          (if (= (type rawLay) 'STR) rawLay "0")
                    )
                    records
                  )
    )
  )
  records
)

(defun sds:selcnt-sort-pairs (pairs)
  (vl-sort pairs
    '(lambda (left right / kLeft kRight)
       (setq kLeft (strcase (cdr left))
             kRight (strcase (cdr right))
       )
       (if (= kLeft kRight)
         (< (car left) (car right))
         (< kLeft kRight)
       )
     )
  )
)

(defun sds:selcnt-group-runs (sortedPairs / activeKey activeCnt runs item curVal)
  (setq runs nil
        activeKey nil
        activeCnt 0
  )
  (foreach item sortedPairs
    (setq curVal (cdr item))
    (cond
      ((null activeKey)
        (setq activeKey curVal
              activeCnt 1
        )
      )
      ((= (strcase curVal) (strcase activeKey))
        (setq activeCnt (1+ activeCnt))
      )
      (T
        (setq runs (cons (cons activeKey activeCnt) runs)
              activeKey curVal
              activeCnt 1
        )
      )
    )
  )
  (if activeKey
    (setq runs (cons (cons activeKey activeCnt) runs))
  )
  (reverse runs)
)

(defun sds:selcnt-tally-column (records fieldPos / indexed sorted rec)
  (setq indexed nil)
  (foreach rec records
    (setq indexed (cons (cons (car rec) (nth fieldPos rec)) indexed))
  )
  (setq sorted (sds:selcnt-sort-pairs indexed))
  (sds:selcnt-group-runs sorted)
)

(defun sds:selcnt-pad-right (text width / buf)
  (setq buf text)
  (while (< (strlen buf) width)
    (setq buf (strcat buf " "))
  )
  buf
)

(defun sds:selcnt-pad-left (text width / buf)
  (setq buf text)
  (while (< (strlen buf) width)
    (setq buf (strcat " " buf))
  )
  buf
)

(defun sds:selcnt-make-rule (width / rule)
  (setq rule "")
  (while (< (strlen rule) width)
    (setq rule (strcat rule "-"))
  )
  rule
)

(defun sds:selcnt-calc-colw (rows minW / best item curW)
  (setq best minW)
  (foreach item rows
    (setq curW (+ (strlen (car item)) 2))
    (if (> curW best)
      (setq best curW)
    )
  )
  best
)

(defun sds:selcnt-format-pct (part total / pct)
  (if (> total 0)
    (progn
      (setq pct (* 100.0 (/ (float part) (float total))))
      (strcat (rtos pct 2 1) "%")
    )
    "0.0%"
  )
)

(defun sds:selcnt-render-section (heading colTitle rows total / colW cntW pctW bar entry)
  (setq colW (sds:selcnt-calc-colw rows 16)
        cntW 8
        pctW 9
        bar (sds:selcnt-make-rule (+ colW cntW pctW 4))
  )
  (princ (strcat "\n\n  " heading " (" (itoa (length rows)) " distinct)"))
  (princ (strcat "\n  "
                 (sds:selcnt-pad-right colTitle colW) "  "
                 (sds:selcnt-pad-left "Count" cntW) "  "
                 (sds:selcnt-pad-left "Share" pctW)
         )
  )
  (princ (strcat "\n  " bar))
  (foreach entry rows
    (princ (strcat "\n  "
                   (sds:selcnt-pad-right (car entry) colW) "  "
                   (sds:selcnt-pad-left (itoa (cdr entry)) cntW) "  "
                   (sds:selcnt-pad-left (sds:selcnt-format-pct (cdr entry) total) pctW)
           )
    )
  )
)

(defun C:SDSSELCNT (/ *error* old-ce ss records total typeSummary layerSummary)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSSELCNT error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (princ "\nSelect objects to audit by entity type and layer: ")
  (setq ss (ssget))
  (if (null ss)
    (princ "\nSDSSELCNT: Selection is empty; no summary generated.")
    (progn
      (setq records (sds:selcnt-extract-records ss)
            total (length records)
            typeSummary (sds:selcnt-tally-column records 1)
            layerSummary (sds:selcnt-tally-column records 2)
      )
      (princ "\n=== SDSSELCNT Selection Inventory ===")
      (sds:selcnt-render-section "By Entity Type" "Entity Type" typeSummary total)
      (sds:selcnt-render-section "By Layer" "Layer Name" layerSummary total)
      (princ (strcat "\n\n  Summary: " (itoa total) " object(s) across "
                     (itoa (length typeSummary)) " distinct type(s) and "
                     (itoa (length layerSummary)) " distinct layer(s)."
             )
      )
    )
  )

  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
