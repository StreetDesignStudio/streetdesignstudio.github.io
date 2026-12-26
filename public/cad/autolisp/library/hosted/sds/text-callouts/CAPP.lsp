;;; CAPP.lsp
;;;
;;; Appends the text of one object onto another, then deletes the
;;; source.
;;;
;;; Use it: Combine two labels into one and remove the leftover.
;;;
;;; Command: CAPP
;;; From the EASYTEXT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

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

(defun RC:readtext (ename / ed etype raw lines)
  (setq ed (entget ename))
  (setq etype (cdr (assoc 0 ed)))
  (setq lines
    (cond
      ((= etype "MTEXT")
        (setq raw (cdr (assoc 1 ed)))
        (RC:splitlines (RC:stripcodes raw))
      )
      ((= etype "TEXT")
        (setq raw (cdr (assoc 1 ed)))
        (list raw)
      )
      ((= etype "MULTILEADER")
        (setq raw (cdr (assoc 304 ed)))
        (if raw
          (RC:splitlines (RC:stripcodes raw))
          nil
        )
      )
      ((= etype "DIMENSION")
        (setq raw (cdr (assoc 1 ed)))
        (if (and raw (/= raw "") (/= raw " "))
          (RC:splitlines (RC:stripcodes raw))
          nil
        )
      )
      (T nil)
    )
  )
  (list etype lines)
)

(defun RC:writetext (ename etype lines / ed content result ln)
  (setq ed (entget ename))
  (if (or (not ed) (not lines))
    nil
    (cond
      ((= etype "MTEXT")
        (setq content (car lines))
        (foreach ln (cdr lines) (setq content (strcat content "\\P" ln)))
        (setq result
          (vl-catch-all-apply 'entmod
            (list
              (if (assoc 1 ed)
                (subst (cons 1 content) (assoc 1 ed) ed)
                (append ed (list (cons 1 content)))
              )
            )
          )
        )
        (and result (not (vl-catch-all-error-p result)))
      )
      ((= etype "TEXT")
        (setq content "")
        (foreach ln lines
          (if (and ln (/= ln ""))
            (setq content (if (= content "") ln (strcat content " " ln)))
          )
        )
        (setq result
          (vl-catch-all-apply 'entmod
            (list
              (if (assoc 1 ed)
                (subst (cons 1 content) (assoc 1 ed) ed)
                (append ed (list (cons 1 content)))
              )
            )
          )
        )
        (and result (not (vl-catch-all-error-p result)))
      )
      ((= etype "MULTILEADER")
        (setq content (car lines))
        (foreach ln (cdr lines) (setq content (strcat content "\\P" ln)))
        (setq result
          (vl-catch-all-apply 'entmod
            (list
              (if (assoc 304 ed)
                (subst (cons 304 content) (assoc 304 ed) ed)
                (append ed (list (cons 304 content)))
              )
            )
          )
        )
        (and result (not (vl-catch-all-error-p result)))
      )
      ((= etype "DIMENSION")
        (setq content (car lines))
        (foreach ln (cdr lines) (setq content (strcat content "\n" ln)))
        (setq result
          (vl-catch-all-apply 'entmod
            (list
              (if (assoc 1 ed)
                (subst (cons 1 content) (assoc 1 ed) ed)
                (append ed (list (cons 1 content)))
              )
            )
          )
        )
        (and result (not (vl-catch-all-error-p result)))
      )
      (T nil)
    )
  )
)

(defun c:CAPP ( / ssA target sourceinfo etypeA etypeB linesB linesA combined es sourceename nested)
  (setq ssA (ssget "_I" '((0 . "TEXT,MTEXT,MULTILEADER,DIMENSION"))))
  (if (or (not ssA) (= (sslength ssA) 0))
    (progn
      (princ "\nSelect the TARGET entity (source text will be appended onto this), then Enter: ")
      (setq ssA (ssget '((0 . "TEXT,MTEXT,MULTILEADER,DIMENSION"))))
    )
    (sssetfirst nil nil)
  )
  (if (or (not ssA) (= (sslength ssA) 0))
    (princ "\nNo target selected. Aborted.")
    (progn
      (setq target (ssname ssA 0))
      (setq etypeA (cdr (assoc 0 (entget target))))
      (princ (strcat "\n  Target: " etypeA "."))
      (princ "\nSelect the SOURCE entity (text will be appended to target, then this entity is DELETED): ")
      (setq es (nentsel))
      (if (not es)
        (princ "\nNo source selected. Aborted -- target unchanged.")
        (progn
          (setq sourceename (car es))
          (setq nested (> (length es) 2))
          (setq sourceinfo (RC:readtext sourceename))
          (setq etypeB (nth 0 sourceinfo))
          (setq linesB (nth 1 sourceinfo))
          (cond
            ((eq sourceename target)
              (princ "\nSource and target are the same entity. Aborted -- target unchanged.")
            )
            ((not (member etypeB '("TEXT" "MTEXT" "MULTILEADER" "DIMENSION")))
              (princ (strcat "\nSource entity type (" etypeB ") is not supported. Use TEXT, MTEXT, MULTILEADER, or DIMENSION. Target unchanged."))
            )
            ((not linesB)
              (princ (strcat "\nSource " etypeB " has no usable text (empty, or a DIMENSION showing its measured value with no override). Target unchanged."))
            )
            (T
              (setq sourceinfo (RC:readtext target))
              (setq linesA (nth 1 sourceinfo))
              (setq combined (if linesA (append linesA linesB) linesB))
              (if (RC:writetext target etypeA combined)
                (progn
                  (princ (strcat "\n>> TEXT APPENDED: " etypeB " -> " etypeA " <<"))
                  (if nested
                    (princ "\n  Source is nested (inside an xref/block) -- NOT deleted. Delete it manually if it's an independent copy.")
                    (progn
                      (entdel sourceename)
                      (princ "\n  Source entity deleted.")
                    )
                  )
                )
                (princ (strcat "\nCould not write appended text into the " etypeA " target -- entmod failed. Target unchanged, source NOT deleted."))
              )
            )
          )
        )
      )
    )
  )
  (princ)
)

(princ "\nCAPP loaded. Type CAPP to run it.")
(princ)
