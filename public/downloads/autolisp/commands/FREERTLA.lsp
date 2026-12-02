;;; FREERTLA.lsp
;;;
;;; Same as RTLA with overlap suppression turned off: every qualifying
;;; arc is labeled.
;;;
;;; Use it: Same as RTLA when every curve must be labeled even where
;;; labels crowd.
;;;
;;; Command: FREERTLA   Aliases: FRTLA
;;; From the EASYANNO suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *RTGLA-HARD-FLOOR*   2.0)

(setq *RTGLA-MIN-RADIUS*   2.0)

(setq *RTGLA-MAX-RADIUS*   1500.0)

(setq *RTGLA-OMIT-RADII*   nil)

(setq *RTGLA-MIN-LENGTH*   10.0)

(setq *RTGLA-NEAR-DIST*    25.0)

(setq *RTGLA-OVERLAP-DIST* 2.0)

(setq *RTGLA-TEXT-HT*      3.5)

(setq *RTGLA-TEXT-STYLE*   (getvar "TEXTSTYLE"))

(setq *RTGLA-OFFSET-DIST*     0.5)

(setq *RTGLA-PLACEMODE*       "Auto")

(setq *RTGLA-AUTO-LEN-THRESH* 20.0)

(setq *RTGLA-AUTO-RAD-THRESH* 30.0)

(setq *RTGLA-AUTO-LOGIC*      "OR")

(setq *RTGLA-LARGE-R-THRESH*  200.0)

(setq *RTGLA-PLACED* '())

(setq *RTGLA-NOSUPPRESS* nil)

(defun _RTGLA:readable (a)
  (while (>  a    pi)  (setq a (- a (* 2.0 pi))))
  (while (< a (- pi))  (setq a (+ a (* 2.0 pi))))
  (if (> (abs a) (* 0.5 pi))
    (setq a (+ a (if (> a 0) (- pi) pi))))
  a
)

(defun _RTGLA:o2w (pt norm) (trans pt norm 0))

(defun _RTGLA:arc_info (x0 y0 x1 y1 bulge / dx dy d theta r cx cy sa ma tang)
  (setq dx    (- x1 x0)
        dy    (- y1 y0)
        d     (sqrt (+ (* dx dx) (* dy dy)))
        theta (* 2.0 (atan (abs bulge)))
        r     (/ d (* 2.0 (sin theta)))
        cx    (+ (* 0.5 (+ x0 x1)) (* r (cos theta) (if (> bulge 0) (/ (- dy) d) (/ dy d))))
        cy    (+ (* 0.5 (+ y0 y1)) (* r (cos theta) (if (> bulge 0) (/ dx d) (/ (- dx) d))))
        sa    (atan (- y0 cy) (- x0 cx))
        ma    (if (> bulge 0) (+ sa theta) (- sa theta))
        tang  (if (> bulge 0) (+ ma (* 0.5 pi)) (- ma (* 0.5 pi))))
  (while (>  tang    pi) (setq tang (- tang (* 2.0 pi))))
  (while (< tang (- pi)) (setq tang (+ tang (* 2.0 pi))))
  (list (list (+ cx (* r (cos ma))) (+ cy (* r (sin ma))) 0.0) tang r cx cy)
)

(defun _RTGLA:verts (ed / vlist x y)
  (setq vlist '())
  (foreach grp ed
    (cond
      ((= (car grp) 10)
       (setq x (cadr grp) y (caddr grp))
       (setq vlist (append vlist (list (list x y 0.0)))))
      ((= (car grp) 42)
       (setq vlist
         (append (reverse (cdr (reverse vlist)))
                 (list (list (car (last vlist)) (cadr (last vlist)) (cdr grp))))))
    )
  )
  vlist
)

(defun _RTGLA:justify (tang-ocs ox oy wang-raw wang-read / dot flipped)
  (setq dot     (+ (* ox (- (sin tang-ocs))) (* oy (cos tang-ocs)))
        flipped (> (abs (- (abs wang-raw) (abs wang-read))) 0.001))
  (if flipped (setq dot (- dot)))
  (if (> dot 0) 8 2)
)

(defun _RTGLA:rround (r)
  (if (> r 100.0)
    (* 5.0 (fix (+ (/ r 5.0) 0.5)))
    (fix (+ r 0.5))
  )
)

(defun _RTGLA:omitted (rr / hit)
  (setq hit nil)
  (foreach v *RTGLA-OMIT-RADII*
    (if (= (fix (+ v 0.5)) (fix (+ rr 0.5))) (setq hit T)))
  hit
)

(defun _RTGLA:keep (r arclen / rr)
  (setq rr (_RTGLA:rround r))
  (and (>  r *RTGLA-HARD-FLOOR*)
       (or (null *RTGLA-MIN-RADIUS*) (>= r *RTGLA-MIN-RADIUS*))
       (or (null *RTGLA-MAX-RADIUS*) (<= r *RTGLA-MAX-RADIUS*))
       (>= arclen *RTGLA-MIN-LENGTH*)
       (not (_RTGLA:omitted rr)))
)

(defun _RTGLA:resolve_mode (r arclen / lenhit radhit)
  (cond
    ((> r *RTGLA-LARGE-R-THRESH*) "Offset")
    ((= *RTGLA-PLACEMODE* "OnLine") "OnLine")
    ((= *RTGLA-PLACEMODE* "Offset") "Offset")
    (T
     (setq lenhit (< arclen *RTGLA-AUTO-LEN-THRESH*)
           radhit (< r      *RTGLA-AUTO-RAD-THRESH*))
     (if (if (= *RTGLA-AUTO-LOGIC* "OR")
           (or  lenhit radhit)
           (and lenhit radhit))
       "Offset"
       "OnLine"
     )
    )
  )
)

(defun _RTGLA:dup_check (wpt txt r / dist dx dy verdict p)
  (setq verdict nil)
  (if (not *RTGLA-NOSUPPRESS*)
    (foreach p *RTGLA-PLACED*
      (if (null verdict)
        (progn
          (setq dx   (- (car  p) (car  wpt))
                dy   (- (cadr p) (cadr wpt))
                dist (sqrt (+ (* dx dx) (* dy dy))))
          (cond
            ((and (= (caddr p) txt) (<= dist *RTGLA-NEAR-DIST*))
             (setq verdict (if (< r (nth 3 p)) (cons "replace" p) (list "keep-existing"))))
            ((<= dist *RTGLA-OVERLAP-DIST*)
             (setq verdict (if (< r (nth 3 p)) (cons "replace" p) (list "keep-existing"))))
          )
        )
      )
    )
  )
  verdict
)

(defun _RTGLA:mtext (ins txt ang jcode / refW en obj)
  (setq refW (* *RTGLA-TEXT-HT* 0.84 (strlen txt))
        en   (entmakex
               (list
                 (cons 0   "MTEXT")
                 (cons 100 "AcDbEntity")
                 (cons 8   (getvar "CLAYER"))
                 (cons 100 "AcDbMText")
                 (cons 10  ins)
                 (cons 40  *RTGLA-TEXT-HT*)
                 (cons 41  refW)
                 (cons 71  jcode)
                 (cons 50  ang)
                 (cons 7   *RTGLA-TEXT-STYLE*)
                 (cons 1   txt)
                 (cons 90  3)
                 (cons 45  1.0))))
  (if en
    (progn
      (setq obj (vlax-ename->vla-object en))
      (vla-put-BackgroundFill obj :vlax-true)))
  en
)

(defun _RTGLA:record (wpt txt r en)
  (setq *RTGLA-PLACED* (cons (list (car wpt) (cadr wpt) txt r en) *RTGLA-PLACED*))
)

(defun _RTGLA:unrecord (en)
  (setq *RTGLA-PLACED*
    (vl-remove-if (function (lambda (p) (equal (nth 4 p) en))) *RTGLA-PLACED*))
)

(defun _RTGLA:do_arc (ent ucsT
                      / ed norm r cx cy sa ea arclen ma mx my ox oy oxu oyu
                        tang-ocs wang-raw wang-read wpt jcode rr rstr effmode
                        verdict en)
  (setq ed   (entget ent)
        norm (cdr (assoc 210 ed)))
  (if (null norm) (setq norm '(0.0 0.0 1.0)))
  (setq r  (cdr (assoc 40 ed))
        cx (cadr  (assoc 10 ed))
        cy (caddr (assoc 10 ed))
        sa (cdr (assoc 50 ed))
        ea (cdr (assoc 51 ed)))
  (if (< ea sa) (setq ea (+ ea (* 2.0 pi))))
  (setq arclen (* r (- ea sa)))
  (if (not (_RTGLA:keep r arclen))
    (progn (princ (strcat "\n  Skipped ARC  R=" (rtos r 2 0) "'")) nil)
    (progn
      (setq ma        (/ (+ sa ea) 2.0)
            mx        (+ cx (* r (cos ma)))
            my        (+ cy (* r (sin ma)))
            oxu       (/ (- mx cx) r)
            oyu       (/ (- my cy) r)
            ox        (if (> r *RTGLA-LARGE-R-THRESH*) (- oxu) oxu)
            oy        (if (> r *RTGLA-LARGE-R-THRESH*) (- oyu) oyu)
            tang-ocs  (+ ma (* 0.5 pi))
            wang-raw  (- tang-ocs ucsT)
            wang-read (_RTGLA:readable wang-raw)
            rr        (_RTGLA:rround r)
            rstr      (strcat "R=" (rtos rr 2 0) "'")
            effmode   (_RTGLA:resolve_mode r arclen))
      (if (= effmode "OnLine")
        (setq wpt   (_RTGLA:o2w (list mx my 0.0) norm)
              jcode 5)
        (setq wpt   (_RTGLA:o2w (list (+ mx (* *RTGLA-OFFSET-DIST* ox))
                                      (+ my (* *RTGLA-OFFSET-DIST* oy))
                                      0.0) norm)
              jcode (_RTGLA:justify tang-ocs ox oy wang-raw wang-read)))
      (setq verdict (_RTGLA:dup_check wpt rstr r))
      (cond
        ((and verdict (= (car verdict) "replace"))
         (entdel (nth 4 (cdr verdict)))
         (_RTGLA:unrecord (nth 4 (cdr verdict)))
         (princ (strcat "\n  Replaced larger duplicate  " rstr))
         (setq en (_RTGLA:mtext wpt rstr wang-read jcode))
         (_RTGLA:record wpt rstr r en)
         T)
        (verdict
         (princ (strcat "\n  Duplicate skipped  " rstr)) nil)
        (T
         (princ (strcat "\n  Labeled ARC  " rstr))
         (setq en (_RTGLA:mtext wpt rstr wang-read jcode))
         (_RTGLA:record wpt rstr r en)
         T))
    )
  )
)

(defun _RTGLA:do_pline (ent ucsT
                        / ed norm vlist numV closed segs idx
                          pt0 pt1 x0 y0 b0 x1 y1
                          info r arclen mPt cx cy ox oy oxu oyu tang-ocs
                          wang-raw wang-read wPt jcode rr rstr placed effmode
                          verdict en)
  (setq ed   (entget ent)
        norm (cdr (assoc 210 ed)))
  (if (null norm) (setq norm '(0.0 0.0 1.0)))
  (setq vlist  (_RTGLA:verts ed)
        numV   (length vlist)
        closed (= (logand (cdr (assoc 70 ed)) 1) 1)
        placed 0
        segs   '()
        idx    0)
  (while (< idx (1- numV))
    (setq segs (append segs (list (list (nth idx vlist) (nth (1+ idx) vlist))))
          idx  (1+ idx)))
  (if closed
    (setq segs (append segs (list (list (last vlist) (nth 0 vlist))))))

  (foreach seg segs
    (setq pt0 (car seg)  pt1 (cadr seg)
          x0 (car pt0)  y0 (cadr pt0)  b0 (caddr pt0)
          x1 (car pt1)  y1 (cadr pt1))
    (if (/= (fix (* b0 1e6)) 0)
      (progn
        (setq info   (_RTGLA:arc_info x0 y0 x1 y1 b0)
              r      (nth 2 info)
              arclen (* r 4.0 (atan (abs b0))))
        (if (not (_RTGLA:keep r arclen))
          (princ (strcat "\n  Skipped segment  R=" (rtos r 2 0) "'"))
          (progn
            (setq mPt       (nth 0 info)
                  tang-ocs  (nth 1 info)
                  cx        (nth 3 info)
                  cy        (nth 4 info)
                  oxu       (/ (- (car  mPt) cx) r)
                  oyu       (/ (- (cadr mPt) cy) r)
                  ox        (if (> r *RTGLA-LARGE-R-THRESH*) (- oxu) oxu)
                  oy        (if (> r *RTGLA-LARGE-R-THRESH*) (- oyu) oyu)
                  wang-raw  (- tang-ocs ucsT)
                  wang-read (_RTGLA:readable wang-raw)
                  rr        (_RTGLA:rround r)
                  rstr      (strcat "R=" (rtos rr 2 0) "'")
                  effmode   (_RTGLA:resolve_mode r arclen))
            (if (= effmode "OnLine")
              (setq wPt   (_RTGLA:o2w (list (car mPt) (cadr mPt) 0.0) norm)
                    jcode 5)
              (setq wPt   (_RTGLA:o2w (list (+ (car  mPt) (* *RTGLA-OFFSET-DIST* ox))
                                            (+ (cadr mPt) (* *RTGLA-OFFSET-DIST* oy))
                                            0.0) norm)
                    jcode (_RTGLA:justify tang-ocs ox oy wang-raw wang-read)))
            (setq verdict (_RTGLA:dup_check wPt rstr r))
            (cond
              ((and verdict (= (car verdict) "replace"))
               (entdel (nth 4 (cdr verdict)))
               (_RTGLA:unrecord (nth 4 (cdr verdict)))
               (princ (strcat "\n  Replaced larger duplicate  " rstr))
               (setq en (_RTGLA:mtext wPt rstr wang-read jcode))
               (_RTGLA:record wPt rstr r en)
               (setq placed (1+ placed)))
              (verdict
               (princ (strcat "\n  Duplicate skipped  " rstr)))
              (T
               (princ (strcat "\n  Labeled segment  " rstr))
               (setq en (_RTGLA:mtext wPt rstr wang-read jcode))
               (_RTGLA:record wPt rstr r en)
               (setq placed (1+ placed))))
          )
        )
      )
    )
  )
  placed
)

(defun _RTGLA:omitstr ( / s)
  (setq s "")
  (foreach v *RTGLA-OMIT-RADII*
    (setq s (strcat s (if (= s "") "" ",") (rtos v 2 0))))
  s
)

(defun _RTGLA:boundsstr ( / )
  (strcat "[" (rtos *RTGLA-HARD-FLOOR* 2 0)
          (if *RTGLA-MIN-RADIUS* (strcat "/" (rtos *RTGLA-MIN-RADIUS* 2 0)) "")
          ", " (if *RTGLA-MAX-RADIUS* (rtos *RTGLA-MAX-RADIUS* 2 0) "NONE") "]")
)

(defun _RTGLA:autostr ( / )
  (strcat "LEN<" (rtos *RTGLA-AUTO-LEN-THRESH* 2 0) "' " *RTGLA-AUTO-LOGIC*
          " R<" (rtos *RTGLA-AUTO-RAD-THRESH* 2 0) "'")
)

(defun _RTGLA:parselist (str / parts cur out ch)
  (setq out '() cur "" parts '())
  (setq str (strcat str ","))
  (setq ch 1)
  (while (<= ch (strlen str))
    (setq parts (cons (substr str ch 1) parts))
    (setq ch (1+ ch)))
  (setq parts (reverse parts))
  (foreach c parts
    (if (= c ",")
      (progn
        (if (/= cur "") (setq out (cons (atof cur) out)))
        (setq cur ""))
      (setq cur (strcat cur c))))
  (reverse out)
)

(defun _RTGLA:menu-bounds ( / done pick instr)
  (setq done nil)
  (while (not done)
    (princ "\n\n==== RADIUS BOUNDS ====")
    (princ (strcat "\n  1. Min radius ......... "
                   (if *RTGLA-MIN-RADIUS* (strcat (rtos *RTGLA-MIN-RADIUS* 2 0) "'") "none")))
    (princ (strcat "\n  2. Max radius ......... "
                   (if *RTGLA-MAX-RADIUS* (strcat (rtos *RTGLA-MAX-RADIUS* 2 0) "'") "none")))
    (princ (strcat "\n  3. Omit set ........... {" (_RTGLA:omitstr) "}"))
    (princ (strcat "\n  4. Large-radius flip .. above " (rtos *RTGLA-LARGE-R-THRESH* 2 0)
                   "', offset toward center"))
    (princ (strcat "\n  (fixed floor: " (rtos *RTGLA-HARD-FLOOR* 2 0) "')"))
    (princ "\n  0. Back")
    (initget "1 2 3 4 0")
    (setq pick (getkword "\nSelect [1/2/3/4/0] <0>: "))
    (cond
      ((= pick "1")
       (initget 4)
       (setq instr (getdist (strcat "\nMin radius, blank=unchanged, 0=clear <"
                                    (if *RTGLA-MIN-RADIUS* (rtos *RTGLA-MIN-RADIUS* 2 0) "none")
                                    ">: ")))
       (cond
         ((null instr) nil)
         ((= instr 0.0) (setq *RTGLA-MIN-RADIUS* nil))
         (T (setq *RTGLA-MIN-RADIUS* instr))
       )
      )
      ((= pick "2")
       (initget 4)
       (setq instr (getdist (strcat "\nMax radius, blank=unchanged, 0=clear <"
                                    (if *RTGLA-MAX-RADIUS* (rtos *RTGLA-MAX-RADIUS* 2 0) "none")
                                    ">: ")))
       (cond
         ((null instr) nil)
         ((= instr 0.0) (setq *RTGLA-MAX-RADIUS* nil))
         (T (setq *RTGLA-MAX-RADIUS* instr))
       )
      )
      ((= pick "3")
       (initget 1)
       (setq instr (getstring T (strcat "\nOmit set, comma-separated <"
                                        (_RTGLA:omitstr) ">: ")))
       (setq *RTGLA-OMIT-RADII* (_RTGLA:parselist instr))
      )
      ((= pick "4")
       (initget 6)
       (setq instr (getdist (strcat "\nLarge-radius flip threshold <"
                                    (rtos *RTGLA-LARGE-R-THRESH* 2 0) "'>: ")))
       (if instr (setq *RTGLA-LARGE-R-THRESH* instr))
      )
      ((or (null pick) (= pick "0")) (setq done T))
    )
  )
)

(defun _RTGLA:menu-autologic ( / done pick instr kw)
  (setq done nil)
  (while (not done)
    (princ "\n\n==== AUTO MODE LOGIC ====")
    (princ (strcat "\n  1. Length threshold ... " (rtos *RTGLA-AUTO-LEN-THRESH* 2 0) "'"))
    (princ (strcat "\n  2. Radius threshold ... " (rtos *RTGLA-AUTO-RAD-THRESH* 2 0) "'"))
    (princ (strcat "\n  3. Combine with ....... " *RTGLA-AUTO-LOGIC*))
    (princ (strcat "\n  Rule: offset if " (_RTGLA:autostr)))
    (princ "\n  0. Back")
    (initget "1 2 3 0")
    (setq pick (getkword "\nSelect [1/2/3/0] <0>: "))
    (cond
      ((= pick "1")
       (initget 6)
       (setq instr (getdist (strcat "\nLength threshold <"
                                    (rtos *RTGLA-AUTO-LEN-THRESH* 2 0) "'>: ")))
       (if instr (setq *RTGLA-AUTO-LEN-THRESH* instr))
      )
      ((= pick "2")
       (initget 6)
       (setq instr (getdist (strcat "\nRadius threshold <"
                                    (rtos *RTGLA-AUTO-RAD-THRESH* 2 0) "'>: ")))
       (if instr (setq *RTGLA-AUTO-RAD-THRESH* instr))
      )
      ((= pick "3")
       (initget "AND OR")
       (setq kw (getkword (strcat "\nCombine with [AND/OR] <"
                                  *RTGLA-AUTO-LOGIC* ">: ")))
       (if kw (setq *RTGLA-AUTO-LOGIC* kw))
      )
      ((or (null pick) (= pick "0")) (setq done T))
    )
  )
)

(defun _RTGLA:menu-placement ( / done pick kw instr)
  (setq done nil)
  (while (not done)
    (princ "\n\n==== PLACEMENT MODE ====")
    (princ (strcat "\n  1. Mode ................ " (strcase *RTGLA-PLACEMODE*)))
    (princ (strcat "\n  2. Min arc length ...... " (rtos *RTGLA-MIN-LENGTH* 2 0) "'"))
    (if (= *RTGLA-PLACEMODE* "Auto")
      (princ (strcat "\n  3. Auto mode logic >> .. offset if " (_RTGLA:autostr)))
    )
    (princ "\n  0. Back")
    (if (= *RTGLA-PLACEMODE* "Auto")
      (initget "1 2 3 0")
      (initget "1 2 0")
    )
    (setq pick (getkword (strcat "\nSelect [1/2" (if (= *RTGLA-PLACEMODE* "Auto") "/3" "") "/0] <0>: ")))
    (cond
      ((= pick "1")
       (initget "Auto OnLine Offset")
       (setq kw (getkword (strcat "\nMode [Auto/OnLine/Offset] <"
                                  *RTGLA-PLACEMODE* ">: ")))
       (if kw (setq *RTGLA-PLACEMODE* kw))
      )
      ((= pick "2")
       (initget 6)
       (setq instr (getdist (strcat "\nMin arc length <"
                                    (rtos *RTGLA-MIN-LENGTH* 2 0) "'>: ")))
       (if instr (setq *RTGLA-MIN-LENGTH* instr))
      )
      ((and (= pick "3") (= *RTGLA-PLACEMODE* "Auto"))
       (_RTGLA:menu-autologic)
      )
      ((or (null pick) (= pick "0")) (setq done T))
    )
  )
)

(defun _RTGLA:menu-main ( / done pick)
  (setq done nil)
  (while (not done)
    (princ "\n\n==== RTLA SETTINGS ====")
    (princ (strcat "\n  1. Radius bounds >> .... " (_RTGLA:boundsstr)
                   "  omit {" (_RTGLA:omitstr) "}"))
    (princ (strcat "\n  2. Placement mode >> ... " (strcase *RTGLA-PLACEMODE*)
                   (if (= *RTGLA-PLACEMODE* "Auto")
                     (strcat "  (" (_RTGLA:autostr) ")")
                     "")))
    (princ "\n  0. Done")
    (initget "1 2 0")
    (setq pick (getkword "\nSelect [1/2/0] <0>: "))
    (cond
      ((= pick "1") (_RTGLA:menu-bounds))
      ((= pick "2") (_RTGLA:menu-placement))
      ((or (null pick) (= pick "0")) (setq done T))
    )
  )
)

(defun c:FREERTLA ( / *error* p ss n i ent etype ucsXv ucsT labeled skipped pcount)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*")))
      (princ (strcat "\nFREERTLA error: " msg)))
    (princ))
  (setq *RTGLA-PLACED*     '())
  (setq *RTGLA-NOSUPPRESS* T)

  (initget "Options")
  (setq p (getpoint (strcat "\nSelect arcs/polylines to label -- NO SUPPRESSION"
                            "  [Options]:  omit=" (_RTGLA:omitstr)
                            "  R=" (_RTGLA:boundsstr)
                            "  mode=" *RTGLA-PLACEMODE*
                            "  <select>: ")))
  (if (and p (= (type p) 'STR) (= (strcase p) "OPTIONS"))
    (_RTGLA:menu-main)
  )

  (princ (strcat "\nFREERTLA: select arcs and/or polylines to label. NO duplicate/overlap suppression."
                 "\n  Radius bounds: " (_RTGLA:boundsstr)
                 "  omit {" (_RTGLA:omitstr) "}"
                 "\n  Min arc length: " (rtos *RTGLA-MIN-LENGTH* 2 0) "'"
                 "\n  Mode: " *RTGLA-PLACEMODE*
                 (if (= *RTGLA-PLACEMODE* "Auto")
                   (strcat "  (offset if " (_RTGLA:autostr) ", else on-line)")
                   "")))
  (setq ss (ssget '((0 . "ARC,LWPOLYLINE"))))
  (if (null ss)
    (princ "\nFREERTLA: nothing selected.")
    (progn
      (setq ucsXv   (getvar "UCSXDIR")
            ucsT    (atan (cadr ucsXv) (car ucsXv))
            n       (sslength ss)
            labeled 0
            skipped 0
            i       0)
      (while (< i n)
        (setq ent   (ssname ss i)
              etype (cdr (assoc 0 (entget ent))))
        (cond
          ((= etype "ARC")
           (if (_RTGLA:do_arc ent ucsT)
             (setq labeled (1+ labeled))
             (setq skipped (1+ skipped))))
          ((= etype "LWPOLYLINE")
           (setq pcount  (_RTGLA:do_pline ent ucsT)
                 labeled (+ labeled pcount)))
        )
        (setq i (1+ i)))
      (princ (strcat "\nFREERTLA done."
                     "  Labels placed: "     (itoa labeled)
                     "  Skipped: "           (itoa skipped)))
    )
  )
  (setq *RTGLA-NOSUPPRESS* nil)
  (princ)
)

(defun c:FRTLA () (c:FREERTLA))

(princ "\nFREERTLA loaded. Type FREERTLA to run it.")
(princ)
