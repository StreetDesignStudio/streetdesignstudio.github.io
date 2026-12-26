;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSQRYLAY — Summarize linear length and closed area grouped by layer to CSV
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:qrylay-trim (txt / head tail)
  (if (not (= (type txt) 'STR))
    ""
    (progn
      (setq head 1
            tail (strlen txt))
      (while (and (<= head tail)
                  (member (substr txt head 1) '(" " "\t" "\r" "\n")))
        (setq head (1+ head))
      )
      (while (and (>= tail head)
                  (member (substr txt tail 1) '(" " "\t" "\r" "\n")))
        (setq tail (1- tail))
      )
      (if (> head tail)
        ""
        (substr txt head (1+ (- tail head)))
      )
    )
  )
)

(defun sds:qrylay-csv-cell (raw / idx span ch acc wrap)
  (setq span (strlen raw)
        idx 1
        acc ""
        wrap nil)
  (while (<= idx span)
    (setq ch (substr raw idx 1))
    (cond
      ((= ch "\"")
       (setq wrap T
             acc (strcat acc "\"\""))
      )
      ((or (= ch ",") (= ch "\n") (= ch "\r"))
       (setq wrap T
             acc (strcat acc ch))
      )
      (T
       (setq acc (strcat acc ch))
      )
    )
    (setq idx (1+ idx))
  )
  (if wrap
    (strcat "\"" acc "\"")
    acc
  )
)

(defun sds:qrylay-curve-len (ename / endPar distVal)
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

(defun sds:qrylay-closed-p (ename etype / flag)
  (if (= etype "CIRCLE")
    T
    (progn
      (setq flag (vl-catch-all-apply 'vlax-curve-isClosed (list ename)))
      (if (and (not (vl-catch-all-error-p flag)) flag) T nil)
    )
  )
)

(defun sds:qrylay-closed-area (ename etype / areaVal)
  (if (sds:qrylay-closed-p ename etype)
    (progn
      (setq areaVal (vl-catch-all-apply 'vlax-curve-getArea (list ename)))
      (if (and (not (vl-catch-all-error-p areaVal)) (numberp areaVal))
        (abs (float areaVal))
        0.0
      )
    )
    0.0
  )
)

(defun sds:qrylay-extract-records (ss / total cursor ename ed etype layName segLen segArea records)
  (setq total (sslength ss)
        cursor 0
        records nil)
  (while (< cursor total)
    (setq ename (ssname ss cursor)
          ed (entget ename)
          etype (cdr (assoc 0 ed))
          layName (cdr (assoc 8 ed)))
    (if (not (= (type layName) 'STR))
      (setq layName "0")
    )
    (setq segLen (sds:qrylay-curve-len ename)
          segArea (sds:qrylay-closed-area ename etype)
          records (cons (list cursor layName segLen segArea) records)
          cursor (1+ cursor))
  )
  records
)

(defun sds:qrylay-sort-records (records)
  (vl-sort records
    '(lambda (lhs rhs)
       (if (= (cadr lhs) (cadr rhs))
         (< (car lhs) (car rhs))
         (< (cadr lhs) (cadr rhs))
       )
     )
  )
)

(defun sds:qrylay-fold-layers (ordered / remVal rec curLay curCnt curLen curArea grouped)
  (setq remVal ordered
        curLay nil
        curCnt 0
        curLen 0.0
        curArea 0.0
        grouped nil)
  (while remVal
    (setq rec (car remVal)
          remVal (cdr remVal))
    (if (and curLay (= curLay (cadr rec)))
      (setq curCnt (1+ curCnt)
            curLen (+ curLen (caddr rec))
            curArea (+ curArea (nth 3 rec)))
      (progn
        (if curLay
          (setq grouped (cons (list curLay curCnt curLen curArea) grouped))
        )
        (setq curLay (cadr rec)
              curCnt 1
              curLen (caddr rec)
              curArea (nth 3 rec))
      )
    )
  )
  (if curLay
    (setq grouped (cons (list curLay curCnt curLen curArea) grouped))
  )
  (reverse grouped)
)

(defun sds:qrylay-pad-right (txt width / out)
  (setq out txt)
  (while (< (strlen out) width)
    (setq out (strcat out " "))
  )
  out
)

(defun sds:qrylay-pad-left (txt width / out)
  (setq out txt)
  (while (< (strlen out) width)
    (setq out (strcat " " out))
  )
  out
)

(defun sds:qrylay-emit-console (groups csvPath / grandCnt grandLen grandArea row pct)
  (setq grandCnt 0
        grandLen 0.0
        grandArea 0.0)
  (foreach row groups
    (setq grandCnt (+ grandCnt (cadr row))
          grandLen (+ grandLen (caddr row))
          grandArea (+ grandArea (nth 3 row)))
  )
  (princ "\n====================================================================")
  (princ "\n SDSQRYLAY — Layer Linear Length & Closed Area Takeoff")
  (princ "\n====================================================================")
  (princ "\n Layer                       Count      Length       Area   Len %")
  (princ "\n -------------------------------------------------------------------")
  (foreach row groups
    (setq pct (if (> grandLen 0.0) (* 100.0 (/ (caddr row) grandLen)) 0.0))
    (princ
      (strcat "\n "
              (sds:qrylay-pad-right (car row) 26)
              (sds:qrylay-pad-left (itoa (cadr row)) 7)
              (sds:qrylay-pad-left (rtos (caddr row) 2 2) 12)
              (sds:qrylay-pad-left (rtos (nth 3 row) 2 2) 11)
              (sds:qrylay-pad-left (strcat (rtos pct 2 1) "%") 8))
    )
  )
  (princ "\n -------------------------------------------------------------------")
  (princ
    (strcat "\n "
            (sds:qrylay-pad-right "TOTAL" 26)
            (sds:qrylay-pad-left (itoa grandCnt) 7)
            (sds:qrylay-pad-left (rtos grandLen 2 2) 12)
            (sds:qrylay-pad-left (rtos grandArea 2 2) 11)
            (sds:qrylay-pad-left "100.0%" 8))
  )
  (princ (strcat "\n Layers summarized: " (itoa (length groups))
                 " | CSV saved: " csvPath))
  (princ "\n====================================================================")
)

(defun C:SDSQRYLAY (/ *error* old-ce fh ss rawPath csvPath rawRecs sortedRecs groups row)
  (setq old-ce (getvar "CMDECHO")
        fh nil)
  (defun *error* (msg)
    (if fh
      (progn
        (vl-catch-all-apply 'close (list fh))
        (setq fh nil)
      )
    )
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and msg
             (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSQRYLAY error: " msg))
    )
    (princ)
  )
  (princ "\nSelect curves or closed shapes (LINE, ARC, CIRCLE, LWPOLYLINE, ELLIPSE, SPLINE): ")
  (setq ss (ssget '((0 . "LINE,ARC,CIRCLE,LWPOLYLINE,ELLIPSE,SPLINE"))))
  (cond
    ((or (null ss) (= (sslength ss) 0))
     (princ "\nSDSQRYLAY: No supported curve or shape entities selected.")
    )
    (T
     (setq rawPath (getstring T "\nOutput CSV file path: ")
           csvPath (sds:qrylay-trim rawPath))
     (if (= (strlen csvPath) 0)
       (princ "\nSDSQRYLAY: Empty output path; export cancelled.")
       (progn
         (setq rawRecs (sds:qrylay-extract-records ss)
               sortedRecs (sds:qrylay-sort-records rawRecs)
               groups (sds:qrylay-fold-layers sortedRecs)
               fh (open csvPath "w"))
         (if (null fh)
           (princ (strcat "\nSDSQRYLAY: Unable to open CSV for writing: " csvPath))
           (progn
             (write-line "Layer,Count,TotalLength,TotalArea" fh)
             (foreach row groups
               (write-line
                 (strcat (sds:qrylay-csv-cell (car row)) ","
                         (itoa (cadr row)) ","
                         (rtos (caddr row) 2 2) ","
                         (rtos (nth 3 row) 2 2))
                 fh
               )
             )
             (close fh)
             (setq fh nil)
             (sds:qrylay-emit-console groups csvPath)
           )
         )
       )
     )
    )
  )
  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
