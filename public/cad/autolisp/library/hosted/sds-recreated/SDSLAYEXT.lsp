;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSLAYEXT — Export complete layer table properties and entity counts to CSV
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:layext-trim-path (s / res)
  (if (= (type s) 'STR)
    (progn
      (setq res (vl-string-trim " \t\r\n" s))
      (if (and (>= (strlen res) 2)
               (= (substr res 1 1) "\"")
               (= (substr res (strlen res) 1) "\""))
        (setq res (substr res 2 (- (strlen res) 2)))
      )
      (vl-string-trim " \t\r\n" res)
    )
    ""
  )
)

(defun sds:layext-csv-cell (s / pos out)
  (if (not (= (type s) 'STR)) (setq s ""))
  (if (or (vl-string-position 44 s) (vl-string-position 34 s))
    (progn
      (setq out "")
      (while (setq pos (vl-string-position 34 s))
        (setq out (strcat out (substr s 1 pos) "\"\"")
              s (substr s (+ pos 2))
        )
      )
      (strcat "\"" out s "\"")
    )
    s
  )
)

(defun sds:layext-tally-ents (/ en ed etype lay key hit counts)
  (setq counts nil
        en (entnext)
  )
  (while en
    (setq ed (entget en)
          etype (cdr (assoc 0 ed))
          lay (cdr (assoc 8 ed))
    )
    (if (and lay (not (member etype '("VERTEX" "SEQEND"))))
      (progn
        (setq key (strcase lay)
              hit (assoc key counts)
        )
        (if hit
          (setq counts (subst (cons key (1+ (cdr hit))) hit counts))
          (setq counts (cons (cons key 1) counts))
        )
      )
    )
    (setq en (entnext en))
  )
  counts
)

(defun sds:layext-plot-flag (layName / lent ed p290)
  (setq lent (tblobjname "LAYER" layName))
  (if lent
    (progn
      (setq ed (entget lent)
            p290 (assoc 290 ed)
      )
      (if (and p290 (= (cdr p290) 0)) "No" "Yes")
    )
    "Yes"
  )
)

(defun C:SDSLAYEXT (/ *error* old-ce fh path counts row name rawCol isOn absCol
                      ltype flg70 isFrz isLck isPlt hit entCnt layCnt)
  (defun *error* (msg)
    (if fh (progn (close fh) (setq fh nil)))
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSLAYEXT error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq path (sds:layext-trim-path (getstring T "\nOutput CSV file path: ")))
  (cond
    ((= path "")
      (princ "\nNo output CSV path entered.")
    )
    ((null (setq fh (open path "w")))
      (princ (strcat "\nUnable to open CSV file for writing: " path))
    )
    (T
      (setq counts (sds:layext-tally-ents)
            layCnt 0
      )
      (write-line "Layer,Color,Linetype,On,Frozen,Locked,Plot,EntityCount" fh)
      (setq row (tblnext "LAYER" T))
      (while row
        (setq name (cdr (assoc 2 row)))
        (if name
          (progn
            (setq rawCol (if (cdr (assoc 62 row)) (cdr (assoc 62 row)) 7)
                  isOn (if (>= rawCol 0) "Yes" "No")
                  absCol (abs rawCol)
                  ltype (if (cdr (assoc 6 row)) (cdr (assoc 6 row)) "Continuous")
                  flg70 (if (cdr (assoc 70 row)) (cdr (assoc 70 row)) 0)
                  isFrz (if (> (logand flg70 1) 0) "Yes" "No")
                  isLck (if (> (logand flg70 4) 0) "Yes" "No")
                  isPlt (sds:layext-plot-flag name)
                  hit (assoc (strcase name) counts)
                  entCnt (if hit (cdr hit) 0)
            )
            (write-line
              (strcat (sds:layext-csv-cell name) ","
                      (itoa absCol) ","
                      (sds:layext-csv-cell ltype) ","
                      isOn ","
                      isFrz ","
                      isLck ","
                      isPlt ","
                      (itoa entCnt)
              )
              fh
            )
            (setq layCnt (1+ layCnt))
          )
        )
        (setq row (tblnext "LAYER"))
      )
      (princ (strcat "\nSDSLAYEXT: Exported " (itoa layCnt) " layer(s) to " path "."))
    )
  )

  (if fh (progn (close fh) (setq fh nil)))
  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
