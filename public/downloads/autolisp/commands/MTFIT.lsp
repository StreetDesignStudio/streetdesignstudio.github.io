;;; MTFIT.lsp
;;;
;;; Shrinks the MText box width to the text it holds, keeping the
;;; current line breaks. Only the box width changes.
;;;
;;; Use it: Remove the empty margin from MText boxes so masks and
;;; grips sit tight to the text.
;;;
;;; Command: MTFIT   Aliases: MTF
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

(defun MTF:process (ent forcesingle / edata target newdata modresult)
  (setq edata (entget ent))
  (setq target (MTF:targetwidth edata forcesingle))
  (if (not target)
    (list nil "width measurement failed (style not in this drawing, or no usable content)")
    (progn
      (setq newdata (subst (cons 41 target) (assoc 41 edata) edata))

      (setq newdata (MTF:fixmaskoffset newdata))
      (setq modresult (vl-catch-all-apply 'entmod (list newdata)))
      (if (vl-catch-all-error-p modresult)
        (list nil (strcat "entmod failed: " (vl-catch-all-error-message modresult)))
        (progn
          (entupd ent)
          (list T target)
        )
      )
    )
  )
)

(defun c:MTFIT ( / *error* ss ssf n i ent result total skipped failcount cmdecho undo-open)
  (defun *error* (msg)
    (if undo-open
      (vl-catch-all-apply 'command-s (list "_.UNDO" "_End")))
    (if cmdecho (setvar "CMDECHO" cmdecho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nMTFIT error: " msg)))
    (princ))
  (RC:defaults)
  (setq ss (ssget "_I" '((0 . "MTEXT"))))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect MTEXT to auto-fit width to contents (window/crossing/fence): ")
      (setq ss (ssget '((0 . "MTEXT"))))
    )
  )
  (setq ssf (ssadd))
  (setq skipped 0)
  (if ss
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (if (= (cdr (assoc 0 (entget ent))) "MTEXT")
          (ssadd ent ssf)
          (setq skipped (1+ skipped))
        )
        (setq i (1+ i))
      )
    )
  )
  (if (= (sslength ssf) 0)
    (princ "\nMTFIT: no MTEXT entities in selection.")
    (progn
      (setq cmdecho (getvar "CMDECHO"))
      (setvar "CMDECHO" 0)
      (command "_.UNDO" "_Begin")
      (setq undo-open T)
      (setq total 0 failcount 0)
      (setq n (sslength ssf) i 0)
      (while (< i n)
        (setq ent (ssname ssf i))

        (setq result (vl-catch-all-apply 'MTF:process (list ent nil)))
        (cond
          ((vl-catch-all-error-p result)
            (setq failcount (1+ failcount))
            (princ (strcat "\n  [skip] entity failed: " (vl-catch-all-error-message result)))
          )
          ((car result)
            (setq total (1+ total))
          )
          (T
            (setq failcount (1+ failcount))
            (princ (strcat "\n  [skip] entity: " (cadr result)))
          )
        )
        (setq i (1+ i))
      )
      (command "_.UNDO" "_End")
      (setq undo-open nil)
      (setvar "CMDECHO" cmdecho)
      (command "_.REGEN")
      (princ (strcat "\nMTFIT: " (itoa total) " MTEXT width-fit to contents."))
      (if (> skipped 0)
        (princ (strcat "\n  " (itoa skipped) " non-MTEXT entity(ies) in selection skipped."))
      )
      (if (> failcount 0)
        (princ (strcat "\n  " (itoa failcount) " entity(ies) failed width measurement -- left unchanged."))
      )
    )
  )
  (princ)
)

(defun c:MTF () (c:MTFIT))

(princ "\nMTFIT loaded. Type MTFIT to run it.")
(princ)
