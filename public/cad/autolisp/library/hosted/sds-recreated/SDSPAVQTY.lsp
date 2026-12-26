;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSPAVQTY — Compute square-footage and square-yard pavement takeoff from closed shapes
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:pavq-shoelace (pts / firstPt prevPt curPt acc)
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

(defun sds:pavq-parse-hatch-loops (ed / remVal pair code val pathType wantVerts wantEdges curLoop loops inBnd hasCurves)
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

(defun sds:pavq-vla-area (ename / obj val)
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

(defun sds:pavq-loops-area (loops / hasOuter extSum inSum lp lpType lpArea)
  (cond
    ((null loops) 0.0)
    ((= (length loops) 1)
     (sds:pavq-shoelace (cadr (car loops)))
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
             lpArea (sds:pavq-shoelace (cadr lp)))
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

(defun sds:pavq-hatch-area (ename ed / parsed loops hasCurves polyArea vlaArea)
  (setq parsed (sds:pavq-parse-hatch-loops ed)
        loops (car parsed)
        hasCurves (cadr parsed))
  (if (and (not hasCurves) (= (length loops) 1))
    (progn
      (setq polyArea (sds:pavq-loops-area loops))
      (if (> polyArea 0.0)
        polyArea
        (progn
          (setq vlaArea (sds:pavq-vla-area ename))
          (if vlaArea vlaArea 0.0)
        )
      )
    )
    (progn
      (setq vlaArea (sds:pavq-vla-area ename))
      (if vlaArea
        vlaArea
        (sds:pavq-loops-area loops)
      )
    )
  )
)

(defun sds:pavq-shape-area (ename ed / etype isCl val rad)
  (setq etype (cdr (assoc 0 ed)))
  (cond
    ((= etype "HATCH")
     (sds:pavq-hatch-area ename ed)
    )
    ((= etype "CIRCLE")
     (setq val (vl-catch-all-apply 'vlax-curve-getArea (list ename)))
     (if (and (not (vl-catch-all-error-p val)) (numberp val))
       (abs (float val))
       (progn
         (setq rad (cdr (assoc 40 ed)))
         (if (numberp rad) (* pi (float rad) (float rad)) 0.0)
       )
     )
    )
    ((= etype "LWPOLYLINE")
     (setq isCl (vl-catch-all-apply 'vlax-curve-isClosed (list ename)))
     (if (and (not (vl-catch-all-error-p isCl)) isCl)
       (progn
         (setq val (vl-catch-all-apply 'vlax-curve-getArea (list ename)))
         (if (and (not (vl-catch-all-error-p val)) (numberp val))
           (abs (float val))
           nil
         )
       )
       nil
     )
    )
    (T nil)
  )
)

(defun sds:pavq-scan (ss / total idx ename ed layName areaSF items skipped)
  (setq total (sslength ss)
        idx 0
        items nil
        skipped 0)
  (while (< idx total)
    (setq ename (ssname ss idx)
          ed (entget ename)
          layName (cdr (assoc 8 ed)))
    (if (not (= (type layName) 'STR))
      (setq layName "0")
    )
    (setq areaSF (sds:pavq-shape-area ename ed))
    (if (numberp areaSF)
      (setq items (cons (list idx layName areaSF) items))
      (setq skipped (1+ skipped))
    )
    (setq idx (1+ idx))
  )
  (list items skipped)
)

(defun sds:pavq-sort-items (items)
  (vl-sort items
    '(lambda (a b)
       (if (= (cadr a) (cadr b))
         (< (car a) (car b))
         (< (cadr a) (cadr b))
       )
     )
  )
)

(defun sds:pavq-group-layers (ordered / remVal rec curLay curCnt curSF groups)
  (setq remVal ordered
        curLay nil
        curCnt 0
        curSF 0.0
        groups nil)
  (while remVal
    (setq rec (car remVal)
          remVal (cdr remVal))
    (if (and curLay (= curLay (cadr rec)))
      (setq curCnt (1+ curCnt)
            curSF (+ curSF (caddr rec)))
      (progn
        (if curLay
          (setq groups (cons (list curLay curCnt curSF (/ curSF 9.0)) groups))
        )
        (setq curLay (cadr rec)
              curCnt 1
              curSF (caddr rec))
      )
    )
  )
  (if curLay
    (setq groups (cons (list curLay curCnt curSF (/ curSF 9.0)) groups))
  )
  (reverse groups)
)

(defun sds:pavq-pad-r (s w / res)
  (setq res s)
  (while (< (strlen res) w)
    (setq res (strcat res " "))
  )
  res
)

(defun sds:pavq-pad-l (s w / res)
  (setq res s)
  (while (< (strlen res) w)
    (setq res (strcat " " res))
  )
  res
)

(defun sds:pavq-print-report (groups skipped / totCnt totSF totSY row pct)
  (setq totCnt 0
        totSF 0.0)
  (foreach row groups
    (setq totCnt (+ totCnt (cadr row))
          totSF (+ totSF (caddr row)))
  )
  (setq totSY (/ totSF 9.0))
  (princ "\n====================================================================")
  (princ "\n SDSPAVQTY — Pavement Square-Footage & Square-Yard Takeoff")
  (princ "\n====================================================================")
  (princ "\n Layer                       Qty     Area (SF)    Area (SY)   Share")
  (princ "\n -------------------------------------------------------------------")
  (foreach row groups
    (setq pct (if (> totSF 0.0) (* 100.0 (/ (caddr row) totSF)) 0.0))
    (princ
      (strcat "\n "
              (sds:pavq-pad-r (car row) 26)
              (sds:pavq-pad-l (itoa (cadr row)) 6)
              (sds:pavq-pad-l (rtos (caddr row) 2 2) 14)
              (sds:pavq-pad-l (rtos (nth 3 row) 2 2) 13)
              (sds:pavq-pad-l (strcat (rtos pct 2 1) "%") 8))
    )
  )
  (princ "\n -------------------------------------------------------------------")
  (princ
    (strcat "\n "
            (sds:pavq-pad-r "GRAND TOTAL" 26)
            (sds:pavq-pad-l (itoa totCnt) 6)
            (sds:pavq-pad-l (rtos totSF 2 2) 14)
            (sds:pavq-pad-l (rtos totSY 2 2) 13)
            (sds:pavq-pad-l "100.0%" 8))
  )
  (princ (strcat "\n Grand Total: " (rtos totSF 2 2) " SF / " (rtos totSY 2 2) " SY"))
  (if (> skipped 0)
    (princ (strcat "\n Skipped open curves: " (itoa skipped)))
  )
  (princ "\n====================================================================")
)

(defun C:SDSPAVQTY (/ *error* old-ce ss scanRes records skipped ordered groups)
  (setq old-ce (getvar "CMDECHO"))
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and msg
             (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSPAVQTY error: " msg))
    )
    (princ)
  )
  (princ "\nSelect closed LWPOLYLINE, CIRCLE, or HATCH entities: ")
  (setq ss (ssget '((0 . "LWPOLYLINE,CIRCLE,HATCH"))))
  (cond
    ((or (null ss) (= (sslength ss) 0))
     (princ "\nSDSPAVQTY: No pavement entities selected.")
    )
    (T
     (setq scanRes (sds:pavq-scan ss)
           records (car scanRes)
           skipped (cadr scanRes))
     (if (null records)
       (princ (strcat "\nSDSPAVQTY: No closed pavement areas found (skipped "
                      (itoa skipped) " open curve(s))."))
       (progn
         (setq ordered (sds:pavq-sort-items records)
               groups (sds:pavq-group-layers ordered))
         (sds:pavq-print-report groups skipped)
       )
     )
    )
  )
  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
