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

;; The painted width of a polyline, 0.0 for a line that has none.
(defun sds:strpq-width (ed / w)
  (setq w (cdr (assoc 43 ed)))
  (if (null w) (setq w (cdr (assoc 40 ed))))
  (if (and (= (cdr (assoc 0 ed)) "LWPOLYLINE") (numberp w)) (float w) 0.0)
)

;; One record for each object: (key layer width linetype solid gross-skip paint position)
(defun sds:strpq-collect (ss ratio / total pos ename ed layName effLt grossLen share wid items)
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
          wid (sds:strpq-width ed)
          share (sds:strpq-paint-share effLt))
    (cond
      ((and share (>= share 0.9999)) (setq share 1.0))
      (ratio (setq share ratio))
      ((null share) (setq share 0.25))
    )
    (setq items (cons (list (strcat (strcase layName) "|" (rtos wid 2 4) "|" effLt)
                            layName wid effLt
                            (if (= share 1.0) grossLen 0.0)
                            (if (= share 1.0) 0.0 grossLen)
                            (* grossLen share)
                            pos)
                      items)
          pos (1+ pos))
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
            (sds:strpq-lpad wid 7)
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
                   (if (> (cadr row) 0.0) (rtos (cadr row) 2 3) "-")
                   (caddr row)
                   (itoa (nth 3 row))
                   (rtos (nth 4 row) 2 1)
                   (rtos (nth 5 row) 2 1)
                   (rtos (nth 6 row) 2 1))
  )
  (sds:strpq-row title "" "" (itoa cnt) (rtos solid 2 1) (rtos skip 2 1) (rtos paint 2 1))
  (list solid skip paint)
)

(defun sds:strpq-render-report (rows ratio / in out sum row)
  (foreach row rows
    (if (sds:strpq-striping-layer-p (car row))
      (setq in (cons row in))
      (setq out (cons row out))
    )
  )
  (if (null in)
    (progn
      (princ "\nSDSSTRPQTY: no layer here is named as striping, so every selected line is counted.")
      (setq in out
            out nil)
    )
  )
  (setq in (reverse in)
        out (reverse out))
  (princ (strcat "\nSDSSTRPQTY: lengths in drawing units. Paint in a skip line: "
                 (if ratio (strcat "the ratio given, " (rtos ratio 2 2)) "the dashes of its linetype, 0.25 where it has only dots")
                 "."))
  (sds:strpq-row "Layer" "Width" "Linetype" "Qty" "Solid" "Skip, gross" "Paint")
  (setq sum (sds:strpq-render-rows in "STRIPING"))
  (princ (strcat "\nSolid " (rtos (car sum) 2 1) ", skip " (rtos (cadr sum) 2 1) " gross, painted " (rtos (caddr sum) 2 1) "."))
  (if out
    (progn
      (princ "\nNot counted, the layer is not striping:")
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
  (princ "\nSelect striping curves (LINE, ARC, LWPOLYLINE): ")
  (setq ss (ssget '((0 . "LINE,ARC,LWPOLYLINE"))))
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
