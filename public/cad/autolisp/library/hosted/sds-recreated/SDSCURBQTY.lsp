;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSCURBQTY — Total curb, gutter, and sidewalk linear feet grouped by layer
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:crbq-entity-len (ename / endPar distVal)
  (setq endPar (vl-catch-all-apply 'vlax-curve-getEndParam (list ename)))
  (if (and (not (vl-catch-all-error-p endPar)) (numberp endPar))
    (progn
      (setq distVal (vl-catch-all-apply 'vlax-curve-getDistAtParam (list ename endPar)))
      (if (and (not (vl-catch-all-error-p distVal)) (numberp distVal))
        (abs (float distVal))
        0.0
      )
    )
    0.0
  )
)

(defun sds:crbq-read-selection (ss / total cursor ename ed layName segLen rows)
  (setq total (sslength ss)
        cursor 0
        rows nil)
  (while (< cursor total)
    (setq ename (ssname ss cursor)
          ed (entget ename)
          layName (cdr (assoc 8 ed)))
    (if (not (= (type layName) 'STR))
      (setq layName "0")
    )
    (setq segLen (sds:crbq-entity-len ename)
          rows (cons (list cursor layName segLen) rows)
          cursor (1+ cursor))
  )
  rows
)

(defun sds:crbq-sort-rows (rows)
  (vl-sort rows
    '(lambda (x y)
       (if (= (cadr x) (cadr y))
         (< (car x) (car y))
         (< (cadr x) (cadr y))
       )
     )
  )
)

(defun sds:crbq-group-by-layer (ordered / remVal rec curLay curCnt curSum grouped)
  (setq remVal ordered
        curLay nil
        curCnt 0
        curSum 0.0
        grouped nil)
  (while remVal
    (setq rec (car remVal)
          remVal (cdr remVal))
    (if (and curLay (= curLay (cadr rec)))
      (setq curCnt (1+ curCnt)
            curSum (+ curSum (caddr rec)))
      (progn
        (if curLay
          (setq grouped (cons (list curLay curCnt curSum (/ curSum (float curCnt))) grouped))
        )
        (setq curLay (cadr rec)
              curCnt 1
              curSum (caddr rec))
      )
    )
  )
  (if curLay
    (setq grouped (cons (list curLay curCnt curSum (/ curSum (float curCnt))) grouped))
  )
  (reverse grouped)
)

(defun sds:crbq-pad-r (txt w / out)
  (setq out txt)
  (while (< (strlen out) w)
    (setq out (strcat out " "))
  )
  out
)

(defun sds:crbq-pad-l (txt w / out)
  (setq out txt)
  (while (< (strlen out) w)
    (setq out (strcat " " out))
  )
  out
)

(defun sds:crbq-emit-summary (groups / totSegs totLen row share)
  (setq totSegs 0
        totLen 0.0)
  (foreach row groups
    (setq totSegs (+ totSegs (cadr row))
          totLen (+ totLen (caddr row)))
  )
  (princ "\n====================================================================")
  (princ "\n SDSCURBQTY — Curb, Gutter & Sidewalk Linear Takeoff")
  (princ "\n====================================================================")
  (princ "\n Layer                       Segs     Avg LF      Total LF    Share")
  (princ "\n -------------------------------------------------------------------")
  (foreach row groups
    (setq share (if (> totLen 0.0) (* 100.0 (/ (caddr row) totLen)) 0.0))
    (princ
      (strcat "\n "
              (sds:crbq-pad-r (car row) 26)
              (sds:crbq-pad-l (itoa (cadr row)) 6)
              (sds:crbq-pad-l (rtos (nth 3 row) 2 2) 11)
              (sds:crbq-pad-l (rtos (caddr row) 2 2) 14)
              (sds:crbq-pad-l (strcat (rtos share 2 1) "%") 9))
    )
  )
  (princ "\n -------------------------------------------------------------------")
  (princ
    (strcat "\n "
            (sds:crbq-pad-r "GRAND TOTAL" 26)
            (sds:crbq-pad-l (itoa totSegs) 6)
            (sds:crbq-pad-l (if (> totSegs 0) (rtos (/ totLen (float totSegs)) 2 2) "0.00") 11)
            (sds:crbq-pad-l (rtos totLen 2 2) 14)
            (sds:crbq-pad-l "100.0%" 9))
  )
  (princ (strcat "\n Grand Total Curb/Gutter/Sidewalk: " (rtos totLen 2 2) " LF"))
  (princ "\n====================================================================")
)

;; Groups on curb, gutter and sidewalk layers first, the others second. All count when no layer has such a name.
(defun sds:crbq-split (groups / row in out)
  (foreach row groups
    (if (and (wcmatch (strcase (car row)) "*CURB*,*GUTTER*,*FLOW*LINE*,*SIDEWALK*,*SDWK*,*SWLK*,*C&G*,*BERM*")
             (not (wcmatch (strcase (car row)) "*TEXT*,*ANNO*,*DIM*,*NOTE*")))
      (setq in (cons row in))
      (setq out (cons row out))
    )
  )
  (if in
    (list (reverse in) (reverse out))
    (list groups nil)
  )
)

(defun C:SDSCURBQTY (/ *error* old-ce ss rawRows ordered groups row)
  (setq old-ce (getvar "CMDECHO"))
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and msg
             (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSCURBQTY error: " msg))
    )
    (princ)
  )
  (princ "\nSelect curb, gutter, or sidewalk curves (LINE, ARC, LWPOLYLINE, SPLINE): ")
  (setq ss (ssget '((0 . "LINE,ARC,LWPOLYLINE,SPLINE"))))
  (cond
    ((or (null ss) (= (sslength ss) 0))
     (princ "\nSDSCURBQTY: No curb or sidewalk curve entities selected.")
    )
    (T
     (setq rawRows (sds:crbq-read-selection ss)
           ordered (sds:crbq-sort-rows rawRows)
           groups (sds:crbq-split (sds:crbq-group-by-layer ordered)))
     (sds:crbq-emit-summary (car groups))
     (if (cadr groups)
       (progn
         (princ "\n Not counted, the layer is not curb, gutter or sidewalk:")
         (foreach row (cadr groups)
           (princ (strcat "\n " (sds:crbq-pad-r (car row) 28) (sds:crbq-pad-l (itoa (cadr row)) 6) (sds:crbq-pad-l (rtos (caddr row) 2 2) 14)))
         )
       )
     )
    )
  )
  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
