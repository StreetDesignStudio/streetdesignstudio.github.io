;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSSEGSCH — Export polyline segment lengths, bearings, and arc radii to CSV
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:segsch-trim (raw / lo hi)
  (if (not (= (type raw) 'STR))
    ""
    (progn
      (setq lo 1
            hi (strlen raw))
      (while (and (<= lo hi)
                  (member (substr raw lo 1) '(" " "\t" "\r" "\n")))
        (setq lo (1+ lo))
      )
      (while (and (>= hi lo)
                  (member (substr raw hi 1) '(" " "\t" "\r" "\n")))
        (setq hi (1- hi))
      )
      (if (> lo hi)
        ""
        (substr raw lo (1+ (- hi lo)))
      )
    )
  )
)

(defun sds:segsch-csv-cell (val / idx n ch acc wrap)
  (setq n (strlen val)
        idx 1
        acc ""
        wrap nil)
  (while (<= idx n)
    (setq ch (substr val idx 1))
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

(defun sds:segsch-two-digit (n)
  (if (< n 10)
    (strcat "0" (itoa n))
    (itoa n)
  )
)

(defun sds:segsch-bearing (dx dy / ns ew angRad totalSec deg remSec mins secs)
  (setq ns (if (>= dy 0.0) "N" "S")
        ew (if (>= dx 0.0) "E" "W")
        angRad (atan (abs dx) (abs dy))
        totalSec (fix (+ 0.5 (* (/ (* angRad 180.0) pi) 3600.0)))
        deg (/ totalSec 3600)
        remSec (rem totalSec 3600)
        mins (/ remSec 60)
        secs (rem remSec 60))
  (strcat ns " "
          (sds:segsch-two-digit deg) "-"
          (sds:segsch-two-digit mins) "-"
          (sds:segsch-two-digit secs) " "
          ew)
)

(defun sds:segsch-read-verts (ed / restList pair code val curPt curBulge verts)
  (setq restList ed
        curPt nil
        curBulge 0.0
        verts nil)
  (while restList
    (setq pair (car restList)
          code (car pair)
          val (cdr pair)
          restList (cdr restList))
    (cond
      ((= code 10)
       (if curPt
         (setq verts (cons (list curPt curBulge) verts))
       )
       (setq curPt val
             curBulge 0.0)
      )
      ((and (= code 42) curPt)
       (setq curBulge (float val))
      )
    )
  )
  (if curPt
    (setq verts (cons (list curPt curBulge) verts))
  )
  (reverse verts)
)

(defun sds:segsch-eval-segment (segNo p1 p2 bulge / dx dy chord theta halfTheta sinHalf rad arcLen deltaDeg brg)
  (setq dx (- (float (car p2)) (float (car p1)))
        dy (- (float (cadr p2)) (float (cadr p1)))
        chord (sqrt (+ (* dx dx) (* dy dy))))
  (if (<= chord 1e-9)
    nil
    (if (> (abs bulge) 1e-6)
      (progn
        (setq theta (* 4.0 (atan (abs bulge)))
              halfTheta (* 0.5 theta)
              sinHalf (sin halfTheta)
              rad (if (> (abs sinHalf) 1e-12) (/ chord (* 2.0 sinHalf)) 0.0)
              arcLen (* rad theta)
              deltaDeg (/ (* theta 180.0) pi))
        (list segNo "ARC" arcLen (strcat (rtos deltaDeg 2 2) " deg") (rtos rad 2 2))
      )
      (progn
        (setq brg (sds:segsch-bearing dx dy))
        (list segNo "LINE" chord brg "-")
      )
    )
  )
)

(defun sds:segsch-build-rows (ed / verts flags isClosed restVerts v1 v2 segNo segRec rows)
  (setq verts (sds:segsch-read-verts ed)
        flags (if (assoc 70 ed) (cdr (assoc 70 ed)) 0)
        isClosed (= (logand flags 1) 1)
        segNo 1
        rows nil)
  (if (>= (length verts) 2)
    (progn
      (setq restVerts verts)
      (while (cdr restVerts)
        (setq v1 (car restVerts)
              v2 (cadr restVerts)
              segRec (sds:segsch-eval-segment segNo (car v1) (car v2) (cadr v1)))
        (if segRec
          (setq rows (cons segRec rows)
                segNo (1+ segNo))
        )
        (setq restVerts (cdr restVerts))
      )
      (if isClosed
        (progn
          (setq v1 (last verts)
                v2 (car verts)
                segRec (sds:segsch-eval-segment segNo (car v1) (car v2) (cadr v1)))
          (if segRec
            (setq rows (cons segRec rows))
          )
        )
      )
    )
  )
  (reverse rows)
)

(defun sds:segsch-print-summary (rows csvPath / totLen lineCnt arcCnt r)
  (setq totLen 0.0
        lineCnt 0
        arcCnt 0)
  (foreach r rows
    (setq totLen (+ totLen (caddr r)))
    (if (= (cadr r) "ARC")
      (setq arcCnt (1+ arcCnt))
      (setq lineCnt (1+ lineCnt))
    )
  )
  (princ "\n================================================================")
  (princ "\n SDSSEGSCH — Polyline Segment Schedule Export")
  (princ "\n================================================================")
  (princ (strcat "\n Segments Written : " (itoa (length rows))
                 " (" (itoa lineCnt) " LINE, " (itoa arcCnt) " ARC)"))
  (princ (strcat "\n Total Length     : " (rtos totLen 2 2) " LF"))
  (princ (strcat "\n CSV Saved        : " csvPath))
  (princ "\n================================================================")
)

(defun C:SDSSEGSCH (/ *error* old-ce fh sel ename ed rawPath csvPath rows row)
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
      (princ (strcat "\nSDSSEGSCH error: " msg))
    )
    (princ)
  )
  (setq sel (entsel "\nSelect LWPOLYLINE for segment schedule: "))
  (cond
    ((null sel)
     (princ "\nSDSSEGSCH: No entity selected.")
    )
    (T
     (setq ename (car sel)
           ed (entget ename))
     (if (not (= (cdr (assoc 0 ed)) "LWPOLYLINE"))
       (princ "\nSDSSEGSCH: Selected entity is not an LWPOLYLINE.")
       (progn
         (setq rawPath (getstring T "\nOutput CSV file path: ")
               csvPath (sds:segsch-trim rawPath))
         (if (= (strlen csvPath) 0)
           (princ "\nSDSSEGSCH: Empty output path; export cancelled.")
           (progn
             (setq rows (sds:segsch-build-rows ed))
             (if (null rows)
               (princ "\nSDSSEGSCH: Polyline has no measurable segments.")
               (progn
                 (setq fh (open csvPath "w"))
                 (if (null fh)
                   (princ (strcat "\nSDSSEGSCH: Unable to open CSV for writing: " csvPath))
                   (progn
                     (write-line "Segment,Type,Length,BearingOrDelta,Radius" fh)
                     (foreach row rows
                       (write-line
                         (strcat (itoa (car row)) ","
                                 (cadr row) ","
                                 (rtos (caddr row) 2 2) ","
                                 (sds:segsch-csv-cell (nth 3 row)) ","
                                 (nth 4 row))
                         fh
                       )
                     )
                     (close fh)
                     (setq fh nil)
                     (sds:segsch-print-summary rows csvPath)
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
  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
