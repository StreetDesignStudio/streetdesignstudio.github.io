;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSTXTCSV — Count and export keynote or callout text frequencies to CSV
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:txtcsv-trim (raw / lo hi)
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

(defun sds:txtcsv-quote (raw / idx len ch out needsQuote)
  (setq len (strlen raw)
        idx 1
        out ""
        needsQuote nil)
  (while (<= idx len)
    (setq ch (substr raw idx 1))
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

(defun sds:txtcsv-read-string (ed / pair combined)
  (setq combined "")
  (foreach pair ed
    (if (= (car pair) 3)
      (if (= (type (cdr pair)) 'STR)
        (setq combined (strcat combined (cdr pair)))
      )
    )
  )
  (if (= (type (cdr (assoc 1 ed))) 'STR)
    (setq combined (strcat combined (cdr (assoc 1 ed))))
  )
  (sds:txtcsv-trim combined)
)

(defun sds:txtcsv-harvest (ss / total cursor ename ed txt items blanks)
  (setq total (sslength ss)
        cursor 0
        items nil
        blanks 0)
  (while (< cursor total)
    (setq ename (ssname ss cursor)
          ed (entget ename)
          txt (sds:txtcsv-read-string ed))
    (if (> (strlen txt) 0)
      (setq items (cons (list cursor txt) items))
      (setq blanks (1+ blanks))
    )
    (setq cursor (1+ cursor))
  )
  (list items blanks)
)

(defun sds:txtcsv-sort-items (items)
  (vl-sort items
    '(lambda (a b)
       (if (= (cadr a) (cadr b))
         (< (car a) (car b))
         (< (cadr a) (cadr b))
       )
     )
  )
)

(defun sds:txtcsv-tally (ordered / remVal rec curTxt curCnt summary)
  (setq remVal ordered
        curTxt nil
        curCnt 0
        summary nil)
  (while remVal
    (setq rec (car remVal)
          remVal (cdr remVal))
    (if (and curTxt (= curTxt (cadr rec)))
      (setq curCnt (1+ curCnt))
      (progn
        (if curTxt
          (setq summary (cons (list curTxt curCnt) summary))
        )
        (setq curTxt (cadr rec)
              curCnt 1)
      )
    )
  )
  (if curTxt
    (setq summary (cons (list curTxt curCnt) summary))
  )
  (reverse summary)
)

(defun sds:txtcsv-print-summary (groups blanks csvPath / totCount row)
  (setq totCount 0)
  (foreach row groups
    (setq totCount (+ totCount (cadr row)))
  )
  (princ "\n================================================================")
  (princ "\n SDSTXTCSV — Callout & Keynote Frequency Export")
  (princ "\n================================================================")
  (princ (strcat "\n Unique Strings Exported : " (itoa (length groups))))
  (princ (strcat "\n Total Non-Blank Entries : " (itoa totCount)))
  (if (> blanks 0)
    (princ (strcat "\n Blank Entries Skipped   : " (itoa blanks)))
  )
  (princ (strcat "\n CSV File Saved          : " csvPath))
  (princ "\n================================================================")
)

(defun C:SDSTXTCSV (/ *error* old-ce fh ss rawPath csvPath res items blanks ordered groups row)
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
      (princ (strcat "\nSDSTXTCSV error: " msg))
    )
    (princ)
  )
  (princ "\nSelect TEXT or MTEXT callout entities: ")
  (setq ss (ssget '((0 . "TEXT,MTEXT"))))
  (cond
    ((or (null ss) (= (sslength ss) 0))
     (princ "\nSDSTXTCSV: No TEXT or MTEXT entities selected.")
    )
    (T
     (setq rawPath (getstring T "\nOutput CSV file path: ")
           csvPath (sds:txtcsv-trim rawPath))
     (if (= (strlen csvPath) 0)
       (princ "\nSDSTXTCSV: Empty output path; export cancelled.")
       (progn
         (setq res (sds:txtcsv-harvest ss)
               items (car res)
               blanks (cadr res))
         (if (null items)
           (princ (strcat "\nSDSTXTCSV: All selected text entities were blank (" (itoa blanks) " skipped)."))
           (progn
             (setq ordered (sds:txtcsv-sort-items items)
                   groups (sds:txtcsv-tally ordered)
                   fh (open csvPath "w"))
             (if (null fh)
               (princ (strcat "\nSDSTXTCSV: Unable to open CSV for writing: " csvPath))
               (progn
                 (write-line "CalloutText,Count" fh)
                 (foreach row groups
                   (write-line
                     (strcat (sds:txtcsv-quote (car row)) "," (itoa (cadr row)))
                     fh
                   )
                 )
                 (close fh)
                 (setq fh nil)
                 (sds:txtcsv-print-summary groups blanks csvPath)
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
