;;; SELECTBYLINETYPE.lsp
;;;
;;; Lists the linetypes in use, resolving ByLayer and ByBlock to the
;;; real linetype, and selects the ones you choose. Start the entry
;;; with X (for example X1,3) to select everything except those.
;;;
;;; Use it: Find objects using a linetype you want to replace or
;;; purge.
;;;
;;; Command: SELECTBYLINETYPE   Aliases: LTQS
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *lt:laycache* nil)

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

(defun ES:filter-by-types (ss typelist / ssout n i ent)
  (setq ssout (ssadd))
  (if ss
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (if (member (cdr (assoc 0 (entget ent))) typelist)
          (ssadd ent ssout)
        )
        (setq i (1+ i))
      )
    )
  )
  ssout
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

(defun ES:lqsel-joincsv (lst / s first x)
  (setq s "" first T)
  (foreach x lst
    (setq s (strcat s (if first "" ", ") x))
    (setq first nil)
  )
  s
)

(defun LT:layer-lt (lname / hit lrec nm)
  (setq hit (assoc lname *lt:laycache*))
  (if hit
    (cdr hit)
    (progn
      (setq lrec (tblsearch "LAYER" lname))
      (setq nm (if lrec (cdr (assoc 6 lrec)) nil))
      (if (not nm) (setq nm "CONTINUOUS"))
      (setq nm (strcase nm))
      (setq *lt:laycache* (cons (cons lname nm) *lt:laycache*))
      nm
    )
  )
)

(defun LT:resolve (edata / lt)
  (setq lt (cdr (assoc 6 edata)))
  (cond
    ((or (not lt) (= (strcase lt) "BYLAYER"))
      (LT:layer-lt (cdr (assoc 8 edata)))
    )
    ((= (strcase lt) "BYBLOCK") "CONTINUOUS")
    (T (strcase lt))
  )
)

(defun LT:visible-ent-p (edata)
  (and (/= (cdr (assoc 60 edata)) 1)
       (ES:layer-visible-p (cdr (assoc 8 edata)))
  )
)

(defun LT:collect (ss visonly / n i ent ed lst)
  (setq lst nil n (sslength ss) i 0)
  (while (< i n)
    (setq ent (ssname ss i))
    (setq ed (entget ent))
    (if (or (not visonly) (LT:visible-ent-p ed))
      (setq lst (cons (cons ent (LT:resolve ed)) lst))
    )
    (setq i (1+ i))
  )
  (reverse lst)
)

(defun LT:tally (lst / tbl pair entry)
  (setq tbl nil)
  (foreach pair lst
    (setq entry (assoc (cdr pair) tbl))
    (if entry
      (setq tbl (subst (cons (car entry) (1+ (cdr entry))) entry tbl))
      (setq tbl (cons (cons (cdr pair) 1) tbl))
    )
  )
  (vl-sort tbl
    '(lambda (a b)
       (if (= (cdr a) (cdr b))
         (< (car a) (car b))
         (> (cdr a) (cdr b))
       )
     )
  )
)

(defun LT:parse-entry (s maxval / u excl nums)
  (setq u (ES:trim s))
  (setq excl nil)
  (if (and (> (strlen u) 0) (= (strcase (substr u 1 1)) "X"))
    (progn
      (setq excl T)
      (setq u (ES:trim (substr u 2)))
    )
  )
  (setq nums (if (> (strlen u) 0) (ES:parse-numlist u maxval) nil))
  (if nums (cons excl nums) nil)
)

(defun c:SELECTBYLINETYPE ( / typelist ss pre lst tbl i entry resp parsed excl nums chosen ssout pair total)
  (setq *lt:laycache* nil)
  (setq typelist '("LINE" "LWPOLYLINE" "POLYLINE" "ARC" "CIRCLE" "ELLIPSE" "SPLINE" "XLINE" "RAY"))
  (setq ss (ssget "_I"))
  (if (and ss (> (sslength ss) 0))
    (progn
      (sssetfirst nil nil)
      (setq pre T)
      (setq ss (ES:filter-by-types ss typelist))
    )
    (progn
      (setq pre nil)
      (setq ss (ssget "_X" '((-4 . "<OR") (0 . "LINE") (0 . "LWPOLYLINE") (0 . "POLYLINE")
                           (0 . "ARC") (0 . "CIRCLE") (0 . "ELLIPSE") (0 . "SPLINE")
                           (0 . "XLINE") (0 . "RAY") (-4 . "OR>"))))
    )
  )
  (setq lst (if (and ss (> (sslength ss) 0)) (LT:collect ss (not pre)) nil))
  (setq tbl (LT:tally lst))
  (cond
    ((not tbl)
      (princ (if pre
               "\nSELECTBYLINETYPE: No linetype-bearing entities in pre-selection."
               "\nSELECTBYLINETYPE: No visible linetype-bearing entities found in drawing."))
    )
    (T
      (princ "\n---------------------------------------------------------")
      (princ (strcat "\n SELECTBYLINETYPE - Linetypes " (if pre "in Pre-selection" "in Drawing (visible)") " (by frequency)"))
      (princ "\n---------------------------------------------------------")
      (princ "\n  #   COUNT  LINETYPE")
      (setq i 1)
      (foreach entry tbl
        (princ (strcat "\n  " (itoa i) "   " (itoa (cdr entry)) "     " (car entry)))
        (setq i (1+ i))
      )
      (princ "\n---------------------------------------------------------")
      (initget 0)
      (setq resp (getstring T "\nLinetype number(s), comma-separated (prefix X to exclude, e.g. X1,3): "))
      (setq parsed (LT:parse-entry resp (length tbl)))
      (if (not parsed)
        (princ "\nInvalid entry.")
        (progn
          (setq excl (car parsed) nums (cdr parsed) chosen nil)
          (foreach i nums
            (setq chosen (cons (car (nth (1- i) tbl)) chosen))
          )
          (setq ssout (ssadd))
          (foreach pair lst
            (if (if excl
                  (not (member (cdr pair) chosen))
                  (member (cdr pair) chosen)
                )
              (ssadd (car pair) ssout)
            )
          )
          (setq total (sslength ssout))
          (if (> total 0)
            (progn
              (sssetfirst nil ssout)
              (princ (strcat "\nSELECTBYLINETYPE: " (itoa total) " entity(ies) selected ("
                             (if excl "excluding " "")
                             (ES:lqsel-joincsv chosen)
                             (if pre ", from pre-selection" "") ")."))
            )
            (princ "\nSELECTBYLINETYPE: No entities matched.")
          )
        )
      )
    )
  )
  (princ)
)

(defun c:LTQS () (c:SELECTBYLINETYPE))

(princ "\nSELECTBYLINETYPE loaded. Type SELECTBYLINETYPE to run it.")
(princ)
