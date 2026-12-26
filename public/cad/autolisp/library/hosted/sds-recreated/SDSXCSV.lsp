;;; SDSXCSV.lsp — Export complete Xref inventory (name, mode, status, path) to CSV
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:xcsv-get-path (rec xname / p bEnt ed)
  (setq p (cdr (assoc 1 rec)))
  (if (and (= (type p) 'STR) (> (strlen p) 0))
    p
    (progn
      (setq bEnt (tblobjname "BLOCK" xname))
      (if bEnt
        (progn
          (setq ed (entget bEnt)
                p (cdr (assoc 1 ed))
          )
          (if (= (type p) 'STR) p "")
        )
        ""
      )
    )
  )
)

(defun sds:xcsv-escape (s / needsQ out i len ch)
  (if (not (= (type s) 'STR))
    ""
    (progn
      (setq needsQ (or (vl-string-search "," s)
                       (vl-string-search "\"" s)
                       (vl-string-search "\n" s)
                       (vl-string-search "\r" s))
      )
      (if (not needsQ)
        s
        (progn
          (setq out "\""
                i 1
                len (strlen s)
          )
          (while (<= i len)
            (setq ch (substr s i 1))
            (if (= ch "\"")
              (setq out (strcat out "\"\""))
              (setq out (strcat out ch))
            )
            (setq i (1+ i))
          )
          (strcat out "\"")
        )
      )
    )
  )
)

(defun sds:xcsv-collect-rows (/ rec flg xname mode status xpath rows)
  (setq rows nil
        rec (tblnext "BLOCK" T)
  )
  (while rec
    (setq flg (cdr (assoc 70 rec)))
    (if (and (= (type flg) 'INT) (= 4 (logand 4 flg)))
      (progn
        (setq xname (cdr (assoc 2 rec)))
        (if (= (type xname) 'STR)
          (progn
            (setq mode   (if (= 8 (logand 8 flg)) "Overlay" "Attach")
                  status (if (= 32 (logand 32 flg)) "Loaded" "Unloaded")
                  xpath  (sds:xcsv-get-path rec xname)
                  rows   (cons (list xname mode status xpath) rows)
            )
          )
        )
      )
    )
    (setq rec (tblnext "BLOCK"))
  )
  (reverse rows)
)

(defun C:SDSXCSV (/ *error* fn fh rows row cnt)
  (defun *error* (msg)
    (if fh
      (progn
        (close fh)
        (setq fh nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSXCSV error: " msg))
    )
    (princ)
  )

  (setq fh nil
        cnt 0
  )

  (setq fn (getstring T "\nOutput CSV filename: "))
  (if (= (type fn) 'STR)
    (setq fn (vl-string-trim " \t" fn))
  )

  (if (or (null fn) (= fn ""))
    (princ "\nSDSXCSV: No filename specified; cancelled.")
    (progn
      (setq rows (sds:xcsv-collect-rows)
            fh (open fn "w")
      )
      (if (null fh)
        (princ (strcat "\nSDSXCSV: Could not open \"" fn "\" for writing."))
        (progn
          (write-line "Name,Mode,Status,Path" fh)
          (foreach row rows
            (write-line
              (strcat
                (sds:xcsv-escape (nth 0 row)) ","
                (sds:xcsv-escape (nth 1 row)) ","
                (sds:xcsv-escape (nth 2 row)) ","
                (sds:xcsv-escape (nth 3 row))
              )
              fh
            )
            (setq cnt (1+ cnt))
          )
          (close fh)
          (setq fh nil)
          (princ (strcat "\nSDSXCSV: Wrote " (itoa cnt) " Xref row(s) to \"" fn "\"."))
        )
      )
    )
  )

  (princ)
)

(princ)
