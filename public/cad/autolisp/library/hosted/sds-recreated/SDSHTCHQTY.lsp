;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSHTCHQTY — Total hatched areas grouped by hatch pattern name and layer
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:htchq-shoelace (pts / firstPt prevPt curPt acc)
  (if (< (length pts) 3)
    0.0
    (progn
      (setq firstPt (car pts)
            prevPt firstPt
            pts (cdr pts)
            acc 0.0)
      (while pts
        (setq curPt (car pts)
              acc (+ acc (- (* (float (car prevPt)) (float (cadr curPt)))
                            (* (float (car curPt)) (float (cadr prevPt)))))
              prevPt curPt
              pts (cdr pts))
      )
      (setq acc (+ acc (- (* (float (car prevPt)) (float (cadr firstPt)))
                          (* (float (car firstPt)) (float (cadr prevPt))))))
      (* 0.5 (abs acc))
    )
  )
)

(defun sds:htchq-extract-loops (ed / remVal pair code val pathType wantVerts wantEdges curLoop loops inBnd hasCurves)
  (setq remVal ed
        pathType 2
        wantVerts 0
        wantEdges 0
        curLoop nil
        loops nil
        inBnd nil
        hasCurves nil)
  (while remVal
    (setq pair (car remVal)
          code (car pair)
          val (cdr pair)
          remVal (cdr remVal))
    (cond
      ((= code 91)
       (setq inBnd T)
      )
      ((= code 92)
       (if curLoop
         (progn
           (setq loops (cons (list pathType (reverse curLoop)) loops))
           (setq curLoop nil)
         )
       )
       (setq inBnd T
             pathType val
             wantVerts 0
             wantEdges 0)
      )
      ((= code 93)
       (if curLoop
         (progn
           (setq loops (cons (list pathType (reverse curLoop)) loops))
           (setq curLoop nil)
         )
       )
       (setq inBnd T)
       (if (= (logand pathType 2) 2)
         (setq wantVerts val
               wantEdges 0)
         (setq wantVerts 0
               wantEdges val)
       )
      )
      ((and (= code 72) (> wantEdges 0))
       (if (not (= val 1))
         (setq hasCurves T)
       )
      )
      ((and (= code 10) (> wantVerts 0))
       (setq curLoop (cons val curLoop)
             wantVerts (1- wantVerts))
       (if (= wantVerts 0)
         (progn
           (setq loops (cons (list pathType (reverse curLoop)) loops))
           (setq curLoop nil)
         )
       )
      )
      ((and (= code 10) (> wantEdges 0))
       (setq curLoop (cons val curLoop)
             wantEdges (1- wantEdges))
       (if (= wantEdges 0)
         (progn
           (setq loops (cons (list pathType (reverse curLoop)) loops))
           (setq curLoop nil)
         )
       )
      )
      ((and (= code 42) inBnd (numberp val) (> (abs val) 1e-6))
       (setq hasCurves T)
      )
      ((or (= code 97) (= code 98) (= code 75))
       (if curLoop
         (progn
           (setq loops (cons (list pathType (reverse curLoop)) loops))
           (setq curLoop nil)
         )
       )
       (setq wantVerts 0
             wantEdges 0
             inBnd nil)
      )
    )
  )
  (if curLoop
    (setq loops (cons (list pathType (reverse curLoop)) loops))
  )
  (list (reverse loops) hasCurves)
)

(defun sds:htchq-vla-area (ename / obj val)
  (setq obj (vl-catch-all-apply 'vlax-ename->vla-object (list ename)))
  (if (and obj (not (vl-catch-all-error-p obj)))
    (progn
      (setq val (vl-catch-all-apply 'vla-get-Area (list obj)))
      (if (and (not (vl-catch-all-error-p val)) (numberp val) (> val 0.0))
        (abs (float val))
        nil
      )
    )
    nil
  )
)

(defun sds:htchq-loops-area (loops / hasOuter extSum inSum lp lpType lpArea)
  (cond
    ((null loops) 0.0)
    ((= (length loops) 1)
     (sds:htchq-shoelace (cadr (car loops)))
    )
    (T
     (setq hasOuter nil)
     (foreach lp loops
       (if (or (= (logand (car lp) 1) 1) (= (logand (car lp) 16) 16))
         (setq hasOuter T)
       )
     )
     (setq extSum 0.0
           inSum 0.0)
     (foreach lp loops
       (setq lpType (car lp)
             lpArea (sds:htchq-shoelace (cadr lp)))
       (if (or (null hasOuter)
               (= (logand lpType 1) 1)
               (= (logand lpType 16) 16))
         (setq extSum (+ extSum lpArea))
         (setq inSum (+ inSum lpArea))
       )
     )
     (if (> extSum inSum) (- extSum inSum) extSum)
    )
  )
)

(defun sds:htchq-measure-hatch (ename ed / parsed loops hasCurves polyArea vlaArea)
  (setq parsed (sds:htchq-extract-loops ed)
        loops (car parsed)
        hasCurves (cadr parsed))
  (if (and (not hasCurves) (= (length loops) 1))
    (progn
      (setq polyArea (sds:htchq-loops-area loops))
      (if (> polyArea 0.0)
        polyArea
        (progn
          (setq vlaArea (sds:htchq-vla-area ename))
          (if vlaArea vlaArea 0.0)
        )
      )
    )
    (progn
      (setq vlaArea (sds:htchq-vla-area ename))
      (if vlaArea
        vlaArea
        (sds:htchq-loops-area loops)
      )
    )
  )
)

(defun sds:htchq-collect (ss / total idx ename ed layName patName grpKey sf rows)
  (setq total (sslength ss)
        idx 0
        rows nil)
  (while (< idx total)
    (setq ename (ssname ss idx)
          ed (entget ename)
          layName (cdr (assoc 8 ed))
          patName (cdr (assoc 2 ed)))
    (if (not (= (type layName) 'STR))
      (setq layName "0")
    )
    (if (or (not (= (type patName) 'STR)) (= (strlen patName) 0))
      (setq patName "SOLID")
    )
    (setq grpKey (strcat layName " / " patName)
          sf (sds:htchq-measure-hatch ename ed)
          rows (cons (list idx grpKey sf) rows)
          idx (1+ idx))
  )
  rows
)

(defun sds:htchq-sort-rows (rows)
  (vl-sort rows
    '(lambda (lhs rhs)
       (if (= (cadr lhs) (cadr rhs))
         (< (car lhs) (car rhs))
         (< (cadr lhs) (cadr rhs))
       )
     )
  )
)

(defun sds:htchq-fold-groups (ordered / remVal rec curKey curCnt curSF grouped)
  (setq remVal ordered
        curKey nil
        curCnt 0
        curSF 0.0
        grouped nil)
  (while remVal
    (setq rec (car remVal)
          remVal (cdr remVal))
    (if (and curKey (= curKey (cadr rec)))
      (setq curCnt (1+ curCnt)
            curSF (+ curSF (caddr rec)))
      (progn
        (if curKey
          (setq grouped (cons (list curKey curCnt curSF (/ curSF 9.0)) grouped))
        )
        (setq curKey (cadr rec)
              curCnt 1
              curSF (caddr rec))
      )
    )
  )
  (if curKey
    (setq grouped (cons (list curKey curCnt curSF (/ curSF 9.0)) grouped))
  )
  (reverse grouped)
)

(defun sds:htchq-pad-r (s w / res)
  (setq res s)
  (while (< (strlen res) w)
    (setq res (strcat res " "))
  )
  res
)

(defun sds:htchq-pad-l (s w / res)
  (setq res s)
  (while (< (strlen res) w)
    (setq res (strcat " " res))
  )
  res
)

(defun sds:htchq-print-report (groups / totCnt totSF totSY row pct)
  (setq totCnt 0
        totSF 0.0)
  (foreach row groups
    (setq totCnt (+ totCnt (cadr row))
          totSF (+ totSF (caddr row)))
  )
  (setq totSY (/ totSF 9.0))
  (princ "\n==========================================================================")
  (princ "\n SDSHTCHQTY — Hatched Area Takeoff by Layer & Pattern")
  (princ "\n==========================================================================")
  (princ "\n Layer / Pattern                   Qty     Area (SF)    Area (SY)   Share")
  (princ "\n -------------------------------------------------------------------------")
  (foreach row groups
    (setq pct (if (> totSF 0.0) (* 100.0 (/ (caddr row) totSF)) 0.0))
    (princ
      (strcat "\n "
              (sds:htchq-pad-r (car row) 32)
              (sds:htchq-pad-l (itoa (cadr row)) 6)
              (sds:htchq-pad-l (rtos (caddr row) 2 2) 14)
              (sds:htchq-pad-l (rtos (nth 3 row) 2 2) 13)
              (sds:htchq-pad-l (strcat (rtos pct 2 1) "%") 8))
    )
  )
  (princ "\n -------------------------------------------------------------------------")
  (princ
    (strcat "\n "
            (sds:htchq-pad-r "GRAND TOTAL" 32)
            (sds:htchq-pad-l (itoa totCnt) 6)
            (sds:htchq-pad-l (rtos totSF 2 2) 14)
            (sds:htchq-pad-l (rtos totSY 2 2) 13)
            (sds:htchq-pad-l "100.0%" 8))
  )
  (princ (strcat "\n Grand Total: " (rtos totSF 2 2) " SF / " (rtos totSY 2 2) " SY"))
  (princ "\n==========================================================================")
)

(defun C:SDSHTCHQTY (/ *error* old-ce ss rawRows ordered groups)
  (setq old-ce (getvar "CMDECHO"))
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and msg
             (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSHTCHQTY error: " msg))
    )
    (princ)
  )
  (princ "\nSelect HATCH entities for area takeoff: ")
  (setq ss (ssget '((0 . "HATCH"))))
  (cond
    ((or (null ss) (= (sslength ss) 0))
     (princ "\nSDSHTCHQTY: No HATCH entities selected.")
    )
    (T
     (setq rawRows (sds:htchq-collect ss)
           ordered (sds:htchq-sort-rows rawRows)
           groups (sds:htchq-fold-groups ordered))
     (sds:htchq-print-report groups)
    )
  )
  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
