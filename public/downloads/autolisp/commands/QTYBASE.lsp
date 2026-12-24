;;; QTYBASE.lsp
;;;
;;; Writes an Excel workbook of raw totals by layer and object type:
;;; lengths, areas, block counts with attributes and dynamic states,
;;; text, multileaders, dimensions, and a content count across types.
;;;
;;; Use it: Start a quantity estimate with a workbook of every length,
;;; area, block and text string by layer, instead of measuring by
;;; hand. It gives raw totals; you still map them to bid items.
;;;
;;; Command: QTYBASE
;;; From the EASYWORKFLOW suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *QTB:SEP* (chr 1))

(defun QTB:IsNum (v)
  (if (member (type v) '(INT REAL)) T nil)
)

(defun QTB:Num (val dec / s)
  (setq s (rtos (float val) 2 dec))
  (if (and (vl-string-search "." s) (not (vl-string-search "E" (strcase s))))
    (progn
      (while (= (substr s (strlen s) 1) "0")
        (setq s (substr s 1 (1- (strlen s))))
      )
      (if (= (substr s (strlen s) 1) ".")
        (setq s (substr s 1 (1- (strlen s))))
      )
    )
  )
  (if (= (substr s 1 1) ".") (setq s (strcat "0" s)))
  (if (= (substr s 1 2) "-.") (setq s (strcat "-0" (substr s 2))))
  (if (or (= s "") (= s "-") (= s "-0")) (setq s "0"))
  s
)

(defun QTB:NZ (v)
  (if (and (QTB:IsNum v) (/= v 0)) v nil)
)

(defun QTB:Join (lst sep / s x n)
  (setq s "" n 0)
  (foreach x lst
    (setq s (if (= n 0) x (strcat s sep x)))
    (setq n (1+ n))
  )
  s
)

(defun QTB:Key (parts / s p)
  (setq s "")
  (foreach p parts
    (setq s (strcat s p *QTB:SEP*))
  )
  s
)

(defun QTB:Squeeze (s / out prev c)
  (setq out nil prev 32)
  (foreach c (vl-string->list s)
    (if (not (and (= c 32) (= prev 32)))
      (setq out (cons c out))
    )
    (setq prev c)
  )
  (if (and out (= (car out) 32)) (setq out (cdr out)))
  (vl-list->string (reverse out))
)

(defun QTB:Hex4 (lst / v i c d)
  (setq v 0 i 0)
  (while (and v (< i 4))
    (setq c (nth i lst))
    (setq d
      (cond
        ((null c) nil)
        ((and (>= c 48) (<= c 57)) (- c 48))
        ((and (>= c 65) (<= c 70)) (- c 55))
        ((and (>= c 97) (<= c 102)) (- c 87))
      )
    )
    (setq v (if d (+ (* v 16) d) nil) i (1+ i))
  )
  v
)

(defun QTB:SubAll (s old new / p)
  (setq p 0)
  (while (setq p (vl-string-search old s p))
    (setq s (strcat (substr s 1 p) new (substr s (+ p 1 (strlen old)))))
    (setq p (+ p (strlen new)))
  )
  s
)

(defun QTB:Specials (s / u)
  (if (vl-string-search "%%" s)
    (progn
      (setq s (QTB:SubAll s "%%%" (chr 1)))
      (foreach u (list (cons "%%d" (chr 176)) (cons "%%D" (chr 176))
                       (cons "%%p" (chr 177)) (cons "%%P" (chr 177))
                       (cons "%%c" (chr 216)) (cons "%%C" (chr 216))
                       (cons "%%u" "") (cons "%%U" "") (cons "%%o" "") (cons "%%O" ""))
        (setq s (QTB:SubAll s (car u) (cdr u)))
      )
      (setq s (QTB:SubAll s (chr 1) "%"))
    )
  )
  s
)

(defun QTB:Unformat (s / lst out c n)
  (setq lst (vl-string->list (QTB:Specials s)) out nil)
  (while lst
    (setq c (car lst) lst (cdr lst))
    (cond

      ((= c 92)
       (setq n (car lst))
       (cond
         ((null n))

         ((member n '(92 123 125))
          (setq out (cons n out) lst (cdr lst))
         )

         ((and (= n 85) (= (cadr lst) 43) (QTB:Hex4 (cddr lst)) (<= (QTB:Hex4 (cddr lst)) 255))
          (setq out (cons (QTB:Hex4 (cddr lst)) out) lst (cddr (cddddr lst)))
         )

         ((member n '(80 78 88 126))
          (setq out (cons 32 out) lst (cdr lst))
         )

         ((member n '(76 108 79 111 75 107))
          (setq lst (cdr lst))
         )

         ((= n 83)
          (setq lst (cdr lst))
          (while (and lst (/= (car lst) 59))
            (setq out (cons (if (member (car lst) '(94 35)) 47 (car lst)) out))
            (setq lst (cdr lst))
          )
          (setq lst (cdr lst))
         )

         ((member n '(65 67 99 70 102 72 112 81 84 87))
          (while (and lst (/= (car lst) 59))
            (setq lst (cdr lst))
          )
          (setq lst (cdr lst))
         )

         (T (setq out (cons 92 out)))
       )
      )

      ((or (= c 123) (= c 125)))

      ((and (= c 94) (member (car lst) '(73 74 77)))
       (setq out (cons 32 out) lst (cdr lst))
      )

      ((< c 32) (setq out (cons 32 out)))
      (T (setq out (cons c out)))
    )
  )
  (QTB:Squeeze (vl-list->string (reverse out)))
)

(defun QTB:Xml (s / lst out c acc k)
  (if (/= (type s) 'STR) (setq s (vl-princ-to-string s)))
  (if (> (strlen s) 32000) (setq s (substr s 1 32000)))
  (setq lst (vl-string->list s))
  (if (vl-every
        (function
          (lambda (c)
            (and (> c 31) (< c 127) (/= c 34) (/= c 38) (/= c 60) (/= c 62))
          )
        )
        lst
      )
    s
    (progn
      (setq out nil acc "" k 0)
      (foreach c lst
        (setq out
          (cons
            (cond
              ((= c 38) "&amp;")
              ((= c 60) "&lt;")
              ((= c 62) "&gt;")
              ((= c 34) "&quot;")
              ((< c 32) " ")
              ((< c 127) (chr c))
              ((and (>= c 55296) (<= c 57343)) "?")
              ((or (= c 65534) (= c 65535)) "?")
              (T (strcat "&#" (itoa c) ";"))
            )
            out
          )
        )
        (setq k (1+ k))

        (if (>= k 200)
          (progn
            (setq acc (strcat acc (apply 'strcat (reverse out))))
            (setq out nil k 0)
          )
        )
      )
      (strcat acc (apply 'strcat (reverse out)))
    )
  )
)

(defun QTB:Amp2 (s / out c)
  (setq out "")
  (foreach c (vl-string->list s)
    (setq out (strcat out (if (= c 38) "&&" (chr c))))
  )
  out
)

(defun QTB:Units ( / u names)
  (setq u (getvar "INSUNITS"))
  (setq names
    '((0 . "Unitless") (1 . "Inches") (2 . "Feet") (3 . "Miles")
      (4 . "Millimeters") (5 . "Centimeters") (6 . "Meters")
      (7 . "Kilometers") (10 . "Yards") (14 . "Decimeters")
      (21 . "US survey feet"))
  )
  (strcat (if (assoc u names) (cdr (assoc u names)) "Other")
          " (INSUNITS = " (itoa u) ")")
)

(defun QTB:Layers ( / rec nm ed fl col tc lw out)
  (setq out nil)
  (setq rec (tblnext "LAYER" T))
  (while rec
    (setq nm (cdr (assoc 2 rec)))
    (setq ed
      (vl-catch-all-apply
        (function (lambda () (entget (tblobjname "LAYER" nm)))) nil
      )
    )
    (if (or (vl-catch-all-error-p ed) (null ed)) (setq ed rec))
    (setq fl (cdr (assoc 70 ed)))
    (if (null fl) (setq fl 0))
    (setq col (cdr (assoc 62 ed)))
    (if (null col) (setq col 7))
    (setq tc (cdr (assoc 420 ed)))
    (setq lw (cdr (assoc 370 ed)))
    (setq out
      (cons
        (list
          (strcase nm)
          nm
          (if tc
            (strcat "RGB " (itoa (rem (/ tc 65536) 256)) ","
                    (itoa (rem (/ tc 256) 256)) "," (itoa (rem tc 256)))
            (abs col)
          )
          (strcase (if (cdr (assoc 6 ed)) (cdr (assoc 6 ed)) "CONTINUOUS"))
          (cond
            ((or (null lw) (= lw -3)) "Default")
            ((= lw -1) "ByLayer")
            ((= lw -2) "ByBlock")
            (T (strcat (QTB:Num (/ lw 100.0) 2) " mm"))
          )
          (if (< col 0) "No" "Yes")
          (if (= (logand fl 1) 1) "Yes" "No")
          (if (= (logand fl 4) 4) "Yes" "No")
          (if (and (assoc 290 ed) (= (cdr (assoc 290 ed)) 0)) "No" "Yes")
          (if (or (= (logand fl 16) 16) (vl-string-search "|" nm)) "Yes" "No")
        )
        out
      )
    )
    (setq rec (tblnext "LAYER"))
  )
  (reverse out)
)

(defun QTB:LayRec (lyr lays / r)
  (setq r (assoc (strcase lyr) lays))
  (if r
    r
    (list (strcase lyr) lyr 7 "CONTINUOUS" "Default" "Yes" "No" "No" "Yes" "No")
  )
)

(defun QTB:CurveLen (ent / r)
  (setq r
    (vl-catch-all-apply
      (function
        (lambda ()
          (vlax-curve-getDistAtParam ent (vlax-curve-getEndParam ent))
        )
      ) nil
    )
  )
  (if (or (vl-catch-all-error-p r) (not (QTB:IsNum r))) 0.0 r)
)

(defun QTB:CurveArea (ent / r)
  (setq r
    (vl-catch-all-apply (function (lambda () (vlax-curve-getArea ent))) nil)
  )
  (if (or (vl-catch-all-error-p r) (not (QTB:IsNum r))) 0.0 (abs r))
)

(defun QTB:RecCurve (ent edata etype lyr lay / lt fl w vw closed disp len ar)
  (setq lt (cdr (assoc 6 edata)))
  (setq lt (strcase (if (and lt (/= (strcase lt) "BYLAYER")) lt (nth 3 lay))))
  (setq fl (cdr (assoc 70 edata)))
  (if (null fl) (setq fl 0))
  (setq closed nil w nil disp etype)
  (cond
    ((= etype "LWPOLYLINE")
     (setq disp "POLYLINE")
     (setq closed (= (logand fl 1) 1))

     (setq w (cdr (assoc 43 edata)))
     (if (null w) (setq w 0.0))
     (setq vw
       (mapcar 'cdr
         (vl-remove-if-not
           (function (lambda (g) (member (car g) '(40 41))))
           edata
         )
       )
     )
     (cond
       ((null vw))
       ((vl-every (function (lambda (x) (equal x (car vw) 1.0e-9))) vw)
        (if (/= (car vw) 0.0) (setq w (car vw)))
       )
       (T (setq w "VARIES"))
     )
    )
    ((= etype "POLYLINE")
     (setq closed (= (logand fl 1) 1))
     (setq w (cdr (assoc 40 edata)))
     (if (null w) (setq w 0.0))
     (if (and (cdr (assoc 41 edata)) (/= (cdr (assoc 41 edata)) w))
       (setq w "VARIES")
     )
    )
    ((= etype "CIRCLE") (setq closed T))
    ((= etype "SPLINE") (setq closed (= (logand fl 1) 1)))
    ((= etype "ELLIPSE")
     (setq closed
       (and (equal (cdr (assoc 41 edata)) 0.0 1.0e-9)
            (equal (cdr (assoc 42 edata)) (* 2.0 pi) 1.0e-9))
     )
    )
  )
  (setq len (QTB:CurveLen ent))
  (setq ar (if closed (QTB:CurveArea ent) 0.0))
  (list
    (list "L"
          (QTB:Key
            (list (strcase lyr) disp lt
                  (cond ((null w) "") ((QTB:IsNum w) (QTB:Num w 4)) (T w))
                  (if closed "Y" "N"))
          )
          (list lyr disp lt w (if closed "Yes" "No"))
          (list 1 len ar)
    )
  )
)

(defun QTB:RecHatch (ent edata lyr / pat solid r ar bad)
  (setq pat (cdr (assoc 2 edata)))
  (if (null pat) (setq pat ""))
  (setq solid (= (cdr (assoc 70 edata)) 1))
  (setq r
    (vl-catch-all-apply
      (function (lambda () (vla-get-Area (vlax-ename->vla-object ent)))) nil
    )
  )
  (if (or (vl-catch-all-error-p r) (not (QTB:IsNum r)))
    (setq ar 0.0 bad 1)
    (setq ar (abs r) bad 0)
  )
  (list
    (list "H"
          (QTB:Key (list (strcase lyr) (strcase pat) (if solid "S" "P")))
          (list lyr pat (if solid "Solid" "Pattern"))
          (list 1 ar bad)
    )
  )
)

(defun QTB:Attribs (ent / sub sd st tag val out)
  (setq out nil)
  (setq sub (entnext ent))
  (while (and sub
              (setq sd (entget sub))
              (/= (setq st (cdr (assoc 0 sd))) "SEQEND"))
    (if (= st "ATTRIB")
      (progn
        (setq tag (cdr (assoc 2 sd)))
        (setq val (cdr (assoc 1 sd)))
        (if (and tag val (/= (QTB:Squeeze val) ""))
          (setq out (cons (strcat tag "=" (QTB:Squeeze (QTB:Specials val))) out))
        )
      )
    )
    (setq sub (entnext sub))
  )
  (QTB:Join (reverse out) "; ")
)

(defun QTB:RecInsert (ent edata lyr / raw nm kind obj isd r props p pn pv ut
                      vis lens oth atts bt lenval lenkey)
  (setq raw (cdr (assoc 2 edata)))
  (setq nm raw)
  (setq kind "Block" vis nil lens nil oth nil)
  (setq obj (vl-catch-all-apply 'vlax-ename->vla-object (list ent)))
  (if (not (vl-catch-all-error-p obj))
    (progn
      (setq isd
        (vl-catch-all-apply (function (lambda () (vlax-get obj 'IsDynamicBlock))) nil)
      )

      (if (and (not (vl-catch-all-error-p isd))
               (or (= isd :vlax-true) (= isd -1) (eq isd T)))
        (progn
          (setq kind "Dynamic")
          (setq r
            (vl-catch-all-apply (function (lambda () (vlax-get obj 'EffectiveName))) nil)
          )
          (if (and (not (vl-catch-all-error-p r)) (= (type r) 'STR))
            (setq nm r)
          )
          (setq props
            (vl-catch-all-apply
              (function (lambda () (vlax-invoke obj 'GetDynamicBlockProperties))) nil
            )
          )
          (if (vl-catch-all-error-p props) (setq props nil))
          (if (and props (not (listp props)))
            (progn
              (setq props
                (vl-catch-all-apply
                  (function
                    (lambda () (vlax-safearray->list (vlax-variant-value props)))
                  ) nil
                )
              )
              (if (vl-catch-all-error-p props) (setq props nil))
            )
          )
          (foreach p props
            (setq pn
              (vl-catch-all-apply (function (lambda () (vla-get-PropertyName p))) nil)
            )
            (if (or (vl-catch-all-error-p pn) (/= (type pn) 'STR)) (setq pn ""))
            (setq pv (vl-catch-all-apply (function (lambda () (vlax-get p 'Value))) nil))
            (cond
              ((vl-catch-all-error-p pv))
              ((= (strcase pn) "ORIGIN"))
              ((wcmatch (strcase pn) "*VISIBILITY*")
               (setq vis (cons (if (= (type pv) 'STR) pv (vl-princ-to-string pv)) vis))
              )
              ((= (type pv) 'STR)
               (setq oth (cons (strcat pn "=" pv) oth))
              )
              ((QTB:IsNum pv)

               (setq ut
                 (vl-catch-all-apply (function (lambda () (vla-get-UnitsType p))) nil)
               )
               (if (and (not (vl-catch-all-error-p ut)) (= ut 2))
                 (setq lens (cons pv lens))
               )
              )
            )
          )
        )
      )
    )
  )

  (setq bt (tblsearch "BLOCK" raw))
  (if (and bt (cdr (assoc 70 bt)) (/= (logand (cdr (assoc 70 bt)) 12) 0))
    (setq kind "Xref")
  )
  (setq atts (if (= (cdr (assoc 66 edata)) 1) (QTB:Attribs ent) ""))
  (setq vis (QTB:Join (reverse vis) "; "))
  (setq oth (QTB:Join (reverse oth) "; "))
  (setq lens (reverse lens))
  (setq lenkey
    (QTB:Join (mapcar (function (lambda (v) (QTB:Num v 2))) lens) "; ")
  )
  (setq lenval
    (cond
      ((null lens) nil)
      ((= (length lens) 1) (atof lenkey))
      (T lenkey)
    )
  )
  (list
    (list "B"
          (QTB:Key (list (strcase lyr) (strcase nm) kind vis lenkey oth atts))
          (list lyr nm kind vis lenval oth atts)
          (list 1)
    )
    (list "C" (QTB:Key (list nm)) (list nm) (list 1 0 0 0 1))
  )
)

(defun QTB:RecText (edata etype lyr / raw txt ht n g emb)
  (if (= etype "MTEXT")
    (progn

      (setq raw "" emb nil)
      (foreach g edata
        (cond
          ((= (car g) 101) (setq emb T))
          ((and (not emb) (or (= (car g) 1) (= (car g) 3)))
           (setq raw (strcat raw (cdr g)))
          )
        )
      )
    )
    (setq raw (cdr (assoc 1 edata)))
  )
  (if (null raw) (setq raw ""))
  (setq txt (if (= etype "MTEXT") (QTB:Unformat raw) (QTB:Squeeze (QTB:Specials raw))))
  (setq ht (cdr (assoc 40 edata)))
  (if (null ht) (setq ht 0.0))
  (setq n (length (vl-remove 32 (vl-string->list txt))))
  (append
    (list
      (list "T"
            (QTB:Key (list (strcase lyr) etype txt (QTB:Num ht 4)))
            (list lyr etype txt ht n)
            (list 1 n)
      )
    )
    (if (/= txt "")
      (list
        (list "C" (QTB:Key (list txt)) (list txt)
              (if (= etype "MTEXT") (list 0 0 1 0 1) (list 0 1 0 0 1)))
      )
      nil
    )
  )
)

(defun QTB:MLContent (edata / g inctx txt g341 bd efn atts pend slot tag nl)
  (setq inctx T txt nil g341 nil nl 0)
  (foreach g edata
    (cond
      ((and (= (car g) 302) (= (cdr g) "LEADER{")) (setq inctx nil))
      ((and (= (car g) 301) (= (cdr g) "}")) (setq inctx nil))
      ((= (car g) 304)
       (cond
         ((= (cdr g) "LEADER_LINE{") (setq nl (1+ nl)))
         ((and inctx (null txt)) (setq txt (cdr g)))
       )
      )
      ((and (= (car g) 341) inctx (null g341)) (setq g341 (cdr g)))
    )
  )
  (cond
    (txt (list "Text" (QTB:Unformat txt) "" nl))
    (T
     (setq efn nil)
     (if g341
       (progn
         (setq bd (vl-catch-all-apply (function (lambda () (entget g341))) nil))
         (if (and (not (vl-catch-all-error-p bd)) bd (assoc 2 bd))
           (setq efn (cdr (assoc 2 bd)))
         )
       )
     )
     (if (null efn)
       (list "None" "" "" nl)
       (progn

         (setq atts nil pend nil slot nil)
         (foreach g edata
           (cond
             ((= (car g) 330)
              (setq tag nil)
              (setq bd (vl-catch-all-apply (function (lambda () (entget (cdr g)))) nil))
              (if (and (not (vl-catch-all-error-p bd)) bd (assoc 2 bd))
                (setq tag (cdr (assoc 2 bd)))
              )
              (setq pend tag)
             )
             ((= (car g) 177) (setq slot (cdr g)))
             ((= (car g) 302)
              (cond
                ((= (cdr g) ""))
                ((wcmatch (cdr g) "*{") (setq pend nil))
                (T
                 (setq tag (if pend pend (strcat "SLOT" (itoa (if slot slot 0)))))
                 (setq atts (cons (strcat tag "=" (QTB:Squeeze (cdr g))) atts))
                 (setq pend nil)
                )
              )
             )
           )
         )
         (list "Block" efn (QTB:Join (reverse atts) "; ") nl)
       )
     )
    )
  )
)

(defun QTB:RecMLeader (edata lyr / ml kind cont atts)
  (setq ml (QTB:MLContent edata))
  (setq kind (nth 0 ml) cont (nth 1 ml) atts (nth 2 ml))
  (append
    (list
      (list "M"
            (QTB:Key (list (strcase lyr) kind cont atts))
            (list lyr kind cont atts)
            (list 1 (nth 3 ml))
      )
    )
    (if (/= cont "")
      (list (list "C" (QTB:Key (list cont)) (list cont) (list 0 0 0 1 1)))
      nil
    )
  )
)

(defun QTB:RecDim (edata lyr / st nm ms ov)
  (setq st (cdr (assoc 70 edata)))
  (setq st (if st (logand st 7) 0))
  (setq nm
    (cond
      ((= st 0) "Linear")
      ((= st 1) "Aligned")
      ((= st 2) "Angular")
      ((= st 3) "Diameter")
      ((= st 4) "Radius")
      ((= st 5) "Angular 3-point")
      ((= st 6) "Ordinate")
      (T "Other")
    )
  )
  (setq ms (cdr (assoc 42 edata)))
  (if (and (QTB:IsNum ms) (member st '(2 5))) (setq ms (* ms (/ 180.0 pi))))
  (setq ms (if (QTB:IsNum ms) (atof (QTB:Num ms 2)) nil))
  (setq ov (cdr (assoc 1 edata)))
  (if (or (null ov) (= ov "<>")) (setq ov ""))
  (setq ov (QTB:Unformat ov))
  (list
    (list "D"
          (QTB:Key (list (strcase lyr) nm (if ms (QTB:Num ms 2) "") ov))
          (list lyr nm ms ov)
          (list 1)
    )
  )
)

(defun QTB:Entity (ent lays / edata etype lyr)
  (setq edata (entget ent))
  (setq etype (cdr (assoc 0 edata)))
  (setq lyr (cdr (assoc 8 edata)))
  (if (null lyr) (setq lyr "0"))
  (cond
    ((member etype '("LINE" "ARC" "CIRCLE" "LWPOLYLINE" "POLYLINE" "SPLINE" "ELLIPSE"))
     (QTB:RecCurve ent edata etype lyr (QTB:LayRec lyr lays))
    )
    ((= etype "HATCH") (QTB:RecHatch ent edata lyr))
    ((= etype "INSERT") (QTB:RecInsert ent edata lyr))
    ((member etype '("TEXT" "MTEXT")) (QTB:RecText edata etype lyr))
    ((= etype "MULTILEADER") (QTB:RecMLeader edata lyr))
    ((= etype "DIMENSION") (QTB:RecDim edata lyr))
    (T
     (list
       (list "O" (QTB:Key (list (strcase lyr) etype)) (list lyr etype) (list 1))
     )
    )
  )
)

(defun QTB:Collapse (recs / out cur r)
  (setq out nil cur nil)
  (foreach r (mapcar '(lambda (k) (nth k recs)) (vl-sort-i recs (function (lambda (a b) (< (car a) (car b))))))
    (if (and cur (= (car r) (car cur)))
      (setq cur
        (list (car cur) (cadr cur) (caddr cur)
              (mapcar '+ (nth 3 cur) (nth 3 r)))
      )
      (progn
        (if cur (setq out (cons cur out)))
        (setq cur r)
      )
    )
  )
  (if cur (setq out (cons cur out)))
  (reverse out)
)

(defun QTB:SumRec (c typ nums seq)
  (list (QTB:Key (list (strcase (nth 0 (nth 2 c))) typ))
        seq
        (list (nth 0 (nth 2 c)) typ)
        nums)
)

(defun QTB:RowL (c)
  (append (nth 2 c)
          (list (nth 0 (nth 3 c)) (QTB:NZ (nth 1 (nth 3 c))) (QTB:NZ (nth 2 (nth 3 c)))))
)

(defun QTB:RowH (c)
  (append (nth 2 c)
          (list (nth 0 (nth 3 c)) (QTB:NZ (nth 1 (nth 3 c))) (QTB:NZ (nth 2 (nth 3 c)))))
)

(defun QTB:RowB (c)
  (append (nth 2 c) (list (nth 0 (nth 3 c))))
)

(defun QTB:RowT (c)
  (append (nth 2 c) (list (nth 0 (nth 3 c)) (nth 1 (nth 3 c))))
)

(defun QTB:RowM (c)
  (append (nth 2 c) (list (nth 0 (nth 3 c)) (QTB:NZ (nth 1 (nth 3 c)))))
)

(defun QTB:RowD (c)
  (append (nth 2 c) (list (nth 0 (nth 3 c))))
)

(defun QTB:RowC (c)
  (append (nth 2 c)
          (list (QTB:NZ (nth 0 (nth 3 c))) (QTB:NZ (nth 1 (nth 3 c)))
                (QTB:NZ (nth 2 (nth 3 c))) (QTB:NZ (nth 3 (nth 3 c)))
                (nth 4 (nth 3 c))))
)

(defun QTB:Cell (v kind band)
  (cond
    ((or (null v) (and (= (type v) 'STR) (= v "")))
     (strcat "<Cell ss:StyleID=\"s" band "\"/>")
    )
    ((and (/= kind "S") (QTB:IsNum v))
     (strcat "<Cell ss:StyleID=\""
             (cond ((= kind "I") "i") ((= kind "D") "d") (T "g"))
             band "\"><Data ss:Type=\"Number\">"
             (if (= kind "I") (itoa (fix v)) (QTB:Num v 4))
             "</Data></Cell>")
    )
    (T
     (strcat "<Cell ss:StyleID=\"s" band "\"><Data ss:Type=\"String\">"
             (QTB:Xml (if (QTB:IsNum v) (QTB:Num v 4) v))
             "</Data></Cell>")
    )
  )
)

(defun QTB:CellX (v sid merge)
  (strcat "<Cell ss:StyleID=\"" sid "\""
          (if (> merge 0) (strcat " ss:MergeAcross=\"" (itoa merge) "\"") "")
          (cond
            ((or (null v) (and (= (type v) 'STR) (= v ""))) "/>")
            ((QTB:IsNum v)
             (strcat "><Data ss:Type=\"Number\">" (QTB:Num v 4) "</Data></Cell>")
            )
            (T (strcat "><Data ss:Type=\"String\">" (QTB:Xml v) "</Data></Cell>"))
          )
  )
)

(defun QTB:Options (f foot frozen grid)
  (write-line "<WorksheetOptions xmlns=\"urn:schemas-microsoft-com:office:excel\">" f)
  (write-line
    (strcat "<PageSetup><Layout x:Orientation=\"Landscape\"/>"
            "<Header x:Margin=\"0.3\"/>"
            "<Footer x:Margin=\"0.3\" x:Data=\"" foot "\"/>"
            "<PageMargins x:Bottom=\"0.75\" x:Left=\"0.5\" x:Right=\"0.5\" x:Top=\"0.75\"/>"
            "</PageSetup>")
    f
  )
  (write-line "<FitToPage/><Print><FitHeight>0</FitHeight><ValidPrinterInfo/></Print>" f)
  (if (not grid) (write-line "<DoNotDisplayGridlines/>" f))
  (if frozen
    (write-line
      (strcat "<FreezePanes/><FrozenNoSplit/><SplitHorizontal>1</SplitHorizontal>"
              "<TopRowBottomPane>1</TopRowBottomPane><ActivePane>2</ActivePane>"
              "<Panes><Pane><Number>3</Number></Pane><Pane><Number>2</Number></Pane></Panes>")
      f
    )
  )
  (write-line "</WorksheetOptions>" f)
)

(defun QTB:Sheet (f name cols rows foot / c r line i band v nr)
  (write-line (strcat "<Worksheet ss:Name=\"" name "\">") f)
  (write-line
    (strcat "<Names><NamedRange ss:Name=\"Print_Titles\" ss:RefersTo=\"=" name
            "!R1\"/></Names>")
    f
  )
  (write-line "<Table ss:DefaultRowHeight=\"15\">" f)
  (foreach c cols
    (write-line
      (strcat "<Column ss:AutoFitWidth=\"0\" ss:Width=\"" (itoa (cadr c)) "\"/>")
      f
    )
  )
  (setq line "<Row ss:AutoFitHeight=\"0\" ss:Height=\"24\">")
  (foreach c cols
    (setq line
      (strcat line "<Cell ss:StyleID=\"" (if (= (caddr c) "S") "hd" "hr")
              "\"><Data ss:Type=\"String\">" (QTB:Xml (car c)) "</Data></Cell>")
    )
  )
  (write-line (strcat line "</Row>") f)
  (setq nr 0)
  (foreach r rows
    (setq band (if (= (rem nr 2) 0) "0" "1"))
    (setq line "<Row>" i 0)
    (foreach c cols
      (setq v (nth i r))
      (setq line (strcat line (QTB:Cell v (caddr c) band)))
      (setq i (1+ i))
    )
    (write-line (strcat line "</Row>") f)
    (setq nr (1+ nr))
  )
  (write-line "</Table>" f)
  (QTB:Options f foot T T)
  (write-line
    (strcat "<AutoFilter x:Range=\"R1C1:R" (itoa (1+ nr)) "C" (itoa (length cols))
            "\" xmlns=\"urn:schemas-microsoft-com:office:excel\"></AutoFilter>")
    f
  )
  (write-line "</Worksheet>" f)
)

(defun QTB:Readme (f meta tabs totals notes foot / m tb r s)
  (write-line "<Worksheet ss:Name=\"README\">" f)
  (write-line "<Table ss:DefaultRowHeight=\"16\">" f)
  (write-line "<Column ss:AutoFitWidth=\"0\" ss:Width=\"150\"/>" f)
  (write-line "<Column ss:AutoFitWidth=\"0\" ss:Width=\"360\"/>" f)
  (write-line "<Column ss:AutoFitWidth=\"0\" ss:Width=\"90\"/>" f)
  (write-line "<Column ss:AutoFitWidth=\"0\" ss:Width=\"110\"/>" f)
  (write-line "<Column ss:AutoFitWidth=\"0\" ss:Width=\"110\"/>" f)
  (write-line
    (strcat "<Row ss:AutoFitHeight=\"0\" ss:Height=\"40\">"
            (QTB:CellX "Drawing Quantity Base" "ti" 4) "</Row>")
    f
  )
  (write-line
    (strcat "<Row ss:AutoFitHeight=\"0\" ss:Height=\"22\">"
            (QTB:CellX "Raw totals by layer and object type. Not mapped to bid items." "su" 4)
            "</Row>")
    f
  )
  (write-line "<Row/>" f)
  (foreach m meta
    (write-line
      (strcat "<Row>" (QTB:CellX (car m) "ky" 0) (QTB:CellX (cdr m) "tx" 3) "</Row>")
      f
    )
  )
  (write-line "<Row/>" f)

  (write-line
    (strcat "<Row ss:AutoFitHeight=\"0\" ss:Height=\"22\">" (QTB:CellX "Tabs" "se" 4) "</Row>")
    f
  )
  (write-line
    (strcat "<Row ss:AutoFitHeight=\"0\" ss:Height=\"20\">"
            (QTB:CellX "TAB" "hd" 0) (QTB:CellX "CONTENTS" "hd" 2)
            (QTB:CellX "ROWS" "hr" 0) "</Row>")
    f
  )
  (foreach tb tabs
    (write-line
      (strcat "<Row>" (QTB:CellX (nth 0 tb) "ky" 0) (QTB:CellX (nth 1 tb) "tx" 2)
              "<Cell ss:StyleID=\"ni\"><Data ss:Type=\"Number\">"
              (itoa (length (nth 3 tb))) "</Data></Cell></Row>")
      f
    )
  )
  (write-line "<Row/>" f)

  (write-line
    (strcat "<Row ss:AutoFitHeight=\"0\" ss:Height=\"22\">"
            (QTB:CellX "Totals by object type" "se" 4) "</Row>")
    f
  )
  (write-line
    (strcat "<Row ss:AutoFitHeight=\"0\" ss:Height=\"20\">"
            (QTB:CellX "OBJECT TYPE" "hd" 1)
            (QTB:CellX "COUNT" "hr" 0) (QTB:CellX "LENGTH" "hr" 0)
            (QTB:CellX "AREA" "hr" 0) "</Row>")
    f
  )
  (foreach r totals
    (setq s (strcat "<Row>" (QTB:CellX (nth 0 r) "tx" 1)))
    (setq s
      (strcat s "<Cell ss:StyleID=\"ni\"><Data ss:Type=\"Number\">"
              (itoa (fix (nth 1 r))) "</Data></Cell>")
    )
    (setq s
      (strcat s
              (if (QTB:NZ (nth 2 r))
                (strcat "<Cell ss:StyleID=\"nd\"><Data ss:Type=\"Number\">"
                        (QTB:Num (nth 2 r) 4) "</Data></Cell>")
                "<Cell ss:StyleID=\"nd\"/>"
              )
              (if (QTB:NZ (nth 3 r))
                (strcat "<Cell ss:StyleID=\"nd\"><Data ss:Type=\"Number\">"
                        (QTB:Num (nth 3 r) 4) "</Data></Cell>")
                "<Cell ss:StyleID=\"nd\"/>"
              )
      )
    )
    (write-line (strcat s "</Row>") f)
  )
  (write-line "<Row/>" f)

  (write-line
    (strcat "<Row ss:AutoFitHeight=\"0\" ss:Height=\"22\">" (QTB:CellX "Notes" "se" 4) "</Row>")
    f
  )
  (foreach s notes
    (write-line (strcat "<Row>" (QTB:CellX s "tx" 4) "</Row>") f)
  )
  (write-line "</Table>" f)
  (QTB:Options f foot nil nil)
  (write-line "</Worksheet>" f)
)

(defun QTB:Styles (f / fnt aL aR band b)
  (setq fnt "<Font ss:FontName=\"Gill Sans MT\" ss:Size=\"10\" ss:Color=\"#22221F\"/>")
  (setq aL "<Alignment ss:Horizontal=\"Left\" ss:Vertical=\"Center\"/>")
  (setq aR "<Alignment ss:Horizontal=\"Right\" ss:Vertical=\"Center\" ss:Indent=\"1\"/>")
  (write-line "<Styles>" f)
  (write-line
    (strcat "<Style ss:ID=\"Default\" ss:Name=\"Normal\">"
            "<Alignment ss:Vertical=\"Center\"/>" fnt "</Style>")
    f
  )
  (write-line
    (strcat "<Style ss:ID=\"hd\"><Alignment ss:Horizontal=\"Left\" ss:Vertical=\"Center\" ss:WrapText=\"1\"/>"
            "<Font ss:FontName=\"Gill Sans MT\" ss:Size=\"10\" ss:Color=\"#F6F1E7\" ss:Bold=\"1\"/>"
            "<Interior ss:Color=\"#22221F\" ss:Pattern=\"Solid\"/></Style>")
    f
  )
  (write-line
    (strcat "<Style ss:ID=\"hr\"><Alignment ss:Horizontal=\"Right\" ss:Vertical=\"Center\" ss:WrapText=\"1\" ss:Indent=\"1\"/>"
            "<Font ss:FontName=\"Gill Sans MT\" ss:Size=\"10\" ss:Color=\"#F6F1E7\" ss:Bold=\"1\"/>"
            "<Interior ss:Color=\"#22221F\" ss:Pattern=\"Solid\"/></Style>")
    f
  )
  (foreach b '("0" "1")
    (setq band
      (if (= b "1") "<Interior ss:Color=\"#F6F1E7\" ss:Pattern=\"Solid\"/>" "")
    )
    (write-line (strcat "<Style ss:ID=\"s" b "\">" aL fnt band "</Style>") f)
    (write-line
      (strcat "<Style ss:ID=\"i" b "\">" aR fnt band
              "<NumberFormat ss:Format=\"#,##0\"/></Style>")
      f
    )
    (write-line
      (strcat "<Style ss:ID=\"d" b "\">" aR fnt band
              "<NumberFormat ss:Format=\"#,##0.00\"/></Style>")
      f
    )
    (write-line (strcat "<Style ss:ID=\"g" b "\">" aR fnt band "</Style>") f)
  )
  (write-line
    (strcat "<Style ss:ID=\"ti\"><Alignment ss:Horizontal=\"Left\" ss:Vertical=\"Center\" ss:Indent=\"1\"/>"
            "<Font ss:FontName=\"Gill Sans MT\" ss:Size=\"20\" ss:Color=\"#22221F\"/></Style>")
    f
  )
  (write-line
    (strcat "<Style ss:ID=\"su\"><Alignment ss:Horizontal=\"Left\" ss:Vertical=\"Center\" ss:Indent=\"1\"/>"
            "<Font ss:FontName=\"Gill Sans MT\" ss:Size=\"11\" ss:Color=\"#2E563B\"/></Style>")
    f
  )
  (write-line
    (strcat "<Style ss:ID=\"se\"><Alignment ss:Horizontal=\"Left\" ss:Vertical=\"Center\"/>"
            "<Borders><Border ss:Position=\"Bottom\" ss:LineStyle=\"Continuous\" ss:Weight=\"1\" ss:Color=\"#2E563B\"/></Borders>"
            "<Font ss:FontName=\"Gill Sans MT\" ss:Size=\"12\" ss:Color=\"#2E563B\" ss:Bold=\"1\"/></Style>")
    f
  )
  (write-line
    (strcat "<Style ss:ID=\"ky\">" aL
            "<Font ss:FontName=\"Gill Sans MT\" ss:Size=\"10\" ss:Color=\"#22221F\" ss:Bold=\"1\"/></Style>")
    f
  )
  (write-line (strcat "<Style ss:ID=\"tx\">" aL fnt "</Style>") f)
  (write-line
    (strcat "<Style ss:ID=\"ni\">" aR fnt "<NumberFormat ss:Format=\"#,##0\"/></Style>")
    f
  )
  (write-line
    (strcat "<Style ss:ID=\"nd\">" aR fnt "<NumberFormat ss:Format=\"#,##0.00\"/></Style>")
    f
  )
  (write-line "</Styles>" f)
)

(defun QTB:WriteBook (f meta tabs totals notes foot title / tb)
  (write-line "<?xml version=\"1.0\" encoding=\"UTF-8\"?>" f)
  (write-line "<?mso-application progid=\"Excel.Sheet\"?>" f)
  (write-line
    (strcat "<Workbook xmlns=\"urn:schemas-microsoft-com:office:spreadsheet\""
            " xmlns:o=\"urn:schemas-microsoft-com:office:office\""
            " xmlns:x=\"urn:schemas-microsoft-com:office:excel\""
            " xmlns:ss=\"urn:schemas-microsoft-com:office:spreadsheet\""
            " xmlns:html=\"http://www.w3.org/TR/REC-html40\">")
    f
  )
  (write-line
    (strcat "<DocumentProperties xmlns=\"urn:schemas-microsoft-com:office:office\">"
            "<Title>" (QTB:Xml title) "</Title>"
            "</DocumentProperties>")
    f
  )
  (QTB:Styles f)
  (QTB:Readme f meta tabs totals notes foot)
  (foreach tb tabs
    (QTB:Sheet f (nth 0 tb) (nth 2 tb) (nth 3 tb) foot)
  )
  (write-line "</Workbook>" f)
  T
)

(defun QTB:ToXlsx (xmlpath xlsxpath / xl wbs wb r shut)
  (setq r nil wb nil wbs nil shut nil)
  (setq xl (vl-catch-all-apply 'vlax-create-object (list "Excel.Application")))
  (if (or (null xl) (vl-catch-all-error-p xl))
    nil
    (progn
      (setq r
        (vl-catch-all-apply
          (function
            (lambda ()
              (vlax-put-property xl 'DisplayAlerts :vlax-false)
              (setq wbs (vlax-get-property xl 'Workbooks))
              (setq wb (vlax-invoke-method wbs 'Open xmlpath))
              (vlax-invoke-method wb 'SaveAs xlsxpath 51)
              (vlax-invoke-method wb 'Close :vlax-false)
              (setq shut T)
              T
            )
          ) nil
        )
      )

      (if (and wb (not shut))
        (vl-catch-all-apply
          (function (lambda () (vlax-invoke-method wb 'Close :vlax-false))) nil
        )
      )
      (vl-catch-all-apply (function (lambda () (vlax-invoke-method xl 'Quit))) nil)
      (if wb (vl-catch-all-apply 'vlax-release-object (list wb)))
      (if wbs (vl-catch-all-apply 'vlax-release-object (list wbs)))
      (vl-catch-all-apply 'vlax-release-object (list xl))
      (if (vl-catch-all-error-p r) nil T)
    )
  )
)

(defun QTB:Run (ss scope pick ts / lays n i ent res r tb rec seq nerr stop msg
                rL rH rB rT rM rD rO rC cL cH cB cT cM cD cO cC
                rS cS cLay cTyp c lay tot rowsS rowsLay totals
                ext base xmlpath xlsxpath f wr okx tabs meta notes foot dwg)

  (setq lays (QTB:Layers))
  (setq n (sslength ss) i 0 seq 0 nerr 0 stop nil)
  (setq rL nil rH nil rB nil rT nil rM nil rD nil rO nil rC nil)

  (while (and (< i n) (not stop))
    (setq ent (ssname ss i))
    (setq res (vl-catch-all-apply 'QTB:Entity (list ent lays)))
    (if (vl-catch-all-error-p res)
      (progn
        (setq msg (strcase (vl-catch-all-error-message res)))

        (if (wcmatch msg "*CANCEL*,*BREAK*,*QUIT*")
          (setq stop T)
          (setq nerr (1+ nerr))
        )
      )
      (foreach r res
        (setq seq (1+ seq))
        (setq tb (car r))
        (setq rec (list (nth 1 r) seq (nth 2 r) (nth 3 r)))
        (cond
          ((= tb "L") (setq rL (cons rec rL)))
          ((= tb "H") (setq rH (cons rec rH)))
          ((= tb "B") (setq rB (cons rec rB)))
          ((= tb "T") (setq rT (cons rec rT)))
          ((= tb "M") (setq rM (cons rec rM)))
          ((= tb "D") (setq rD (cons rec rD)))
          ((= tb "C") (setq rC (cons rec rC)))
          (T (setq rO (cons rec rO)))
        )
      )
    )
    (setq i (1+ i))
    (if (= (rem i 2000) 0)
      (princ (strcat "\rQTYBASE: read " (itoa i) " of " (itoa n) " objects..."))
    )
  )

  (if stop
    (princ "\nQTYBASE: cancelled - no file written.")
    (progn
      (princ (strcat "\rQTYBASE: read " (itoa n) " objects. Grouping..."))

      (setq cL (QTB:Collapse rL) cH (QTB:Collapse rH) cB (QTB:Collapse rB)
            cT (QTB:Collapse rT) cM (QTB:Collapse rM) cD (QTB:Collapse rD)
            cO (QTB:Collapse rO) cC (QTB:Collapse rC))

      (setq rS nil)
      (foreach c cL
        (setq seq (1+ seq))
        (setq rS (cons (QTB:SumRec c (nth 1 (nth 2 c)) (nth 3 c) seq) rS))
      )
      (foreach c cH
        (setq seq (1+ seq))
        (setq rS
          (cons (QTB:SumRec c "HATCH" (list (nth 0 (nth 3 c)) 0.0 (nth 1 (nth 3 c))) seq) rS)
        )
      )
      (foreach c cB
        (setq seq (1+ seq))
        (setq rS (cons (QTB:SumRec c "BLOCK" (list (nth 0 (nth 3 c)) 0.0 0.0) seq) rS))
      )
      (foreach c cT
        (setq seq (1+ seq))
        (setq rS
          (cons (QTB:SumRec c (nth 1 (nth 2 c)) (list (nth 0 (nth 3 c)) 0.0 0.0) seq) rS)
        )
      )
      (foreach c cM
        (setq seq (1+ seq))
        (setq rS (cons (QTB:SumRec c "MLEADER" (list (nth 0 (nth 3 c)) 0.0 0.0) seq) rS))
      )
      (foreach c cD
        (setq seq (1+ seq))
        (setq rS (cons (QTB:SumRec c "DIMENSION" (list (nth 0 (nth 3 c)) 0.0 0.0) seq) rS))
      )
      (foreach c cO
        (setq seq (1+ seq))
        (setq rS
          (cons (QTB:SumRec c (nth 1 (nth 2 c)) (list (nth 0 (nth 3 c)) 0.0 0.0) seq) rS)
        )
      )
      (setq cS (QTB:Collapse rS))

      (setq cLay
        (QTB:Collapse
          (mapcar
            (function
              (lambda (c)
                (list (QTB:Key (list (strcase (nth 0 (nth 2 c))))) (nth 1 c)
                      (list (nth 0 (nth 2 c))) (nth 3 c))
              )
            )
            cS
          )
        )
      )
      (setq cTyp
        (QTB:Collapse
          (mapcar
            (function
              (lambda (c)
                (list (QTB:Key (list (nth 1 (nth 2 c)))) (nth 1 c)
                      (list (nth 1 (nth 2 c))) (nth 3 c))
              )
            )
            cS
          )
        )
      )

      (setq rowsS nil)
      (foreach c cS
        (setq lay (QTB:LayRec (nth 0 (nth 2 c)) lays))
        (setq rowsS
          (cons
            (list (nth 0 (nth 2 c)) (nth 1 (nth 2 c))
                  (nth 0 (nth 3 c)) (QTB:NZ (nth 1 (nth 3 c))) (QTB:NZ (nth 2 (nth 3 c)))
                  (nth 8 lay)
                  (if (and (= (nth 5 lay) "Yes") (= (nth 6 lay) "No")) "Yes" "No"))
            rowsS
          )
        )
      )
      (setq rowsS (reverse rowsS))

      (setq rowsLay nil)
      (foreach lay lays
        (setq tot (assoc (QTB:Key (list (nth 0 lay))) cLay))
        (setq tot (if tot (nth 3 tot) (list 0 0.0 0.0)))
        (setq rowsLay
          (cons
            (list (nth 1 lay) (nth 2 lay) (nth 3 lay) (nth 4 lay) (nth 5 lay)
                  (nth 6 lay) (nth 7 lay) (nth 8 lay) (nth 9 lay)
                  (nth 0 tot) (QTB:NZ (nth 1 tot)) (QTB:NZ (nth 2 tot)))
            rowsLay
          )
        )
      )
      (setq rowsLay
        (vl-sort rowsLay
          (function (lambda (a b) (< (strcase (car a)) (strcase (car b)))))
        )
      )

      (setq totals
        (mapcar
          (function
            (lambda (c)
              (list (nth 0 (nth 2 c)) (nth 0 (nth 3 c)) (nth 1 (nth 3 c)) (nth 2 (nth 3 c)))
            )
          )
          cTyp
        )
      )

      (setq tabs
        (list
          (list "SUMMARY" "Layer x object type: count, length, area"
                '(("LAYER" 220 "S") ("OBJECT TYPE" 105 "S") ("COUNT" 70 "I")
                  ("LENGTH" 100 "D") ("AREA" 100 "D") ("LAYER PLOTS" 85 "S")
                  ("LAYER VISIBLE" 90 "S"))
                rowsS)
          (list "LAYERS" "Every layer in the drawing: states and totals"
                '(("LAYER" 220 "S") ("COLOR" 75 "G") ("LINETYPE" 110 "S")
                  ("LINEWEIGHT" 80 "S") ("ON" 45 "S") ("FROZEN" 55 "S")
                  ("LOCKED" 55 "S") ("PLOTS" 50 "S") ("XREF LAYER" 75 "S")
                  ("OBJECTS" 70 "I") ("LENGTH" 100 "D") ("AREA" 100 "D"))
                rowsLay)
          (list "LINEWORK" "Lines, arcs, circles, polylines, splines, ellipses"
                '(("LAYER" 220 "S") ("OBJECT TYPE" 105 "S") ("LINETYPE" 110 "S")
                  ("WIDTH" 65 "G") ("CLOSED" 60 "S") ("COUNT" 65 "I")
                  ("LENGTH" 100 "D") ("CLOSED AREA" 100 "D"))
                (mapcar 'QTB:RowL cL))
          (list "HATCHES" "Hatch area by layer, pattern and fill"
                '(("LAYER" 220 "S") ("PATTERN" 120 "S") ("FILL" 65 "S")
                  ("COUNT" 65 "I") ("AREA" 100 "D") ("AREA ERRORS" 85 "I"))
                (mapcar 'QTB:RowH cH))
          (list "BLOCKS" "Block counts by layer, name, state and attributes"
                '(("LAYER" 190 "S") ("BLOCK NAME" 170 "S") ("KIND" 65 "S")
                  ("VISIBILITY STATE" 190 "S") ("LENGTH/DISTANCE" 110 "G")
                  ("OTHER STATES" 150 "S") ("ATTRIBUTES" 220 "S") ("COUNT" 65 "I"))
                (mapcar 'QTB:RowB cB))
          (list "TEXT" "Text and mtext by layer, content and height"
                '(("LAYER" 190 "S") ("TYPE" 60 "S") ("CONTENT" 380 "S")
                  ("HEIGHT" 65 "G") ("CHARS EACH" 80 "I") ("COUNT" 65 "I")
                  ("CHARS TOTAL" 85 "I"))
                (mapcar 'QTB:RowT cT))
          (list "MLEADERS" "Multileaders by layer and content"
                '(("LAYER" 190 "S") ("CONTENT TYPE" 95 "S") ("CONTENT" 320 "S")
                  ("ATTRIBUTES" 200 "S") ("COUNT" 65 "I") ("LEADER LINES" 90 "I"))
                (mapcar 'QTB:RowM cM))
          (list "DIMENSIONS" "Dimensions by layer, type, measurement and override"
                '(("LAYER" 190 "S") ("TYPE" 110 "S") ("MEASUREMENT" 100 "G")
                  ("OVERRIDE TEXT" 260 "S") ("COUNT" 65 "I"))
                (mapcar 'QTB:RowD cD))
          (list "CONTENT" "Each text string or block name, counted across types"
                '(("CONTENT" 380 "S") ("BLOCK" 65 "I") ("TEXT" 65 "I")
                  ("MTEXT" 65 "I") ("MLEADER" 75 "I") ("TOTAL" 65 "I"))
                (mapcar 'QTB:RowC cC))
        )
      )

      (setq dwg (getvar "DWGNAME"))
      (setq meta
        (list
          (cons "Drawing" dwg)
          (cons "Folder" (getvar "DWGPREFIX"))
          (cons "Exported" (menucmd "M=$(edtime,$(getvar,date),YYYY-MO-DD HH:MM)"))
          (cons "Scope" scope)
          (cons "Objects read"
                (strcat (itoa n)
                        (if (> nerr 0)
                          (strcat " (" (itoa nerr) " not readable, not counted)")
                          "")))
          (cons "Layers in drawing" (itoa (length lays)))
          (cons "Drawing units" (QTB:Units))
          (cons "Tool" "QTYBASE")
        )
      )
      (setq notes
        (list
          "Lengths and areas are in drawing units, as drawn. No dash or skip-pattern reduction is applied."
          "Areas are hatch areas (HATCHES) and the enclosed area of closed linework (LINEWORK)."
          "Blocks are counted as inserted. Contents of nested blocks and xrefs are not expanded."
          "Layers that are off, frozen or non-plotting are included. Filter on the LAYER PLOTS / LAYER VISIBLE columns."
          "Rows with the same layer, type and properties are merged. Nothing is assigned to a bid item."
          "Angular dimension measurements are in degrees. Other measurements are in drawing units."
        )
      )
      (setq foot
        (QTB:Xml
          (strcat "&L&\"Gill Sans MT,Regular\"&8QTYBASE  |  " (QTB:Amp2 dwg)
                  "&R&\"Gill Sans MT,Regular\"&8Page &P of &N")
        )
      )

      (setq ext (vl-filename-extension pick))
      (setq base (if ext (substr pick 1 (- (strlen pick) (strlen ext))) pick))
      (setq xlsxpath (strcat base ".xlsx"))
      (setq xmlpath (strcat base ".xml"))
      (if (findfile xmlpath) (setq xmlpath (strcat base "-" ts ".xml")))

      (setq f (open xmlpath "w"))
      (if (null f)
        (princ (strcat "\nQTYBASE: could not write to " xmlpath))
        (progn
          (setq wr
            (vl-catch-all-apply 'QTB:WriteBook
              (list f meta tabs totals notes foot
                    (strcat "Drawing Quantity Base - " dwg))
            )
          )
          (close f)
          (if (vl-catch-all-error-p wr)
            (princ (strcat "\nQTYBASE: write failed - " (vl-catch-all-error-message wr)))
            (progn
              (princ "\rQTYBASE: saving workbook...                              ")
              (setq okx (QTB:ToXlsx xmlpath xlsxpath))
              (if okx (vl-file-delete xmlpath))
              (princ (strcat "\n\nQTYBASE - " scope ", " (itoa n) " objects, "
                             (itoa (length lays)) " layers"))
              (foreach tb tabs
                (princ (strcat "\n  " (nth 0 tb) ": " (itoa (length (nth 3 tb))) " rows"))
              )
              (if (> nerr 0)
                (princ (strcat "\n  Not readable, not counted: " (itoa nerr) " object(s)."))
              )
              (if okx
                (princ (strcat "\nWorkbook: " xlsxpath))
                (progn
                  (princ (strcat "\nWorkbook: " xmlpath))
                  (princ "\n  Excel did not convert it to .xlsx; the .xml opens in Excel with the same tabs and formatting.")
                )
              )
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun c:QTYBASE ( / pre dflt kw ss scope ts dname pick)

  (setq pre (ssget "_I"))
  (setq dflt (if pre "Select" "All"))
  (initget "All Select")
  (setq kw (getkword (strcat "\nQTYBASE scope [All/Select] <" dflt ">: ")))
  (if (null kw) (setq kw dflt))
  (if (= kw "Select")
    (progn
      (setq scope "Selection")
      (if pre
        (progn
          (setq ss pre)
          (princ (strcat "\nUsing " (itoa (sslength ss)) " preselected objects."))
        )
        (progn
          (princ "\nSelect objects for the quantity base: ")
          (setq ss (ssget))
        )
      )
    )
    (progn
      (setq scope "All model space")
      (setq ss (ssget "_X" (list (cons 410 "Model"))))
    )
  )
  (if (null ss)
    (princ "\nQTYBASE: nothing to read.")
    (progn

      (setq ts (menucmd "M=$(edtime,$(getvar,date),YYYYMODD-HHMMSS)"))
      (setq dname
        (strcat (getvar "DWGPREFIX") (vl-filename-base (getvar "DWGNAME"))
                "-QTYBASE-" ts)
      )
      (setq pick (getfiled "QTYBASE - save the quantity base workbook" dname "xlsx" 1))
      (if (null pick)
        (princ "\nQTYBASE: cancelled - no file written.")
        (QTB:Run ss scope pick ts)
      )
    )
  )
  (princ)
)

(princ "\nQTYBASE loaded. Type QTYBASE to run it.")
(princ)
