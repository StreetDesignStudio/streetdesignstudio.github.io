;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSSTRPQTY — Striping linear-feet takeoff grouped by layer and solid vs skip linetype
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:strpq-measure-len (ename / ep d)
  (setq ep (vl-catch-all-apply 'vlax-curve-getEndParam (list ename)))
  (if (and (not (vl-catch-all-error-p ep)) (numberp ep))
    (progn
      (setq d (vl-catch-all-apply 'vlax-curve-getDistAtParam (list ename ep)))
      (if (and (not (vl-catch-all-error-p d)) (numberp d))
        (abs (float d))
        0.0
      )
    )
    0.0
  )
)

(defun sds:strpq-resolve-lt (ed layName / rawLt ltUp layDef layLt)
  (setq rawLt (cdr (assoc 6 ed)))
  (if (= (type rawLt) 'STR)
    (setq ltUp (strcase rawLt))
    (setq ltUp "")
  )
  (if (or (= ltUp "") (= ltUp "BYLAYER"))
    (progn
      (setq layDef (tblsearch "LAYER" layName))
      (if layDef
        (setq layLt (cdr (assoc 6 layDef)))
        (setq layLt nil)
      )
      (if (and (= (type layLt) 'STR) (> (strlen layLt) 0))
        (setq ltUp (strcase layLt))
        (setq ltUp "CONTINUOUS")
      )
    )
  )
  ltUp
)

(defun sds:strpq-dashed-p (ltUp)
  (if (wcmatch ltUp "*DASH*,*SKIP*,*HIDDEN*,*CENTER*") T nil)
)

(defun sds:strpq-collect (ss ratio / total pos ename ed layName effLt grossLen solidLen dashLen netLen items)
  (setq total (sslength ss)
        pos 0
        items nil)
  (while (< pos total)
    (setq ename (ssname ss pos)
          ed (entget ename)
          layName (cdr (assoc 8 ed)))
    (if (not (= (type layName) 'STR))
      (setq layName "0")
    )
    (setq effLt (sds:strpq-resolve-lt ed layName)
          grossLen (sds:strpq-measure-len ename))
    (if (sds:strpq-dashed-p effLt)
      (setq solidLen 0.0
            dashLen grossLen
            netLen (* grossLen ratio))
      (setq solidLen grossLen
            dashLen 0.0
            netLen grossLen)
    )
    (setq items (cons (list pos layName solidLen dashLen netLen) items)
          pos (1+ pos))
  )
  items
)

(defun sds:strpq-sort-items (items)
  (vl-sort items
    '(lambda (a b)
       (if (= (cadr a) (cadr b))
         (< (car a) (car b))
         (< (cadr a) (cadr b))
       )
     )
  )
)

(defun sds:strpq-summarize-layers (ordered / remVal rec curLay curCnt curSolid curDash curNet out)
  (setq remVal ordered
        curLay nil
        curCnt 0
        curSolid 0.0
        curDash 0.0
        curNet 0.0
        out nil)
  (while remVal
    (setq rec (car remVal)
          remVal (cdr remVal))
    (if (and curLay (= curLay (cadr rec)))
      (setq curCnt (1+ curCnt)
            curSolid (+ curSolid (caddr rec))
            curDash (+ curDash (nth 3 rec))
            curNet (+ curNet (nth 4 rec)))
      (progn
        (if curLay
          (setq out (cons (list curLay curCnt curSolid curDash curNet) out))
        )
        (setq curLay (cadr rec)
              curCnt 1
              curSolid (caddr rec)
              curDash (nth 3 rec)
              curNet (nth 4 rec))
      )
    )
  )
  (if curLay
    (setq out (cons (list curLay curCnt curSolid curDash curNet) out))
  )
  (reverse out)
)

(defun sds:strpq-rpad (txt width / out)
  (setq out txt)
  (while (< (strlen out) width)
    (setq out (strcat out " "))
  )
  out
)

(defun sds:strpq-lpad (txt width / out)
  (setq out txt)
  (while (< (strlen out) width)
    (setq out (strcat " " out))
  )
  out
)

(defun sds:strpq-render-report (rows ratio / totCnt totSolid totDash totNet row share)
  (setq totCnt 0
        totSolid 0.0
        totDash 0.0
        totNet 0.0)
  (foreach row rows
    (setq totCnt (+ totCnt (cadr row))
          totSolid (+ totSolid (caddr row))
          totDash (+ totDash (nth 3 row))
          totNet (+ totNet (nth 4 row)))
  )
  (princ "\n==============================================================================")
  (princ (strcat "\n SDSSTRPQTY — Striping Takeoff (Skip Paint Ratio: " (rtos ratio 2 2) ")"))
  (princ "\n==============================================================================")
  (princ "\n Layer                     Qty   Solid LF  Gross Dash LF   Net Paint LF  Share")
  (princ "\n -----------------------------------------------------------------------------")
  (foreach row rows
    (setq share (if (> totNet 0.0) (* 100.0 (/ (nth 4 row) totNet)) 0.0))
    (princ
      (strcat "\n "
              (sds:strpq-rpad (car row) 24)
              (sds:strpq-lpad (itoa (cadr row)) 6)
              (sds:strpq-lpad (rtos (caddr row) 2 2) 11)
              (sds:strpq-lpad (rtos (nth 3 row) 2 2) 15)
              (sds:strpq-lpad (rtos (nth 4 row) 2 2) 15)
              (sds:strpq-lpad (strcat (rtos share 2 1) "%") 7))
    )
  )
  (princ "\n -----------------------------------------------------------------------------")
  (princ
    (strcat "\n "
            (sds:strpq-rpad "GRAND TOTAL" 24)
            (sds:strpq-lpad (itoa totCnt) 6)
            (sds:strpq-lpad (rtos totSolid 2 2) 11)
            (sds:strpq-lpad (rtos totDash 2 2) 15)
            (sds:strpq-lpad (rtos totNet 2 2) 15)
            (sds:strpq-lpad "100.0%" 7))
  )
  (princ (strcat "\n Grand Total Net Painted LF: " (rtos totNet 2 2) " LF"))
  (princ "\n==============================================================================")
)

(defun C:SDSSTRPQTY (/ *error* old-ce ss rawRatio ratio records ordered summary)
  (setq old-ce (getvar "CMDECHO"))
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and msg
             (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSSTRPQTY error: " msg))
    )
    (princ)
  )
  (princ "\nSelect striping curves (LINE, ARC, LWPOLYLINE): ")
  (setq ss (ssget '((0 . "LINE,ARC,LWPOLYLINE"))))
  (cond
    ((or (null ss) (= (sslength ss) 0))
     (princ "\nSDSSTRPQTY: No striping curve entities selected.")
    )
    (T
     (setq rawRatio (getreal "\nSkip-stripe paint ratio in (0..1] <0.25>: "))
     (if (null rawRatio)
       (setq ratio 0.25)
       (setq ratio (float rawRatio))
     )
     (if (or (<= ratio 0.0) (> ratio 1.0))
       (princ "\nSDSSTRPQTY: Skip-stripe paint ratio must be in (0..1].")
       (progn
         (setq records (sds:strpq-collect ss ratio)
               ordered (sds:strpq-sort-items records)
               summary (sds:strpq-summarize-layers ordered))
         (sds:strpq-render-report summary ratio)
       )
     )
    )
  )
  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
