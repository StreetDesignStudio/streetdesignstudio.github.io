;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSSTRPQTY — Striping linear-feet takeoff by layer, width and linetype, solid and skip apart
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:strpq-measure-len (ename / ep d)
  (setq ep (vl-catch-all-apply 'vlax-curve-getEndParam (list ename)))
  (if (and (not (vl-catch-all-error-p ep)) (numberp ep))
    (progn
      (setq d (vl-catch-all-apply 'vlax-curve-getDistAtParam (list ename ep)))
      (if (and (not (vl-catch-all-error-p d)) (numberp d))
        (abs (float d))
        0.0
      )
    )
    0.0
  )
)

(defun sds:strpq-resolve-lt (ed layName / rawLt ltUp layDef layLt)
  (setq rawLt (cdr (assoc 6 ed)))
  (if (= (type rawLt) 'STR)
    (setq ltUp (strcase rawLt))
    (setq ltUp "")
  )
  (if (or (= ltUp "") (= ltUp "BYLAYER"))
    (progn
      (setq layDef (tblsearch "LAYER" layName))
      (if layDef
        (setq layLt (cdr (assoc 6 layDef)))
        (setq layLt nil)
      )
      (if (and (= (type layLt) 'STR) (> (strlen layLt) 0))
        (setq ltUp (strcase layLt))
        (setq ltUp "CONTINUOUS")
      )
    )
  )
  ltUp
)

;; How much of a linetype is paint, 0.0 to 1.0: its dashes over its whole pattern, read from the drawing.
;; nil when the drawing cannot say: a pattern of dots alone, or one that is not loaded.
(defun sds:strpq-paint-share (ltUp / def pair on all)
  (cond
    ((wcmatch ltUp "CONTINUOUS") 1.0)
    ((null (setq def (tblsearch "LTYPE" ltUp))) nil)
    (T
     (setq on 0.0
           all 0.0)
     (foreach pair def
       (if (= (car pair) 49)
         (setq all (+ all (abs (cdr pair)))
               on (+ on (max 0.0 (cdr pair))))
       )
     )
     (cond
       ((= all 0.0) (if (sds:strpq-skip-name-p ltUp) nil 1.0))
       ((= on 0.0) nil)
       (T (/ on all))
     )
    )
  )
)

;; A pattern that is only shapes or dots has to be told by its name.
(defun sds:strpq-skip-name-p (ltUp)
  (if (wcmatch ltUp "*DASH*,*SKIP*,*HIDDEN*,*CENTER*,*DOT*,*BROKEN*") T nil)
)

;; Layers that carry pavement marking lines. Alignments, curbs, limits and construction lines are listed apart and are not counted.
(defun sds:strpq-striping-layer-p (layName / up)
  (setq up (strcase layName))
  (and (wcmatch up "*STRP*,*STRIP*,*PVMK*,*PVMT*M*K*,*PMARK*,*PAV*MARK*,*MARKING*,*LANE*LINE*,*LANELINE*")
       (not (wcmatch up "*TEXT*,*ANNO*,*DIM*,*NOTE*,*ALIGN*,*NPLT*,*NOPLOT*,*CONSTR*")))
)

;; Curb paint, red or another color: counted, on a total of its own.
(defun sds:strpq-curb-paint-p (layName / up)
  (setq up (strcase layName))
  (and (wcmatch up "*CURB*")
       (wcmatch up "*RED*,*PAINT*,*PNT*,*YEL*,*GREEN*,*GRN*,*WHITE*,*WHT*,*BLUE*,*BLU*")
       (not (wcmatch up "*TEXT*,*ANNO*,*DIM*,*NOTE*,*NPLT*,*NOPLOT*")))
)

;; Inches in one drawing unit, nil in a metric drawing. A drawing that states no unit is read as feet.
(defun sds:strpq-inches (/ u)
  (setq u (getvar "INSUNITS"))
  (cond ((= u 1) 1.0) ((member u '(0 2 21)) 12.0) (T nil))
)

;; A width to the nearest 1/8 inch, so 0.6667 and 0.666666 are one width.
(defun sds:strpq-round (w / k)
  (setq k (sds:strpq-inches))
  (if k (/ (fix (+ (* w k 8.0) 0.5)) (* k 8.0)) w)
)

(defun sds:strpq-width-text (w / k)
  (setq k (sds:strpq-inches))
  (cond
    ((<= w 0.0) "-")
    ((null k) (rtos w 2 3))
    (T (strcat (sds:strpq-short (rtos (* w k) 2 3)) " in"))
  )
)

;; "8.000" and "4.500" without the zeros at the end
(defun sds:strpq-short (txt)
  (if (wcmatch txt "*`.*")
    (progn
      (while (= (substr txt (strlen txt)) "0") (setq txt (substr txt 1 (1- (strlen txt)))))
      (if (= (substr txt (strlen txt)) ".") (setq txt (substr txt 1 (1- (strlen txt)))))
    )
  )
  txt
)

;; The width of each segment of a polyline, start and end averaged, read from its vertices.
(defun sds:strpq-vertex-widths (ename ed / out pair w0 w1 on nxt d0 d1)
  (if (= (cdr (assoc 0 ed)) "LWPOLYLINE")
    (foreach pair ed
      (cond
        ((= (car pair) 10)
         (if on (setq out (cons (/ (+ w0 w1) 2.0) out)))
         (setq on T w0 0.0 w1 0.0))
        ((and on (= (car pair) 40)) (setq w0 (float (cdr pair)) w1 w0))
        ((and on (= (car pair) 41)) (setq w1 (float (cdr pair))))
      )
    )
    (progn
      (setq d0 (cdr (assoc 40 ed)) d1 (cdr (assoc 41 ed)) nxt (entnext ename))
      (while (and nxt (setq ed (entget nxt)) (= (cdr (assoc 0 ed)) "VERTEX"))
        (setq w0 (cond ((cdr (assoc 40 ed))) (d0) (T 0.0))
              w1 (cond ((cdr (assoc 41 ed))) (d1) (T 0.0))
              out (cons (/ (+ w0 w1) 2.0) out)
              nxt (entnext nxt))
      )
    )
  )
  (if (and on (= (cdr (assoc 0 ed)) "LWPOLYLINE")) (setq out (cons (/ (+ w0 w1) 2.0) out)))
  (reverse out)
)

;; An object as ((width . length) ...): one entry, or one for each width it changes to.
(defun sds:strpq-parts (ename ed len / typ whole all i a b w old out)
  (setq typ (cdr (assoc 0 ed))
        whole (cdr (assoc 43 ed)))
  (cond
    ((not (wcmatch typ "*POLYLINE")) (list (cons 0.0 len)))
    ((and (= typ "LWPOLYLINE") (numberp whole) (> whole 0.0)) (list (cons (sds:strpq-round (float whole)) len)))
    (T
     (setq all (sds:strpq-vertex-widths ename ed)
           i 0)
     (if (null (vl-remove-if '(lambda (q) (<= q 0.0)) all))
       (list (cons 0.0 len))
       (progn
         (foreach w all
           (setq a (vl-catch-all-apply 'vlax-curve-getDistAtParam (list ename i))
                 b (vl-catch-all-apply 'vlax-curve-getDistAtParam (list ename (1+ i)))
                 i (1+ i))
           (if (and (numberp a) (numberp b) (> b a))
             (progn
               (setq w (sds:strpq-round w)
                     old (vl-remove-if-not '(lambda (q) (equal (car q) w 1e-6)) out))
               (if old
                 (setq out (subst (cons w (+ (cdar old) (- b a))) (car old) out))
                 (setq out (cons (cons w (- b a)) out)))
             )
           )
         )
         (if out (reverse out) (list (cons (sds:strpq-round (car all)) len)))
       )
     )
    )
  )
)

;; One record for each object and width: (key layer width linetype solid gross-skip paint position)
(defun sds:strpq-collect (ss ratio / total pos ename ed layName effLt grossLen share part wid items)
  (setq total (sslength ss)
        pos 0
        items nil)
  (while (< pos total)
    (setq ename (ssname ss pos)
          ed (entget ename)
          layName (cdr (assoc 8 ed)))
    (if (not (= (type layName) 'STR))
      (setq layName "0")
    )
    (setq effLt (sds:strpq-resolve-lt ed layName)
          grossLen (sds:strpq-measure-len ename)
          share (sds:strpq-paint-share effLt))
    (cond
      ((and share (>= share 0.9999)) (setq share 1.0))
      (ratio (setq share ratio))
      ((null share) (setq share 0.25))
    )
    (foreach part (sds:strpq-parts ename ed grossLen)
      (setq wid (car part)
            grossLen (cdr part)
            items (cons (list (strcat (strcase layName) "|" (rtos wid 2 4) "|" effLt)
                              layName wid effLt
                              (if (= share 1.0) grossLen 0.0)
                              (if (= share 1.0) 0.0 grossLen)
                              (* grossLen share)
                              pos)
                        items))
    )
    (setq pos (1+ pos))
  )
  items
)

(defun sds:strpq-sort-items (items)
  (vl-sort items
    '(lambda (a b)
       (if (= (car a) (car b))
         (< (last a) (last b))
         (< (car a) (car b))
       )
     )
  )
)

;; Records of one layer, width and linetype become one row: (layer width linetype count solid gross-skip paint)
(defun sds:strpq-summarize (ordered / rec row out key)
  (foreach rec ordered
    (if (and key (= key (car rec)))
      (setq row (list (car row) (cadr row) (caddr row) (1+ (nth 3 row))
                      (+ (nth 4 row) (nth 4 rec))
                      (+ (nth 5 row) (nth 5 rec))
                      (+ (nth 6 row) (nth 6 rec))))
      (progn
        (if row (setq out (cons row out)))
        (setq key (car rec)
              row (list (cadr rec) (caddr rec) (nth 3 rec) 1 (nth 4 rec) (nth 5 rec) (nth 6 rec)))
      )
    )
  )
  (if row (setq out (cons row out)))
  (reverse out)
)

(defun sds:strpq-rpad (txt width / out)
  (setq out txt)
  (while (< (strlen out) width)
    (setq out (strcat out " "))
  )
  out
)

(defun sds:strpq-lpad (txt width / out)
  (setq out txt)
  (while (< (strlen out) width)
    (setq out (strcat " " out))
  )
  out
)

(defun sds:strpq-row (name wid lt cnt solid skip paint)
  (princ
    (strcat "\n "
            (sds:strpq-rpad name 26)
            (sds:strpq-lpad wid 9)
            "  "
            (sds:strpq-rpad lt 16)
            (sds:strpq-lpad cnt 5)
            (sds:strpq-lpad solid 12)
            (sds:strpq-lpad skip 12)
            (sds:strpq-lpad paint 12))
  )
)

(defun sds:strpq-render-rows (rows title / row cnt solid skip paint)
  (setq cnt 0
        solid 0.0
        skip 0.0
        paint 0.0)
  (foreach row rows
    (setq cnt (+ cnt (nth 3 row))
          solid (+ solid (nth 4 row))
          skip (+ skip (nth 5 row))
          paint (+ paint (nth 6 row)))
    (sds:strpq-row (car row)
                   (sds:strpq-width-text (cadr row))
                   (caddr row)
                   (itoa (nth 3 row))
                   (rtos (nth 4 row) 2 1)
                   (rtos (nth 5 row) 2 1)
                   (rtos (nth 6 row) 2 1))
  )
  (sds:strpq-row title "" "" (itoa cnt) (rtos solid 2 1) (rtos skip 2 1) (rtos paint 2 1))
  (list solid skip paint)
)

(defun sds:strpq-render-report (rows ratio / in curb out sum row)
  (foreach row rows
    (cond
      ((sds:strpq-curb-paint-p (car row)) (setq curb (cons row curb)))
      ((sds:strpq-striping-layer-p (car row)) (setq in (cons row in)))
      (T (setq out (cons row out)))
    )
  )
  (if (and (null in) (null curb))
    (progn
      (princ "\nSDSSTRPQTY: no layer here is named as striping, so every selected line is counted.")
      (setq in out
            out nil)
    )
  )
  (setq in (reverse in)
        curb (reverse curb)
        out (reverse out))
  (princ (strcat "\nSDSSTRPQTY: lengths in drawing units. Paint in a skip line: "
                 (if ratio (strcat "the ratio given, " (rtos ratio 2 2)) "the dashes of its linetype, 0.25 where it has only dots")
                 "."))
  (sds:strpq-row "Layer" "Width" "Linetype" "Qty" "Solid" "Skip, gross" "Paint")
  (if in
    (progn
      (setq sum (sds:strpq-render-rows in "STRIPING"))
      (princ (strcat "\nSolid " (rtos (car sum) 2 1) ", skip " (rtos (cadr sum) 2 1) " gross, painted " (rtos (caddr sum) 2 1) "."))
    )
  )
  (if curb
    (progn
      (princ "\nCurb paint, not in the striping total:")
      (sds:strpq-render-rows curb "CURB PAINT")
    )
  )
  (if out
    (progn
      (princ "\nNot counted, the layer is not striping or curb paint:")
      (sds:strpq-render-rows out "NOT COUNTED")
    )
  )
)

(defun C:SDSSTRPQTY (/ *error* old-ce ss rawRatio ratio records ordered summary)
  (setq old-ce (getvar "CMDECHO"))
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and msg
             (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSSTRPQTY error: " msg))
    )
    (princ)
  )
  (princ "\nSelect striping lines, arcs and polylines: ")
  (setq ss (ssget '((-4 . "<OR") (0 . "LINE,ARC,LWPOLYLINE") (-4 . "<AND") (0 . "POLYLINE") (-4 . "<NOT") (-4 . "&") (70 . 88) (-4 . "NOT>") (-4 . "AND>") (-4 . "OR>"))))
  (cond
    ((or (null ss) (= (sslength ss) 0))
     (princ "\nSDSSTRPQTY: No striping curve entities selected.")
    )
    (T
     (setq rawRatio (getreal "\nPaint ratio of skip lines in (0..1] <from each linetype>: ")
           ratio (if rawRatio (float rawRatio)))
     (if (and ratio (or (<= ratio 0.0) (> ratio 1.0)))
       (princ "\nSDSSTRPQTY: Paint ratio must be in (0..1].")
       (progn
         (setq records (sds:strpq-collect ss ratio)
               ordered (sds:strpq-sort-items records)
               summary (sds:strpq-summarize ordered))
         (sds:strpq-render-report summary ratio)
       )
     )
    )
  )
  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
