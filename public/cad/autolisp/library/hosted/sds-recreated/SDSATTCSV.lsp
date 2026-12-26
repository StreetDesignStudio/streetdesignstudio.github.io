;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSATTCSV — Export selected block attributes and coordinates cleanly to CSV
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:attcsv-clean-path (raw / s n)
  (if (= (type raw) 'STR)
    (progn
      (setq s (vl-string-trim " \t\r\n" raw)
            n (strlen s)
      )
      (if (and (>= n 2) (= (substr s 1 1) "\"") (= (substr s n 1) "\""))
        (substr s 2 (- n 2))
        s
      )
    )
    ""
  )
)

(defun sds:attcsv-escape (str / s needsQ idx len ch out)
  (setq s (if (= (type str) 'STR) str ""))
  (setq needsQ
    (or (vl-string-search "," s)
        (vl-string-search "\"" s)
        (vl-string-search "\n" s)
        (vl-string-search "\r" s)
    )
  )
  (if needsQ
    (progn
      (setq idx 1
            len (strlen s)
            out "\""
      )
      (while (<= idx len)
        (setq ch (substr s idx 1))
        (if (= ch "\"")
          (setq out (strcat out "\"\""))
          (setq out (strcat out ch))
        )
        (setq idx (1+ idx))
      )
      (strcat out "\"")
    )
    s
  )
)

(defun sds:attcsv-join (lst / out first item)
  (setq out   ""
        first T
  )
  (foreach item lst
    (if first
      (setq out   (sds:attcsv-escape item)
            first nil
      )
      (setq out (strcat out "," (sds:attcsv-escape item)))
    )
  )
  out
)

(defun sds:attcsv-blk-name (en ed / obj res)
  (setq obj (vl-catch-all-apply 'vlax-ename->vla-object (list en)))
  (if (and (not (vl-catch-all-error-p obj)) obj)
    (progn
      (setq res (vl-catch-all-apply 'vlax-get (list obj 'EffectiveName)))
      (if (and (not (vl-catch-all-error-p res)) (= (type res) 'STR) (/= res ""))
        res
        (cdr (assoc 2 ed))
      )
    )
    (cdr (assoc 2 ed))
  )
)

(defun sds:attcsv-read-attrs (insEn / sub sed tag val pairs)
  (setq sub   (entnext insEn)
        pairs nil
  )
  (while (and sub (setq sed (entget sub)) (/= (cdr (assoc 0 sed)) "SEQEND"))
    (if (= (cdr (assoc 0 sed)) "ATTRIB")
      (progn
        (setq tag (strcase (cdr (assoc 2 sed)))
              val (if (assoc 1 sed) (cdr (assoc 1 sed)) "")
        )
        (if (null (assoc tag pairs))
          (setq pairs (cons (cons tag val) pairs))
        )
      )
    )
    (setq sub (entnext sub))
  )
  (reverse pairs)
)

(defun C:SDSATTCSV ( / *error* old-ce fh ss rawPath outPath idx cnt en ed
                       hdl bName lay pt attrs tagSet rows pair sortedTags
                       rowData baseCols tag hit)
  (defun *error* (msg)
    (if fh
      (progn
        (vl-catch-all-apply 'close (list fh))
        (setq fh nil)
      )
    )
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*"))
        )
      (princ (strcat "\nSDSATTCSV error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        fh     nil
  )
  (setvar "CMDECHO" 0)

  (princ "\nSelect attributed blocks to export: ")
  (setq ss (ssget '((0 . "INSERT") (66 . 1))))
  (cond
    ((null ss)
     (princ "\nSDSATTCSV: No attributed blocks selected.")
    )
    (T
     (setq rawPath (getstring T "\nEnter output CSV file path: ")
           outPath (sds:attcsv-clean-path rawPath)
     )
     (if (= outPath "")
       (princ "\nSDSATTCSV: Blank output path; export cancelled.")
       (progn
         (setq idx    0
               cnt    (sslength ss)
               tagSet nil
               rows   nil
         )
         (while (< idx cnt)
           (setq en (ssname ss idx)
                 ed (entget en)
           )
           (if (and ed (= (cdr (assoc 0 ed)) "INSERT") (= (cdr (assoc 66 ed)) 1))
             (progn
               (setq hdl   (cdr (assoc 5 ed))
                     bName (sds:attcsv-blk-name en ed)
                     lay   (cdr (assoc 8 ed))
                     pt    (cdr (assoc 10 ed))
                     attrs (sds:attcsv-read-attrs en)
               )
               (foreach pair attrs
                 (if (null (member (car pair) tagSet))
                   (setq tagSet (cons (car pair) tagSet))
                 )
               )
               (setq rows
                 (cons
                   (list
                     hdl
                     bName
                     lay
                     (rtos (car pt) 2 4)
                     (rtos (cadr pt) 2 4)
                     attrs
                   )
                   rows
                 )
               )
             )
           )
           (setq idx (1+ idx))
         )
         (setq rows       (reverse rows)
               sortedTags (vl-sort tagSet '<)
         )
         (if (null rows)
           (princ "\nSDSATTCSV: No valid attributed blocks to export.")
           (progn
             (setq fh (open outPath "w"))
             (if (null fh)
               (princ (strcat "\nSDSATTCSV: Unable to open '" outPath "' for writing."))
               (progn
                 (write-line
                   (sds:attcsv-join (append '("Handle" "BlockName" "Layer" "X" "Y") sortedTags))
                   fh
                 )
                 (foreach rowData rows
                   (setq baseCols
                     (list
                       (nth 0 rowData)
                       (nth 1 rowData)
                       (nth 2 rowData)
                       (nth 3 rowData)
                       (nth 4 rowData)
                     )
                         attrs (nth 5 rowData)
                   )
                   (foreach tag sortedTags
                     (setq hit (assoc tag attrs))
                     (setq baseCols (append baseCols (list (if hit (cdr hit) ""))))
                   )
                   (write-line (sds:attcsv-join baseCols) fh)
                 )
                 (close fh)
                 (setq fh nil)
                 (princ
                   (strcat
                     "\nSDSATTCSV: Exported "
                     (itoa (length rows))
                     " block(s) to '"
                     outPath
                     "'."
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

  (if fh
    (progn
      (vl-catch-all-apply 'close (list fh))
      (setq fh nil)
    )
  )
  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
