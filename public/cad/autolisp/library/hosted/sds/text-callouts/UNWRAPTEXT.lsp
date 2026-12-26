;;; UNWRAPTEXT.lsp
;;;
;;; Turns multiline MText into one line and fits the box to it.
;;; Formatting, layer, mask and rotation are kept.
;;;
;;; Use it: Turn a wrapped MText note into a single line for a table
;;; cell or label.
;;;
;;; Command: UNWRAPTEXT   Aliases: UWTX
;;; From the EASYTEXT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun RC:defaults ()
  (if (null *rc:removecol*)     (setq *rc:removecol* 3))
  (if (null *rc:installcol*)    (setq *rc:installcol* 3))
  (if (null *rc:mask*)          (setq *rc:mask* T))
  (if (null *rc:outtype*)       (setq *rc:outtype* "Mleader"))
  (if (null *rc:skiprotate*)    (setq *rc:skiprotate* T))
  (if (null *rc:preview*)       (setq *rc:preview* T))
  (if (null *rc:mtextjust*)     (setq *rc:mtextjust* 5))
  (if (null *rc:deletesource*)  (setq *rc:deletesource* T))
  (if (null *rc:height*)        (setq *rc:height* (getvar "TEXTSIZE")))
  (if (null *rc:style*)         (setq *rc:style* (getvar "TEXTSTYLE")))
  (if (null *rc:maskoffset*)    (setq *rc:maskoffset* 1.33))
  (princ)
)

(defun RC:maskoffset ()
  *rc:maskoffset*
)

(defun MTF:fixmaskoffset (data / g90)
  (setq g90 (cdr (assoc 90 data)))
  (if (and g90 (/= g90 0))
    (if (assoc 45 data)
      (subst (cons 45 (RC:maskoffset)) (assoc 45 data) data)
      (append data (list (cons 45 (RC:maskoffset))))
    )
    data
  )
)

(defun RC:stripcodes (s / out i ch len)
  (setq out "" i 1 len (strlen s))
  (while (<= i len)
    (setq ch (substr s i 1))
    (cond
      ((or (= ch "{") (= ch "}"))
        (setq i (1+ i))
      )
      ((and (= ch "\\") (<= (1+ i) len)
            (or (= (substr s (1+ i) 1) "P") (= (substr s (1+ i) 1) "p")))
        (setq out (strcat out "\n"))
        (setq i (+ i 2))
      )
      ((and (= ch "\\") (<= (1+ i) len)
            (or (= (substr s (1+ i) 1) "f") (= (substr s (1+ i) 1) "F")))
        (progn
          (setq i (+ i 2))
          (while (and (<= i len) (/= (substr s i 1) ";"))
            (setq i (1+ i))
          )
          (if (and (<= i len) (= (substr s i 1) ";"))
            (setq i (1+ i))
          )
        )
      )
      ((and (= ch "\\") (<= (1+ i) len))
        (progn
          (setq i (+ i 2))
          (while (and (<= i len)
                      (or (and (>= (ascii (substr s i 1)) 48) (<= (ascii (substr s i 1)) 57))
                          (= (substr s i 1) ".")))
            (setq i (1+ i))
          )
          (if (and (<= i len) (= (substr s i 1) ";"))
            (setq i (1+ i))
          )
        )
      )
      (T
        (setq out (strcat out ch))
        (setq i (1+ i))
      )
    )
  )
  out
)

(defun RC:splitlines (s / lines cur i len ch)
  (setq lines '() cur "" i 1 len (strlen s))
  (while (<= i len)
    (setq ch (substr s i 1))
    (if (= ch "\n")
      (progn (setq lines (append lines (list cur))) (setq cur ""))
      (setq cur (strcat cur ch))
    )
    (setq i (1+ i))
  )
  (setq lines (append lines (list cur)))
  lines
)

(defun RC:textwidth (str ht stylename / p1p2)
  (if (= str "")
    0.0
    (progn
      (setq p1p2
        (textbox
          (list
            (cons 0 "TEXT")
            (cons 1 str)
            (cons 40 ht)
            (cons 7 stylename)
          )
        )
      )
      (- (car (cadr p1p2)) (car (car p1p2)))
    )
  )
)

(defun UWT:rawtext (edata / s pair)
  (setq s "")
  (foreach pair edata
    (if (member (car pair) '(1 3))
      (setq s (strcat s (cdr pair)))
    )
  )
  s
)

(defun UWT:replacebreaks (s / out i len ch brkcount)
  (setq out "" i 1 len (strlen s) brkcount 0)
  (while (<= i len)
    (setq ch (substr s i 1))
    (cond
      ((and (= ch "\\") (<= (1+ i) len)
            (or (= (substr s (1+ i) 1) "P") (= (substr s (1+ i) 1) "p")))
        (setq out (strcat out " "))
        (setq brkcount (1+ brkcount))
        (setq i (+ i 2))
      )
      ((or (= ch "\r") (= ch "\n"))
        (setq out (strcat out " "))
        (setq brkcount (1+ brkcount))
        (setq i (1+ i))
      )
      (T
        (setq out (strcat out ch))
        (setq i (1+ i))
      )
    )
  )
  (list out brkcount)
)

(defun UWT:collapsespaces (s / out i len ch lastwasspace)
  (setq out "" i 1 len (strlen s) lastwasspace nil)
  (while (<= i len)
    (setq ch (substr s i 1))
    (if (= ch " ")
      (progn
        (if (not lastwasspace) (setq out (strcat out " ")))
        (setq lastwasspace T)
      )
      (progn
        (setq out (strcat out ch))
        (setq lastwasspace nil)
      )
    )
    (setq i (1+ i))
  )
  out
)

(defun UWT:trim (s / len)
  (setq len (strlen s))
  (while (and (> len 0) (= (substr s 1 1) " "))
    (setq s (substr s 2))
    (setq len (1- len))
  )
  (while (and (> len 0) (= (substr s len 1) " "))
    (setq s (substr s 1 (1- len)))
    (setq len (1- len))
  )
  s
)

(defun UWT:unwrap (s / r)
  (setq r (UWT:replacebreaks s))
  (list (UWT:trim (UWT:collapsespaces (nth 0 r))) (nth 1 r))
)

(defun UWT:chunks (s / len chunks pos piece)
  (setq len (strlen s))
  (if (<= len 250)
    (list (cons 1 s))
    (progn
      (setq chunks nil pos 1)
      (while (> (- (1+ len) pos) 250)
        (setq piece (substr s pos 250))
        (setq chunks (cons (cons 3 piece) chunks))
        (setq pos (+ pos 250))
      )
      (setq piece (substr s pos))
      (setq chunks (cons (cons 1 piece) chunks))
      (reverse chunks)
    )
  )
)

(defun UWT:process (ent / edata raw ur newtext brk parts newdata pair target widthfailed modresult)
  (setq edata (entget ent))
  (setq raw (UWT:rawtext edata))
  (setq ur (UWT:unwrap raw))
  (setq newtext (nth 0 ur))
  (setq brk (nth 1 ur))
  (setq parts (UWT:chunks newtext))
  (setq newdata nil)
  (foreach pair edata
    (if (not (member (car pair) '(1 3)))
      (setq newdata (cons pair newdata))
    )
  )
  (setq newdata (reverse newdata))
  (setq newdata (append newdata parts))

  (setq target (MTF:targetwidth newdata T))
  (setq widthfailed (not target))
  (if target
    (setq newdata (subst (cons 41 target) (assoc 41 newdata) newdata))
  )

  (setq newdata (MTF:fixmaskoffset newdata))
  (setq modresult (vl-catch-all-apply 'entmod (list newdata)))
  (if (vl-catch-all-error-p modresult)
    (setq widthfailed T)
    (entupd ent)
  )
  (list brk widthfailed)
)

(defun c:UNWRAPTEXT ( / *error* ss ssf n i ent result totalbrk failcount
                          widthfailcount cmdecho skippedcount undo-open)
  (defun *error* (msg)
    (if undo-open
      (vl-catch-all-apply 'command-s (list "_.UNDO" "_End")))
    (if cmdecho (setvar "CMDECHO" cmdecho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nUNWRAPTEXT error: " msg)))
    (princ))
  (RC:defaults)
  (setq ss (ssget "_I"))
  (if ss
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect MTEXT to unwrap (window/crossing/fence): ")
      (setq ss (ssget '((0 . "MTEXT"))))
    )
  )
  (setq ssf (ssadd))
  (setq skippedcount 0)
  (if ss
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (if (= (cdr (assoc 0 (entget ent))) "MTEXT")
          (ssadd ent ssf)
          (setq skippedcount (1+ skippedcount))
        )
        (setq i (1+ i))
      )
    )
  )
  (if (= (sslength ssf) 0)
    (princ "\nUNWRAPTEXT: no MTEXT entities in selection.")
    (progn
      (setq cmdecho (getvar "CMDECHO"))
      (setvar "CMDECHO" 0)
      (command "_.UNDO" "_Begin")
      (setq undo-open T)
      (setq totalbrk 0 failcount 0 widthfailcount 0)
      (setq n (sslength ssf) i 0)
      (while (< i n)
        (setq ent (ssname ssf i))
        (setq result (vl-catch-all-apply 'UWT:process (list ent)))
        (if (vl-catch-all-error-p result)
          (progn
            (setq failcount (1+ failcount))
            (princ (strcat "\n  [skip] entity failed: " (vl-catch-all-error-message result)))
          )
          (progn
            (setq totalbrk (+ totalbrk (nth 0 result)))
            (if (nth 1 result) (setq widthfailcount (1+ widthfailcount)))
          )
        )
        (setq i (1+ i))
      )
      (command "_.UNDO" "_End")
      (setq undo-open nil)
      (setvar "CMDECHO" cmdecho)
      (command "_.REGEN")
      (princ (strcat "\nUNWRAPTEXT: " (itoa (sslength ssf)) " MTEXT unwrapped to single line.  "
                     (itoa totalbrk) " line break(s) replaced total."))
      (if (> skippedcount 0)
        (princ (strcat "\n  " (itoa skippedcount) " non-MTEXT entity(ies) in selection skipped."))
      )
      (if (> failcount 0)
        (princ (strcat "\n  " (itoa failcount) " entity(ies) failed and were left unchanged."))
      )
      (if (> widthfailcount 0)
        (princ (strcat "\n  " (itoa widthfailcount) " entity(ies): width measurement failed (style not in this drawing?) -- original width kept, text still unwrapped."))
      )
    )
  )
  (princ)
)

(defun MTF:targetwidth (edata forcesingle / raw stylename ht g42 widthresult
                             lines maxw w ln pair target stripped measured heuristic)
  (setq raw "")
  (foreach pair edata
    (if (member (car pair) '(1 3))
      (setq raw (strcat raw (cdr pair)))
    )
  )
  (setq ht (cdr (assoc 40 edata)))
  (if (not ht) (setq ht (getvar "TEXTSIZE")))
  (setq stylename (cdr (assoc 7 edata)))
  (if (or (not stylename) (not (tblsearch "STYLE" stylename)))
    (setq stylename (getvar "TEXTSTYLE"))
  )
  (setq target nil)
  (if forcesingle
    (progn
      (setq stripped (RC:stripcodes raw))
      (setq widthresult (vl-catch-all-apply 'RC:textwidth (list stripped ht stylename)))
      (setq measured
        (if (and (not (vl-catch-all-error-p widthresult)) (numberp widthresult))
          widthresult
          0.0
        )
      )
      (setq heuristic (* ht 0.85 (strlen stripped)))
      (setq target (+ (max measured heuristic) (* ht 0.3)))
    )
    (progn
      (setq g42 (cdr (assoc 42 edata)))
      (if (and g42 (numberp g42) (> g42 0.0))
        (setq target (+ g42 (* ht 0.05)))
        (progn
          (setq lines (RC:splitlines (RC:stripcodes raw)))
          (setq widthresult (vl-catch-all-apply 'RC:textwidth (list (car lines) ht stylename)))
          (if (and (not (vl-catch-all-error-p widthresult)) (numberp widthresult))
            (progn
              (setq maxw widthresult)
              (foreach ln (cdr lines)
                (setq w (vl-catch-all-apply 'RC:textwidth (list ln ht stylename)))
                (if (and (not (vl-catch-all-error-p w)) (numberp w) (> w maxw))
                  (setq maxw w)
                )
              )
              (setq target (+ maxw (* ht 0.05)))
            )
          )
        )
      )
    )
  )
  target
)

(defun c:UWTX () (c:UNWRAPTEXT))

(princ "\nUNWRAPTEXT loaded. Type UNWRAPTEXT to run it.")
(princ)
