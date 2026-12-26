;;; BDQSEL.lsp
;;;
;;; Selects block instances by name and dynamic visibility state.
;;; Static blocks appear with the state "--". Pre-select instances to
;;; match their name and state, or choose from a two-column list.
;;;
;;; Use it: Count or edit only the instances of a dynamic block set to
;;; one visibility state, which Quick Select cannot filter.
;;;
;;; Command: BDQSEL   Aliases: SELECTBYBLOCKSTATE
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

(defun ES:blk-namestates-from-selection (ss / n i ent nm st pair pairs)
  (setq pairs nil)
  (setq n (sslength ss) i 0)
  (while (< i n)
    (setq ent (ssname ss i))
    (if (= (cdr (assoc 0 (entget ent))) "INSERT")
      (progn
        (setq nm (car (ES:blk-effname ent)))
        (setq st (ES:blk-state ent))
        (if (/= (substr nm 1 1) "*")
          (progn
            (setq pair (cons nm st))
            (if (not (ES:key-equal-in-list pair pairs))
              (setq pairs (cons pair pairs))
            )
          )
        )
      )
    )
    (setq i (1+ i))
  )
  pairs
)

(defun ES:key-equal-in-list (key lst / found item)
  (setq found nil)
  (foreach item lst
    (if (and (not found) (ES:key-equal item key)) (setq found T))
  )
  found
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

(defun c:BDQSEL ( / ss pairs tbl i entry nm st total nums row)
  (setq ss (ssget "_I"))
  (if (and ss (> (sslength ss) 0))
    (progn
      (sssetfirst nil nil)
      (setq pairs (ES:blk-namestates-from-selection ss))
      (if (not pairs)
        (princ "\nNo named (non-anonymous) block instances in the selection.")
        (progn
          (setq ss (ssadd))
          (foreach entry pairs
            (setq nm (ES:blk-sweep-select (list (car entry)) (cdr entry)))
            (setq i 0)
            (while (< i (sslength nm))
              (ssadd (ssname nm i) ss)
              (setq i (1+ i))
            )
          )
          (setq total (sslength ss))
          (if (> total 0)
            (progn
              (sssetfirst nil ss)
              (princ (strcat "\n" (itoa total) " instance(s) across " (itoa (length pairs))
                             " name+state combination(s) selected."))
            )
            (princ "\nNo matching instances found.")
          )
        )
      )
    )
    (progn
      (setq tbl (ES:blk-scan '(lambda (ent) (cons (car (ES:blk-effname ent)) (ES:blk-state ent)))))
      (if (not tbl)
        (princ "\nNo named block instances found in this drawing.")
        (progn
          (princ "\n---------------------------------------------------------")
          (princ "\n BDQSEL - Blocks by Name + Visibility State (by frequency)")
          (princ "\n---------------------------------------------------------")
          (princ "\n  #   COUNT  BLOCK NAME               VISIBILITY STATE")
          (setq i 1)
          (foreach entry tbl
            (princ (strcat "\n  " (itoa i) "   " (itoa (cdr entry)) "     "
                           (car (car entry)) "   |  " (cdr (car entry))))
            (setq i (1+ i))
          )
          (princ "\n---------------------------------------------------------")
          (initget 0)
          (setq nums (ES:parse-numlist (getstring T "\nRow number(s), comma-separated: ") (length tbl)))
          (if nums
            (progn
              (setq ss (ssadd))
              (foreach i nums
                (setq row (nth (1- i) tbl))
                (setq nm (car (car row)))
                (setq st (cdr (car row)))
                (setq entry (ES:blk-sweep-select (list nm) st))
                (setq total 0)
                (while (< total (sslength entry))
                  (ssadd (ssname entry total) ss)
                  (setq total (1+ total))
                )
              )
              (setq total (sslength ss))
              (if (> total 0)
                (progn
                  (sssetfirst nil ss)
                  (princ (strcat "\n" (itoa total) " instance(s) across " (itoa (length nums))
                                 " row(s) selected."))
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

(defun c:SELECTBYBLOCKSTATE () (c:BDQSEL))

(princ "\nBDQSEL loaded. Type BDQSEL to run it.")
(princ)
