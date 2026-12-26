;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSATTIMP — Import edited attribute values from CSV back into blocks by handle
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:attimp-clean-path (raw / s n)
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

(defun sds:attimp-locked-p (layName / rec flg)
  (setq rec (tblsearch "LAYER" layName))
  (if rec
    (progn
      (setq flg (cdr (assoc 70 rec)))
      (and (= (type flg) 'INT) (/= (logand flg 4) 0))
    )
    nil
  )
)

(defun sds:attimp-parse-line (rawLine / line len i ch inQ cur fields)
  (setq line (vl-string-right-trim "\r\n" rawLine)
        len  (strlen line)
        i    1
        inQ  nil
        cur  ""
        fields nil
  )
  (while (<= i len)
    (setq ch (substr line i 1))
    (cond
      (inQ
       (if (= ch "\"")
         (if (and (< i len) (= (substr line (1+ i) 1) "\""))
           (setq cur (strcat cur "\"")
                 i   (+ i 2)
           )
           (setq inQ nil
                 i   (1+ i)
           )
         )
         (setq cur (strcat cur ch)
               i   (1+ i)
         )
       )
      )
      ((and (= ch "\"") (= cur ""))
       (setq inQ T
             i   (1+ i)
       )
      )
      ((= ch ",")
       (setq fields (cons cur fields)
             cur    ""
             i      (1+ i)
       )
      )
      (T
       (setq cur (strcat cur ch)
             i   (1+ i)
       )
      )
    )
  )
  (reverse (cons cur fields))
)

(defun sds:attimp-drop (n lst)
  (while (and (> n 0) lst)
    (setq lst (cdr lst)
          n   (1- n)
    )
  )
  lst
)

(defun sds:attimp-pair-tags (tags vals / out)
  (setq out nil)
  (while (and tags vals)
    (if (/= (car tags) "")
      (setq out (cons (cons (car tags) (car vals)) out))
    )
    (setq tags (cdr tags)
          vals (cdr vals)
    )
  )
  (reverse out)
)

(defun sds:attimp-apply-row (hdlStr tagCols valCols / en ed valMap sub sed aTag hit updated)
  (setq updated 0)
  (if (/= hdlStr "")
    (progn
      (setq en (vl-catch-all-apply 'handent (list hdlStr)))
      (if (and (not (vl-catch-all-error-p en))
               en
               (setq ed (entget en))
               (= (cdr (assoc 0 ed)) "INSERT")
               (= (cdr (assoc 66 ed)) 1)
               (not (sds:attimp-locked-p (cdr (assoc 8 ed))))
          )
        (progn
          (setq valMap (sds:attimp-pair-tags tagCols valCols)
                sub    (entnext en)
          )
          (while (and sub (setq sed (entget sub)) (/= (cdr (assoc 0 sed)) "SEQEND"))
            (if (and (= (cdr (assoc 0 sed)) "ATTRIB")
                     (not (sds:attimp-locked-p (cdr (assoc 8 sed))))
                )
              (progn
                (setq aTag (strcase (cdr (assoc 2 sed)))
                      hit  (assoc aTag valMap)
                )
                (if hit
                  (progn
                    (entmod (subst (cons 1 (cdr hit)) (assoc 1 sed) sed))
                    (setq updated (1+ updated))
                  )
                )
              )
            )
            (setq sub (entnext sub))
          )
          (if (> updated 0)
            (entupd en)
          )
        )
      )
    )
  )
  updated
)

(defun C:SDSATTIMP ( / *error* old-ce sds-undo-doc undo-on fh rawPath inPath
                       hdrLine hdrCols tagCols line fields hdlStr rowUpd
                       totAtts totBlks)
  (defun *error* (msg)
    (if fh
      (progn
        (vl-catch-all-apply 'close (list fh))
        (setq fh nil)
      )
    )
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*"))
        )
      (princ (strcat "\nSDSATTIMP error: " msg))
    )
    (princ)
  )

  (setq old-ce       (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on      nil
        fh           nil
  )
  (setvar "CMDECHO" 0)

  (setq rawPath (getstring T "\nEnter input CSV file path: ")
        inPath  (sds:attimp-clean-path rawPath)
  )
  (cond
    ((= inPath "")
     (princ "\nSDSATTIMP: Blank input file path.")
    )
    ((null (setq fh (open inPath "r")))
     (princ (strcat "\nSDSATTIMP: Cannot open CSV file '" inPath "'."))
    )
    (T
     (setq hdrLine (read-line fh))
     (if (null hdrLine)
       (princ "\nSDSATTIMP: CSV file is empty.")
       (progn
         (setq hdrCols (sds:attimp-parse-line hdrLine)
               tagCols (mapcar
                         (function
                           (lambda (s)
                             (strcase (vl-string-trim " \t\r\n" s))
                           )
                         )
                         (sds:attimp-drop 5 hdrCols)
                       )
         )
         (if (null tagCols)
           (princ "\nSDSATTIMP: CSV header contains no attribute columns (columns 6+).")
           (progn
             (vla-StartUndoMark sds-undo-doc)
             (setq undo-on T
                   totAtts 0
                   totBlks 0
             )
             (while (setq line (read-line fh))
               (if (/= (vl-string-trim " \t\r\n" line) "")
                 (progn
                   (setq fields (sds:attimp-parse-line line)
                         hdlStr (vl-string-trim " \t" (car fields))
                         rowUpd (sds:attimp-apply-row hdlStr tagCols (sds:attimp-drop 5 fields))
                   )
                   (if (> rowUpd 0)
                     (setq totAtts (+ totAtts rowUpd)
                           totBlks (1+ totBlks)
                     )
                   )
                 )
               )
             )
             (princ
               (strcat
                 "\nSDSATTIMP: Updated "
                 (itoa totAtts)
                 " attribute(s) across "
                 (itoa totBlks)
                 " block(s)."
               )
             )
           )
         )
       )
     )
     (close fh)
     (setq fh nil)
    )
  )

  (if fh
    (progn
      (vl-catch-all-apply 'close (list fh))
      (setq fh nil)
    )
  )
  (if old-ce (setvar "CMDECHO" old-ce))
  (if (and undo-on sds-undo-doc)
    (progn
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-on nil)
    )
  )
  (princ)
)

(princ)
