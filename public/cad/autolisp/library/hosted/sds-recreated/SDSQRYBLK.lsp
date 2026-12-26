;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSQRYBLK — Export block and attribute quantity takeoff schedule to CSV
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:qryblk-strip (src / left right)
  (if (not (= (type src) 'STR))
    ""
    (progn
      (setq left 1
            right (strlen src))
      (while (and (<= left right)
                  (member (substr src left 1) '(" " "\t" "\r" "\n")))
        (setq left (1+ left))
      )
      (while (and (>= right left)
                  (member (substr src right 1) '(" " "\t" "\r" "\n")))
        (setq right (1- right))
      )
      (if (> left right)
        ""
        (substr src left (1+ (- right left)))
      )
    )
  )
)

(defun sds:qryblk-csv-encode (val / idx n ch out needsQuote)
  (setq n (strlen val)
        idx 1
        out ""
        needsQuote nil)
  (while (<= idx n)
    (setq ch (substr val idx 1))
    (cond
      ((= ch "\"")
       (setq needsQuote T
             out (strcat out "\"\""))
      )
      ((or (= ch ",") (= ch "\n") (= ch "\r"))
       (setq needsQuote T
             out (strcat out ch))
      )
      (T
       (setq out (strcat out ch))
      )
    )
    (setq idx (1+ idx))
  )
  (if needsQuote
    (strcat "\"" out "\"")
    out
  )
)

(defun sds:qryblk-effective-name (ename / obj effVal dxfName)
  (setq effVal nil)
  (setq obj (vl-catch-all-apply 'vlax-ename->vla-object (list ename)))
  (if (and obj (not (vl-catch-all-error-p obj)))
    (progn
      (setq effVal (vl-catch-all-apply 'vla-get-EffectiveName (list obj)))
      (if (or (vl-catch-all-error-p effVal)
              (not (= (type effVal) 'STR))
              (= (strlen effVal) 0))
        (setq effVal nil)
      )
    )
  )
  (if (null effVal)
    (progn
      (setq dxfName (cdr (assoc 2 (entget ename))))
      (if (and (= (type dxfName) 'STR) (> (strlen dxfName) 0))
        dxfName
        "UNNAMED"
      )
    )
    effVal
  )
)

(defun sds:qryblk-read-tag (ename targetTag / sub subEd subType tagStr valStr found)
  (if (null targetTag)
    "-"
    (progn
      (setq sub (entnext ename)
            found nil)
      (while (and sub (null found))
        (setq subEd (entget sub)
              subType (cdr (assoc 0 subEd)))
        (if (= subType "ATTRIB")
          (progn
            (setq tagStr (strcase (sds:qryblk-strip (cdr (assoc 2 subEd)))))
            (if (= tagStr targetTag)
              (progn
                (setq valStr (sds:qryblk-strip (cdr (assoc 1 subEd))))
                (if (> (strlen valStr) 0)
                  (setq found valStr)
                  (setq found "-")
                )
              )
            )
            (setq sub (entnext sub))
          )
          (setq sub nil)
        )
      )
      (if found found "-")
    )
  )
)

(defun sds:qryblk-harvest (ss targetTag / total idx ename blkName tagVal rows)
  (setq total (sslength ss)
        idx 0
        rows nil)
  (while (< idx total)
    (setq ename (ssname ss idx)
          blkName (sds:qryblk-effective-name ename)
          tagVal (sds:qryblk-read-tag ename targetTag)
          rows (cons (list idx blkName tagVal) rows)
          idx (1+ idx))
  )
  rows
)

(defun sds:qryblk-order-rows (rows)
  (vl-sort rows
    '(lambda (a b)
       (cond
         ((not (= (cadr a) (cadr b))) (< (cadr a) (cadr b)))
         ((not (= (caddr a) (caddr b))) (< (caddr a) (caddr b)))
         (T (< (car a) (car b)))
       )
     )
  )
)

(defun sds:qryblk-tally-runs (ordered / remVal rec curBlk curVal curQty acc)
  (setq remVal ordered
        curBlk nil
        curVal nil
        curQty 0
        acc nil)
  (while remVal
    (setq rec (car remVal)
          remVal (cdr remVal))
    (if (and curBlk (= curBlk (cadr rec)) (= curVal (caddr rec)))
      (setq curQty (1+ curQty))
      (progn
        (if curBlk
          (setq acc (cons (list curBlk curVal curQty) acc))
        )
        (setq curBlk (cadr rec)
              curVal (caddr rec)
              curQty 1)
      )
    )
  )
  (if curBlk
    (setq acc (cons (list curBlk curVal curQty) acc))
  )
  (reverse acc)
)

(defun sds:qryblk-col-pad (s w / res)
  (setq res s)
  (while (< (strlen res) w)
    (setq res (strcat res " "))
  )
  res
)

(defun sds:qryblk-print-summary (groups totalIns targetTag csvPath / grp share)
  (princ "\n================================================================")
  (princ "\n SDSQRYBLK — Block & Attribute Quantity Takeoff")
  (if targetTag
    (princ (strcat "\n Attribute Filter: " targetTag))
    (princ "\n Attribute Filter: (none)")
  )
  (princ "\n================================================================")
  (princ "\n Block Name                 Tag Value            Qty     Share")
  (princ "\n ---------------------------------------------------------------")
  (foreach grp groups
    (setq share (if (> totalIns 0) (* 100.0 (/ (float (caddr grp)) (float totalIns))) 0.0))
    (princ
      (strcat "\n "
              (sds:qryblk-col-pad (car grp) 27)
              (sds:qryblk-col-pad (cadr grp) 18)
              (sds:qryblk-col-pad (itoa (caddr grp)) 8)
              (rtos share 2 1) "%")
    )
  )
  (princ "\n ---------------------------------------------------------------")
  (princ (strcat "\n Unique rows: " (itoa (length groups))
                 " | Total inserts: " (itoa totalIns)))
  (princ (strcat "\n CSV written: " csvPath))
  (princ "\n================================================================")
)

(defun C:SDSQRYBLK (/ *error* old-ce fh ss rawTag trimTag targetTag rawPath csvPath harvested ordered groups row)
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
      (princ (strcat "\nSDSQRYBLK error: " msg))
    )
    (princ)
  )
  (princ "\nSelect block INSERT entities for takeoff: ")
  (setq ss (ssget '((0 . "INSERT"))))
  (cond
    ((or (null ss) (= (sslength ss) 0))
     (princ "\nSDSQRYBLK: No block INSERT entities selected.")
    )
    (T
     (setq rawTag (getstring T "\nOptional attribute tag filter (Enter for none): ")
           trimTag (sds:qryblk-strip rawTag)
           targetTag (if (> (strlen trimTag) 0) (strcase trimTag) nil))
     (setq rawPath (getstring T "\nOutput CSV file path: ")
           csvPath (sds:qryblk-strip rawPath))
     (if (= (strlen csvPath) 0)
       (princ "\nSDSQRYBLK: Empty output path; export cancelled.")
       (progn
         (setq harvested (sds:qryblk-harvest ss targetTag)
               ordered (sds:qryblk-order-rows harvested)
               groups (sds:qryblk-tally-runs ordered)
               fh (open csvPath "w"))
         (if (null fh)
           (princ (strcat "\nSDSQRYBLK: Cannot open CSV file for writing: " csvPath))
           (progn
             (write-line "BlockName,TagValue,Count" fh)
             (foreach row groups
               (write-line
                 (strcat (sds:qryblk-csv-encode (car row)) ","
                         (sds:qryblk-csv-encode (cadr row)) ","
                         (itoa (caddr row)))
                 fh
               )
             )
             (close fh)
             (setq fh nil)
             (sds:qryblk-print-summary groups (sslength ss) targetTag csvPath)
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
