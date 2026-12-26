;;; BQSEL.lsp
;;;
;;; Selects every instance of one or more block names. Pre-select an
;;; instance to select all of its name at once, or pick names from a
;;; numbered, frequency-sorted list.
;;;
;;; Use it: Change every copy of a symbol at once: select one, run
;;; BQSEL, then edit them all. Native SELECTSIMILAR also matches layer
;;; and other properties unless you change its settings; BQSEL matches
;;; the block name only.
;;;
;;; Command: BQSEL   Aliases: QSBLOCK, SELECTBYBLOCK
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun ES:layer-visible-p (lname / ltab lrec)

  (setq ltab (tblobjname "LAYER" lname))
  (if ltab
    (progn
      (setq lrec (entget ltab))
      (and
        (= (logand (cdr (assoc 70 lrec)) 1) 0)
        (>= (cdr (assoc 62 lrec)) 0)
      )
    )
    T
  )
)

(defun ES:blk-effname (ent / obj dynflag nm)
  (setq obj (vlax-ename->vla-object ent))
  (setq dynflag (= (vlax-get obj 'IsDynamicBlock) -1))
  (setq nm (if dynflag (vlax-get obj 'EffectiveName) (vla-get-Name obj)))
  (cons nm dynflag)
)

(defun ES:blk-visprop (obj / dynprops p visprop)
  (setq visprop nil)
  (if (= (vlax-get obj 'IsDynamicBlock) -1)
    (progn
      (setq dynprops (vlax-invoke obj 'GetDynamicBlockProperties))
      (foreach p dynprops
        (if (and (not visprop) (= (vla-get-PropertyName p) "Visibility1"))
          (setq visprop p)
        )
      )
      (if (not visprop)
        (foreach p dynprops
          (if (and (not visprop) (wcmatch (strcase (vla-get-PropertyName p)) "*VISIB*"))
            (setq visprop p)
          )
        )
      )
    )
  )
  visprop
)

(defun ES:blk-state (ent / obj visprop rawval)
  (setq obj (vlax-ename->vla-object ent))
  (setq visprop (ES:blk-visprop obj))
  (if visprop
    (progn
      (setq rawval (vl-catch-all-apply 'vlax-variant-value (list (vla-get-Value visprop))))
      (if (vl-catch-all-error-p rawval)
        (vl-princ-to-string (vla-get-Value visprop))
        (vl-princ-to-string rawval)
      )
    )
    "--"
  )
)

(defun ES:blk-scan (keyfn / ss i ent nm tbl entry key)
  (setq tbl nil)
  (setq ss (ssget "_X" '((0 . "INSERT"))))
  (if ss
    (progn
      (setq i 0)
      (while (< i (sslength ss))
        (setq ent (ssname ss i))
        (if (and (ES:layer-visible-p (cdr (assoc 8 (entget ent))))
                 (not (ES:is-xref-p ent)))
          (progn
            (setq nm (car (ES:blk-effname ent)))
            (if (/= (substr nm 1 1) "*")
              (progn
                (setq key (apply keyfn (list ent)))
                (setq entry (ES:assoc-equal key tbl))
                (if entry
                  (setq tbl (subst (cons key (1+ (cdr entry))) entry tbl))
                  (setq tbl (cons (cons key 1) tbl))
                )
              )
            )
          )
        )
        (setq i (1+ i))
      )
    )
  )
  (mapcar '(lambda (k) (nth k tbl)) (vl-sort-i tbl '(lambda (a b) (> (cdr a) (cdr b)))))
)

(defun ES:assoc-equal (key tbl / found item)
  (setq found nil)
  (foreach item tbl
    (if (and (not found) (ES:key-equal (car item) key))
      (setq found item)
    )
  )
  found
)

(defun ES:key-equal (a b)
  (cond
    ((and (= (type a) 'STR) (= (type b) 'STR)) (= a b))
    ((and (listp a) (listp b)) (and (= (car a) (car b)) (= (cdr a) (cdr b))))
    (T nil)
  )
)

(defun ES:blk-sweep-select (namelist statefilter / ss i ent nm result)
  (setq result (ssadd))
  (setq ss (ssget "_X" '((0 . "INSERT"))))
  (if ss
    (progn
      (setq i 0)
      (while (< i (sslength ss))
        (setq ent (ssname ss i))
        (if (and (ES:layer-visible-p (cdr (assoc 8 (entget ent))))
                 (not (ES:is-xref-p ent)))
          (progn
            (setq nm (car (ES:blk-effname ent)))
            (if (member nm namelist)
              (if (or (not statefilter) (= (ES:blk-state ent) statefilter))
                (ssadd ent result)
              )
            )
          )
        )
        (setq i (1+ i))
      )
    )
  )
  result
)

(defun ES:blk-names-from-selection (ss / n i ent nm names)
  (setq names nil)
  (setq n (sslength ss) i 0)
  (while (< i n)
    (setq ent (ssname ss i))
    (if (= (cdr (assoc 0 (entget ent))) "INSERT")
      (progn
        (setq nm (car (ES:blk-effname ent)))
        (if (and (/= (substr nm 1 1) "*") (not (member nm names)))
          (setq names (cons nm names))
        )
      )
    )
    (setq i (1+ i))
  )
  names
)

(defun ES:split-comma (s / result pos)
  (setq result nil)
  (while (setq pos (vl-string-search "," s))
    (setq result (append result (list (substr s 1 pos))))
    (setq s (substr s (+ pos 2)))
  )
  (append result (list s))
)

(defun ES:trim (s / i j)
  (setq i 1)
  (while (and (<= i (strlen s)) (= (substr s i 1) " ")) (setq i (1+ i)))
  (setq j (strlen s))
  (while (and (>= j i) (= (substr s j 1) " ")) (setq j (1- j)))
  (if (> i j) "" (substr s i (1+ (- j i))))
)

(defun ES:safe-atoi (s / n)
  (setq n (atoi s))
  (if (and (= n 0) (/= s "0")) nil n)
)

(defun ES:parse-numlist (s maxval / parts tok result n ok)
  (setq parts (ES:split-comma s))
  (setq result nil ok T)
  (foreach tok parts
    (setq tok (ES:trim tok))
    (setq n (if (> (strlen tok) 0) (ES:safe-atoi tok) nil))
    (if (and n (> n 0) (<= n maxval))
      (setq result (append result (list n)))
      (setq ok nil)
    )
  )
  (if ok result nil)
)

(defun c:BQSEL ( / ss names tbl i entry nm total nums allnames)
  (setq ss (ssget "_I"))
  (if (and ss (> (sslength ss) 0))
    (progn
      (sssetfirst nil nil)
      (setq names (ES:blk-names-from-selection ss))
      (if (not names)
        (princ "\nNo named (non-anonymous) block instances in the selection.")
        (progn
          (setq ss (ES:blk-sweep-select names nil))
          (setq total (sslength ss))
          (if (> total 0)
            (progn
              (sssetfirst nil ss)
              (princ (strcat "\n" (itoa total) " instance(s) across " (itoa (length names))
                             " block name(s) selected."))
            )
            (princ "\nNo matching instances found.")
          )
        )
      )
    )
    (progn
      (setq tbl (ES:blk-scan '(lambda (ent) (car (ES:blk-effname ent)))))
      (if (not tbl)
        (princ "\nNo named block instances found in this drawing.")
        (progn
          (princ "\n---------------------------------------------------------")
          (princ "\n BQSEL - Block Names in Drawing (by frequency)")
          (princ "\n---------------------------------------------------------")
          (princ "\n  #   COUNT  BLOCK NAME")
          (setq i 1)
          (foreach entry tbl
            (princ (strcat "\n  " (itoa i) "   " (itoa (cdr entry)) "     " (car entry)))
            (setq i (1+ i))
          )
          (princ "\n---------------------------------------------------------")
          (initget 0)
          (setq nums (ES:parse-numlist (getstring T "\nBlock number(s), comma-separated: ") (length tbl)))
          (if nums
            (progn
              (setq allnames nil)
              (foreach i nums
                (setq nm (car (nth (1- i) tbl)))
                (if (not (member nm allnames)) (setq allnames (cons nm allnames)))
              )
              (setq ss (ES:blk-sweep-select allnames nil))
              (setq total (sslength ss))
              (if (> total 0)
                (progn
                  (sssetfirst nil ss)
                  (princ (strcat "\n" (itoa total) " instance(s) across " (itoa (length allnames))
                                 " block name(s) selected."))
                )
                (princ "\nNo matching instances found.")
              )
            )
            (princ "\nInvalid entry.")
          )
        )
      )
    )
  )
  (princ)
)

(defun ES:is-xref-p (ename / blkname blkrec blkflags)
  (setq blkname (cdr (assoc 2 (entget ename))))
  (setq blkrec (if blkname (tblsearch "BLOCK" blkname)))
  (if blkrec
    (progn
      (setq blkflags (cdr (assoc 70 blkrec)))
      (or (= (logand blkflags 4) 4) (= (logand blkflags 8) 8))
    )
    nil
  )
)

(defun c:QSBLOCK () (c:BQSEL))

(defun c:SELECTBYBLOCK () (c:BQSEL))

(princ "\nBQSEL loaded. Type BQSEL to run it.")
(princ)
