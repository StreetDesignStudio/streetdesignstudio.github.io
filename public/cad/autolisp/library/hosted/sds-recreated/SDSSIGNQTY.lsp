;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSSIGNQTY — Summarize MUTCD sign and post quantities grouped by sign code
;; License: MIT (Street Design Studio)
;; Reference: FHWA MUTCD 11th Edition (2023), Part 2 (Signs — Chapters 2B, 2C, 2D).
;; Sign codes are tallied from user block attributes; agency standards govern.

(vl-load-com)

(defun sds:sgnq-trim (raw / s e)
  (if (not (= (type raw) 'STR))
    ""
    (progn
      (setq s 1
            e (strlen raw))
      (while (and (<= s e)
                  (member (substr raw s 1) '(" " "\t" "\r" "\n")))
        (setq s (1+ s))
      )
      (while (and (>= e s)
                  (member (substr raw e 1) '(" " "\t" "\r" "\n")))
        (setq e (1- e))
      )
      (if (> s e)
        ""
        (substr raw s (1+ (- e s)))
      )
    )
  )
)

(defun sds:sgnq-extract-code (ename / ed sub subEd subType tagUp valTxt primaryCode fallbackCode blkName)
  (setq ed (entget ename)
        sub (entnext ename)
        primaryCode nil
        fallbackCode nil)
  (while sub
    (setq subEd (entget sub)
          subType (cdr (assoc 0 subEd)))
    (if (= subType "ATTRIB")
      (progn
        (setq tagUp (strcase (sds:sgnq-trim (cdr (assoc 2 subEd))))
              valTxt (sds:sgnq-trim (cdr (assoc 1 subEd))))
        (if (> (strlen valTxt) 0)
          (cond
            ((and (= tagUp "SIGN_CODE") (null primaryCode))
             (setq primaryCode (strcase valTxt))
            )
            ((and (= tagUp "CODE") (null fallbackCode))
             (setq fallbackCode (strcase valTxt))
            )
          )
        )
        (setq sub (entnext sub))
      )
      (setq sub nil)
    )
  )
  (cond
    (primaryCode primaryCode)
    (fallbackCode fallbackCode)
    (T
     (setq blkName (sds:sgnq-trim (cdr (assoc 2 ed))))
     (if (> (strlen blkName) 0) (strcase blkName) "UNKNOWN")
    )
  )
)

(defun sds:sgnq-collect-signs (ss / total idx ename code rows)
  (setq total (sslength ss)
        idx 0
        rows nil)
  (while (< idx total)
    (setq ename (ssname ss idx)
          code (sds:sgnq-extract-code ename)
          rows (cons (list idx code) rows)
          idx (1+ idx))
  )
  rows
)

(defun sds:sgnq-sort-signs (rows)
  (vl-sort rows
    '(lambda (a b)
       (if (= (cadr a) (cadr b))
         (< (car a) (car b))
         (< (cadr a) (cadr b))
       )
     )
  )
)

(defun sds:sgnq-collapse-codes (ordered / remVal rec curCode curQty summary)
  (setq remVal ordered
        curCode nil
        curQty 0
        summary nil)
  (while remVal
    (setq rec (car remVal)
          remVal (cdr remVal))
    (if (and curCode (= curCode (cadr rec)))
      (setq curQty (1+ curQty))
      (progn
        (if curCode
          (setq summary (cons (list curCode curQty) summary))
        )
        (setq curCode (cadr rec)
              curQty 1)
      )
    )
  )
  (if curCode
    (setq summary (cons (list curCode curQty) summary))
  )
  (reverse summary)
)

(defun sds:sgnq-pad-r (s w / res)
  (setq res s)
  (while (< (strlen res) w)
    (setq res (strcat res " "))
  )
  res
)

(defun sds:sgnq-pad-l (s w / res)
  (setq res s)
  (while (< (strlen res) w)
    (setq res (strcat " " res))
  )
  res
)

(defun sds:sgnq-print-table (summary postCount / totalSigns entry pct)
  (setq totalSigns 0)
  (foreach entry summary
    (setq totalSigns (+ totalSigns (cadr entry)))
  )
  (princ "\n========================================================")
  (princ "\n SDSSIGNQTY — MUTCD Sign & Post Quantity Summary")
  (princ "\n========================================================")
  (princ "\n Sign Code                       Qty      Share")
  (princ "\n -------------------------------------------------------")
  (foreach entry summary
    (setq pct (if (> totalSigns 0) (* 100.0 (/ (float (cadr entry)) (float totalSigns))) 0.0))
    (princ
      (strcat "\n "
              (sds:sgnq-pad-r (car entry) 28)
              (sds:sgnq-pad-l (itoa (cadr entry)) 7)
              (sds:sgnq-pad-l (strcat (rtos pct 2 1) "%") 11))
    )
  )
  (princ "\n -------------------------------------------------------")
  (princ (strcat "\n Unique Sign Codes: " (itoa (length summary))))
  (princ (strcat "\n Total Signs:       " (itoa totalSigns)))
  (princ (strcat "\n Total Posts:       " (itoa postCount)))
  (princ "\n========================================================")
)

(defun C:SDSSIGNQTY (/ *error* old-ce ss rawRows sortedRows summary)
  (setq old-ce (getvar "CMDECHO"))
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and msg
             (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSSIGNQTY error: " msg))
    )
    (princ)
  )
  (princ "\nSelect attributed sign INSERT blocks: ")
  (setq ss (ssget '((0 . "INSERT"))))
  (cond
    ((or (null ss) (= (sslength ss) 0))
     (princ "\nSDSSIGNQTY: No sign INSERT blocks selected.")
    )
    (T
     (setq rawRows (sds:sgnq-collect-signs ss)
           sortedRows (sds:sgnq-sort-signs rawRows)
           summary (sds:sgnq-collapse-codes sortedRows))
     (sds:sgnq-print-table summary (sslength ss))
    )
  )
  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
