;;; DSTTREE.lsp
;;;
;;; Reads a sheet set (.dst) and writes a text tree of its drawings
;;; with each sheet number and title. Read-only.
;;;
;;; Use it: See which drawings a sheet set uses and where they live,
;;; without opening the Sheet Set Manager.
;;;
;;; Command: DSTTREE
;;; From the EASYWORKFLOW suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun DSTT:line (s)
  (setq DSTT:*out* (cons s DSTT:*out*))
)

(defun DSTT:read-bytes (path / stm res v)
  (setq stm (vl-catch-all-apply 'vlax-create-object (list "ADODB.Stream")))
  (if (or (null stm) (vl-catch-all-error-p stm))
    "ADODB.Stream not available"
    (progn
      (setq res
        (vl-catch-all-apply
          (function
            (lambda ()
              (vlax-put-property stm 'Type 1)
              (vlax-invoke stm 'Open)
              (vlax-invoke stm 'LoadFromFile path)
              (vlax-put-property stm 'Position 0)
              (setq v (vlax-invoke-method stm 'Read -1))
              (if (= (type v) 'VARIANT) (setq v (vlax-variant-value v)))
              (if (= (type v) 'SAFEARRAY) (vlax-safearray->list v) v)
            )
          )
          nil
        )
      )
      (vl-catch-all-apply 'vlax-invoke (list stm 'Close))
      (vl-catch-all-apply 'vlax-release-object (list stm))
      (cond
        ((vl-catch-all-error-p res) (vl-catch-all-error-message res))
        ((listp res) res)
        (T "unexpected data returned from binary read")
      )
    )
  )
)

(defun DSTT:decode (bytes)
  (mapcar
    (function
      (lambda (c / hc)
        (setq hc (lsh c -4))
        (logand 255
          (+ 255
             (lsh (logand 15 (+ hc (if (= 1 (logand hc 1)) 6 8))) 4)
             (boole 6 (logand c 15) 13)
          )
        )
      )
    )
    bytes
  )
)

(defun DSTT:utf8 (lst / out b)
  (while lst
    (setq b (car lst) lst (cdr lst))
    (cond
      ((< b 128) (setq out (cons b out)))
      ((and (>= b 194) (< b 224) lst)
       (setq out (cons (+ (lsh (logand b 31) 6) (logand (car lst) 63)) out)
             lst (cdr lst))
      )
      ((and (>= b 224) (< b 240) (cdr lst))
       (setq out (cons (+ (lsh (logand b 15) 12)
                          (lsh (logand (car lst) 63) 6)
                          (logand (cadr lst) 63))
                       out)
             lst (cddr lst))
      )
      ((and (>= b 240) (cddr lst))
       (setq out (cons 63 out) lst (cdddr lst))
      )
      (T (setq out (cons 63 out)))
    )
  )
  (reverse out)
)

(defun DSTT:to-string (codes / s)
  (setq codes (vl-remove 0 codes))
  (if (vl-some (function (lambda (b) (> b 127))) codes)
    (progn
      (setq s (vl-catch-all-apply 'vl-list->string (list (DSTT:utf8 codes))))
      (if (or (vl-catch-all-error-p s) (/= (type s) 'STR))
        (setq s (vl-list->string codes))
      )
    )
    (setq s (vl-list->string codes))
  )
  s
)

(defun DSTT:replace (new old s / i)
  (setq i 0)
  (while (setq i (vl-string-search old s i))
    (setq s (vl-string-subst new old s i)
          i (+ i (strlen new)))
  )
  s
)

(defun DSTT:unesc (s)
  (setq s (DSTT:replace "<"  "&lt;"   s))
  (setq s (DSTT:replace ">"  "&gt;"   s))
  (setq s (DSTT:replace "\"" "&quot;" s))
  (setq s (DSTT:replace "'"  "&apos;" s))
  (DSTT:replace "&" "&amp;" s)
)

(defun DSTT:between (s otag ctag start / a b)
  (if (and (setq a (vl-string-search otag s start))
           (setq b (vl-string-search ctag s a)))
    (cons (substr s (1+ a) (- (+ b (strlen ctag)) a))
          (+ b (strlen ctag)))
  )
)

(defun DSTT:cut (s otag ctag / a b)
  (if (and (setq a (vl-string-search otag s))
           (setq b (vl-string-search ctag s a)))
    (strcat (substr s 1 a) (substr s (+ b (strlen ctag) 1)))
    s
  )
)

(defun DSTT:prop (s name / i j)
  (if (and (setq i (vl-string-search (strcat "<AcSmProp propname=\"" name "\"") s))
           (setq i (vl-string-search ">" s i))
           (/= (substr s i 1) "/")
           (setq j (vl-string-search "</AcSmProp>" s i)))
    (DSTT:unesc (substr s (+ i 2) (- j i 1)))
  )
)

(defun DSTT:split (s d / i out)
  (while (setq i (vl-string-search d s))
    (setq out (cons (substr s 1 i) out)
          s   (substr s (+ i 2)))
  )
  (reverse (cons s out))
)

(defun DSTT:join (lst d / s x)
  (setq s (car lst))
  (foreach x (cdr lst) (setq s (strcat s d x)))
  s
)

(defun DSTT:drop (n lst)
  (repeat n (setq lst (cdr lst)))
  lst
)

(defun DSTT:abs-p (p)
  (or (= (substr p 2 1) ":")
      (= (substr p 1 2) "\\\\")
      (= (substr p 1 2) "//"))
)

(defun DSTT:pcomps (p / unc out x)
  (setq p (vl-string-translate "/" "\\" p))
  (if (= (substr p 1 2) "\\\\")
    (setq unc T p (substr p 3))
  )
  (foreach x (DSTT:split p "\\")
    (cond
      ((or (= x "") (= x ".")))
      ((= x "..") (if (cdr out) (setq out (cdr out))))
      (T (setq out (cons x out)))
    )
  )
  (setq out (reverse out))
  (if (and unc out)
    (setq out (cons (strcat "\\\\" (car out)) (cdr out)))
  )
  out
)

(defun DSTT:resolve (fn rel dstdir / c1 c2)
  (if (and fn (/= fn "")) (setq c1 (DSTT:pcomps fn)))
  (if (and rel (/= rel ""))
    (setq c2 (DSTT:pcomps (if (DSTT:abs-p rel) rel (strcat dstdir rel))))
  )
  (cond
    ((and c1 (findfile (DSTT:join c1 "\\"))) (list c1 T))
    ((and c2 (findfile (DSTT:join c2 "\\"))) (list c2 T))
    (c1 (list c1 nil))
    (c2 (list c2 nil))
  )
)

(defun DSTT:sheet-label (num ttl lay / s)
  (setq s (strcat (if (and num (/= num "")) (strcat num "  ") "")
                  (if (and ttl (/= ttl "")) ttl "(untitled)")))
  (if (and lay (/= lay "")) (strcat s "  [" lay "]") s)
)

(defun DSTT:sheets (xml dstdir / pos hit blk lay res out)
  (setq pos 0)
  (while (setq hit (DSTT:between xml "<AcSmSheet " "</AcSmSheet>" pos))
    (setq blk (car hit) pos (cdr hit))
    (setq lay (DSTT:between blk "<AcSmAcDbLayoutReference" "</AcSmAcDbLayoutReference>" 0))
    (setq lay (if lay (car lay) ""))
    (setq res (DSTT:resolve (DSTT:prop lay "FileName")
                            (DSTT:prop lay "Relative_FileName")
                            dstdir))
    (setq blk (DSTT:cut blk "<AcSmSheetViews" "</AcSmSheetViews>"))
    (setq out (cons (list res
                          (DSTT:prop blk "Number")
                          (DSTT:prop blk "Title")
                          (DSTT:prop lay "Name"))
                    out))
  )
  (reverse out)
)

(defun DSTT:common (a b / out)
  (while (and a b (= (strcase (car a)) (strcase (car b))))
    (setq out (cons (car a) out) a (cdr a) b (cdr b))
  )
  (reverse out)
)

(defun DSTT:emit (items pre / it key grp dirs files n i lastp sub lbl)
  (foreach it items
    (if (cdar it)
      (progn
        (setq key (strcase (caar it)))
        (if (setq grp (assoc key dirs))
          (setq dirs (subst (list key (cadr grp)
                                  (cons (cons (cdar it) (cdr it)) (caddr grp)))
                            grp dirs))
          (setq dirs (cons (list key (caar it) (list (cons (cdar it) (cdr it))))
                           dirs))
        )
      )
      (setq files (cons it files))
    )
  )
  (setq dirs  (vl-sort dirs  (function (lambda (a b) (< (car a) (car b)))))
        files (vl-sort files (function (lambda (a b) (< (strcase (caar a)) (strcase (caar b))))))
        n     (+ (length dirs) (length files))
        i     0)
  (foreach grp dirs
    (setq i (1+ i) lastp (= i n))
    (DSTT:line (strcat pre (if lastp "\\---" "+---") (cadr grp)))
    (DSTT:emit (reverse (caddr grp)) (strcat pre (if lastp "    " "|   ")))
  )
  (foreach it files
    (setq i (1+ i) lastp (= i n))
    (DSTT:line (strcat pre (if lastp "\\---" "+---") (caar it)
                       (if (cadr it) "" "   <<< NOT FOUND")))
    (setq sub (strcat pre (if lastp "    " "|   ") "    - "))
    (foreach lbl (caddr it) (DSTT:line (strcat sub lbl)))
  )
)

(defun DSTT:open-w (path / fh)
  (setq fh (vl-catch-all-apply 'open (list path "w" "utf8")))
  (if (or (null fh) (vl-catch-all-error-p fh))
    (setq fh (vl-catch-all-apply 'open (list path "w")))
  )
  (if (vl-catch-all-error-p fh) nil fh)
)

(defun c:DSTTREE (/ cur kw dst dstdir bytes xml recs r comps key lbl f
                    files nofile seen root d items miss outpath fh ln)

  (setq cur (getvar "SSFOUND"))
  (if (not (and (= (type cur) 'STR) (/= cur "") (findfile cur)))
    (setq cur nil)
  )
  (if cur
    (progn
      (initget "Yes Browse")
      (setq kw (getkword (strcat "\n  Sheet set: " cur
                                 "\n  Use it? [Yes/Browse] <Yes>: ")))
      (if (/= kw "Browse") (setq dst cur))
    )
  )
  (if (not dst)
    (setq dst (getfiled "Select sheet set (DST)" (getvar "DWGPREFIX") "dst" 0))
  )
  (if dst (setq dstdir (strcat (vl-filename-directory dst) "\\")))

  (cond
    ((not dst)
     (princ "\n  DSTTREE: cancelled.")
    )
    ((not (listp (setq bytes (DSTT:read-bytes dst))))
     (princ (strcat "\n  [!] DSTTREE: could not read \"" dst "\" - " bytes))
    )
    ((null bytes)
     (princ "\n  [!] DSTTREE: file is empty.")
    )
    ((not (vl-string-search "<AcSmDatabase"
            (setq xml (DSTT:to-string (DSTT:decode bytes)))))
     (princ "\n  [!] DSTTREE: decode failed -- not a recognizable sheet set file.")
    )
    ((null (setq recs (DSTT:sheets xml dstdir)))
     (princ "\n  DSTTREE: sheet set contains no sheets.")
    )
    (T
     (setq bytes nil xml nil)

     (foreach r recs
       (setq lbl (DSTT:sheet-label (nth 1 r) (nth 2 r) (nth 3 r)))
       (if (car r)
         (progn
           (setq comps (car (car r))
                 key   (strcase (DSTT:join comps "\\")))
           (if (setq f (assoc key files))
             (setq files (subst (list key (nth 1 f) (nth 2 f)
                                      (append (nth 3 f) (list lbl)))
                                f files))
             (setq files (cons (list key comps (cadr (car r)) (list lbl)) files))
           )
         )
         (setq nofile (cons lbl nofile))
       )
     )
     (setq nofile (reverse nofile)
           files  (reverse files))

     (setq miss 0)
     (foreach f files
       (if (not (nth 2 f)) (setq miss (1+ miss)))
       (setq d (reverse (cdr (reverse (nth 1 f)))))
       (if seen
         (setq root (DSTT:common root d))
         (setq root d seen T)
       )
     )
     (setq items
       (mapcar
         (function
           (lambda (f)
             (list (DSTT:drop (length root) (nth 1 f)) (nth 2 f) (nth 3 f))
           )
         )
         files
       )
     )

     (setq DSTT:*out* nil)
     (DSTT:line "SHEET SET FILE TREE")
     (DSTT:line (strcat "DST:        " dst))
     (DSTT:line (strcat "Generated:  "
                        (menucmd "M=$(edtime,$(getvar,date),YYYY-MO-DD HH:MM)")))
     (DSTT:line (strcat "Sheets: " (itoa (length recs))
                        "   DWGs: " (itoa (length files))
                        "   DWGs not found: " (itoa miss)
                        "   Sheets with no DWG reference: " (itoa (length nofile))))
     (DSTT:line "")
     (if files
       (progn
         (DSTT:line (if root (strcat (DSTT:join root "\\") "\\") "(no common root folder)"))
         (DSTT:emit items "")
       )
     )
     (if nofile
       (progn
         (DSTT:line "")
         (DSTT:line "SHEETS WITH NO DWG REFERENCE:")
         (foreach lbl nofile (DSTT:line (strcat "  - " lbl)))
       )
     )
     (setq DSTT:*out* (reverse DSTT:*out*))

     (setq outpath (strcat dstdir (vl-filename-base dst) "-FILETREE.txt"))
     (if (not (setq fh (DSTT:open-w outpath)))
       (progn
         (setq outpath (strcat (getvar "TEMPPREFIX") (vl-filename-base dst) "-FILETREE.txt"))
         (setq fh (DSTT:open-w outpath))
       )
     )
     (if fh
       (progn
         (foreach ln DSTT:*out* (write-line ln fh))
         (close fh)
       )
     )

     (princ "\n")
     (foreach ln DSTT:*out* (princ (strcat "\n" ln)))
     (if fh
       (progn
         (princ (strcat "\n\n  DSTTREE: written to " outpath))
         (startapp "notepad.exe" (strcat "\"" outpath "\""))
       )
       (princ "\n\n  [!] DSTTREE: could not write the .txt (tree above is command-line only).")
     )
     (setq DSTT:*out* nil)
    )
  )
  (princ)
)

(princ "\nDSTTREE loaded. Type DSTTREE to run it.")
(princ)
