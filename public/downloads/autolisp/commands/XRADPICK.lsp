;;; XRADPICK.lsp
;;;
;;; Like RADPICK, for an arc nested in a block or xref. Also works on
;;; top-level arcs.
;;;
;;; Use it: Label a curve that lives in an xref base map without
;;; binding it.
;;;
;;; Command: XRADPICK
;;; Settings: RADCFG (included in this file)
;;; From the EASYANNO suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *RTG-MAX-RADIUS* nil)

(setq *RTG-OMIT-RADII* nil)

(setq *RTG-TEXT-HT*    (getvar "TEXTSIZE"))

(setq *RTG-TEXT-STYLE* nil)

(setq *RTG-OFFSET-DIST* 0.5)

(setq *RTG-PLACEMODE*  "Auto")

(setq *RTG-AUTO-LEN-THRESH* 20.0)

(setq *RTG-AUTO-RAD-THRESH* 30.0)

(setq *RTG-AUTO-LOGIC* "OR")

(setq *RTG-LARGE-R-THRESH* 200.0)

(setq *RADCFG-TABLE*
  (list
    '(*RTG-MIN-RADIUS*        3.0   "Min radius (skip <)")
    '(*RTG-MIN-LENGTH*        0.1   "Min arc segment length")
    '(*RTG-OFFSET-DIST*       0.5   "Offset distance (used when Offset-style)")
    '(*RTG-AUTO-LEN-THRESH*  20.0   "Auto: offset if segment length <")
    '(*RTG-AUTO-RAD-THRESH*  30.0   "Auto: offset if radius <")
    '(*RTG-LARGE-R-THRESH*  200.0   "Large-radius flip threshold (offset toward center above)")
  )
)

(setq *RTG-MIN-RADIUS* 3.0)

(setq *RTG-MIN-LENGTH* 0.1)

(defun _RTG:readable (a)
  (while (>  a    pi)  (setq a (- a (* 2.0 pi))))
  (while (< a (- pi))  (setq a (+ a (* 2.0 pi))))
  (if (> (abs a) (* 0.5 pi))
    (setq a (+ a (if (> a 0) (- pi) pi))))
  a
)

(defun _RTG:o2w (pt norm) (trans pt norm 0))

(defun _RTG:arc_info (x0 y0 x1 y1 bulge / dx dy d theta r cx cy sa ma tang)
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

(defun _RTG:verts (ed / vlist x y)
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

(defun _RTG:omitstr ( / s)
  (setq s "")
  (foreach v *RTG-OMIT-RADII*
    (setq s (strcat s (if (= s "") "" ",") (rtos v 2 0))))
  s
)

(defun _RTG:parselist (str / parts cur out ch)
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

(defun _RTG:rround (r)
  (if (> r 100.0)
    (* 5.0 (fix (+ (/ r 5.0) 0.5)))
    (fix (+ r 0.5))
  )
)

(defun _RTG:resolve_mode (r arclen / lenhit radhit)
  (cond
    ((> r *RTG-LARGE-R-THRESH*) "Offset")
    ((= *RTG-PLACEMODE* "OnLine") "OnLine")
    ((= *RTG-PLACEMODE* "Offset") "Offset")
    (T
     (setq lenhit (< arclen *RTG-AUTO-LEN-THRESH*)
           radhit (< r      *RTG-AUTO-RAD-THRESH*))
     (if (if (= *RTG-AUTO-LOGIC* "OR")
           (or  lenhit radhit)
           (and lenhit radhit))
       "Offset"
       "OnLine"
     )
    )
  )
)

(defun _RTG:mtext (ins txt ang jcode / en obj)
  (setq en (entmakex
             (list (cons 0   "MTEXT")
                   (cons 100 "AcDbEntity")
                   (cons 8   (getvar "CLAYER"))
                   (cons 100 "AcDbMText")
                   (cons 10  ins)
                   (cons 40  *RTG-TEXT-HT*)
                   (cons 41  0.0)
                   (cons 71  jcode)
                   (cons 50  ang)
                   (cons 7   (if *RTG-TEXT-STYLE* *RTG-TEXT-STYLE* (getvar "TEXTSTYLE")))
                   (cons 1   txt)
                   (cons 90  3)
                   (cons 45  1.0))))
  (if en
    (progn
      (setq obj (vlax-ename->vla-object en))
      (vla-put-BackgroundFill obj :vlax-true)))
  en
)

(defun _RTG:place_direct (wpt rstr r wang-read jcode / en)
  (setq en (_RTG:mtext wpt rstr wang-read jcode))
  (princ (strcat "\n  Labeled  " rstr))
  T
)

(defun _RADCFG:show ( / i)
  (setq i 1)
  (princ "\n  -- RADTAG config --")
  (foreach row *RADCFG-TABLE*
    (princ (strcat "\n  " (itoa i) ". " (caddr row)
                   "  =  " (rtos (eval (car row)) 2 3)))
    (setq i (1+ i)))
  (princ (strcat "\n  " (itoa i) ". Max radius (skip >)  =  "
                 (if *RTG-MAX-RADIUS* (rtos *RTG-MAX-RADIUS* 2 0) "none")))
  (setq i (1+ i))
  (princ (strcat "\n  " (itoa i) ". Omit set  =  {" (_RTG:omitstr) "}"))
  (setq i (1+ i))
  (princ (strcat "\n  " (itoa i) ". Placement mode  =  " *RTG-PLACEMODE*
                 "  (Auto / OnLine / Offset)"))
  (setq i (1+ i))
  (princ (strcat "\n  " (itoa i) ". Auto combine logic  =  " *RTG-AUTO-LOGIC*
                 "  (AND / OR)"))
  (princ "\n  (0 = done,  -1 = reset all)")
)

(defun c:RADCFG ( / done pick n row cur new kw instr maxrow omitrow moderow logicrow)
  (setq done nil n (length *RADCFG-TABLE*)
        maxrow   (+ n 1)
        omitrow  (+ n 2)
        moderow  (+ n 3)
        logicrow (+ n 4))
  (while (not done)
    (_RADCFG:show)
    (setq pick (getint (strcat "\nEdit which [1-" (itoa logicrow)
                               ", -1=reset, 0=done]: ")))
    (cond
      ((or (null pick) (= pick 0)) (setq done T))
      ((= pick -1)
       (foreach row *RADCFG-TABLE* (set (car row) (cadr row)))
       (setq *RTG-MAX-RADIUS*  nil
             *RTG-OMIT-RADII*  nil
             *RTG-PLACEMODE*   "Auto"
             *RTG-AUTO-LOGIC*  "OR")
       (princ "\n  All values reset to defaults."))
      ((= pick maxrow)
       (initget 4)
       (setq instr (getdist (strcat "\n  Max radius, blank=unchanged, 0=clear to none <"
                                    (if *RTG-MAX-RADIUS* (rtos *RTG-MAX-RADIUS* 2 0) "none")
                                    ">: ")))
       (cond
         ((null instr) (princ "\n  Unchanged."))
         ((= instr 0.0) (setq *RTG-MAX-RADIUS* nil) (princ "\n  Cleared to none."))
         (T (setq *RTG-MAX-RADIUS* instr) (princ (strcat "\n  Set to " (rtos instr 2 0) ".")))
       ))
      ((= pick omitrow)
       (setq instr (getstring T (strcat "\n  Omit set, comma-separated <"
                                        (_RTG:omitstr) ">: ")))
       (setq *RTG-OMIT-RADII* (_RTG:parselist instr))
       (princ (strcat "\n  Set to {" (_RTG:omitstr) "}.")))
      ((= pick moderow)
       (initget "Auto OnLine Offset")
       (setq kw (getkword (strcat "\n  Placement mode [Auto/OnLine/Offset] <"
                                  *RTG-PLACEMODE* ">: ")))
       (if kw (setq *RTG-PLACEMODE* kw)))
      ((= pick logicrow)
       (initget "AND OR")
       (setq kw (getkword (strcat "\n  Auto combine logic [AND/OR] <"
                                  *RTG-AUTO-LOGIC* ">: ")))
       (if kw (setq *RTG-AUTO-LOGIC* kw)))
      ((and (>= pick 1) (<= pick n))
       (setq row (nth (1- pick) *RADCFG-TABLE*)
             cur (eval (car row))
             new (getreal (strcat "\n  " (caddr row)
                                  "  <" (rtos cur 2 3) ">: ")))
       (if new
         (progn (set (car row) new)
                (princ (strcat "\n  Set to " (rtos (eval (car row)) 2 3) ".")))
         (princ "\n  Unchanged.")))
      (T (princ "\n  Out of range."))
    )
  )
  (princ "\n  Config closed.")
  (princ)
)

(defun _XRTG:xform (mat pt / x y z r0 r1 r2)
  (setq x (car pt) y (cadr pt) z (caddr pt))
  (if (null z) (setq z 0.0))
  (setq r0 (nth 0 mat) r1 (nth 1 mat) r2 (nth 2 mat))
  (list
    (+ (* x (nth 0 r0)) (* y (nth 1 r0)) (* z (nth 2 r0)) (nth 3 r0))
    (+ (* x (nth 0 r1)) (* y (nth 1 r1)) (* z (nth 2 r1)) (nth 3 r1))
    (+ (* x (nth 0 r2)) (* y (nth 1 r2)) (* z (nth 2 r2)) (nth 3 r2))
  )
)

(defun _XRTG:topt (mat pt)
  (if mat (_XRTG:xform mat pt) pt)
)

(defun _XRTG:label (mx my tang-ocs cx cy r arclen norm mat ucsT placefn
                    / eps oxu oyu ox oy aLoc bLoc cLoc aW bW cW
                      scale rW arclenW tang-wcs wang-raw wang-read
                      rstr effmode wpt jcode dot flipped)
  (setq eps 1.0)
  (setq oxu (/ (- mx cx) r)
        oyu (/ (- my cy) r))
  (setq aLoc (_RTG:o2w (list mx my 0.0) norm)
        bLoc (_RTG:o2w (list (+ mx (* eps (cos tang-ocs)))
                             (+ my (* eps (sin tang-ocs))) 0.0) norm))
  (setq aW (_XRTG:topt mat aLoc)
        bW (_XRTG:topt mat bLoc))
  (setq scale (/ (distance aW bW) eps))
  (if (< scale 1e-6) (setq scale 1.0))
  (setq rW      (* r scale)
        arclenW (* arclen scale))

  (setq ox (if (> rW *RTG-LARGE-R-THRESH*) (- oxu) oxu)
        oy (if (> rW *RTG-LARGE-R-THRESH*) (- oyu) oyu))
  (setq cLoc (_RTG:o2w (list (+ mx (* *RTG-OFFSET-DIST* ox))
                             (+ my (* *RTG-OFFSET-DIST* oy)) 0.0) norm))
  (setq cW (_XRTG:topt mat cLoc))
  (setq tang-wcs  (atan (- (cadr bW) (cadr aW)) (- (car bW) (car aW)))
        wang-raw  (- tang-wcs ucsT)
        wang-read (_RTG:readable wang-raw)
        rstr      (strcat "R=" (rtos (_RTG:rround rW) 2 0) "'")
        effmode   (_RTG:resolve_mode rW arclenW))
  (if (= effmode "OnLine")
    (setq wpt aW jcode 5)
    (progn
      (setq dot     (+ (* (- (car cW) (car aW)) (- (sin tang-wcs)))
                       (* (- (cadr cW) (cadr aW)) (cos tang-wcs)))
            flipped (> (abs (- (abs wang-raw) (abs wang-read))) 0.001))
      (if flipped (setq dot (- dot)))
      (setq wpt cW jcode (if (> dot 0) 8 2))
    )
  )
  (apply placefn (list wpt rstr rW wang-read jcode))
)

(defun _XRTG:do_arc_xr (ent mat ucsT placefn
                        / ed norm r cx cy sa ea arclen ma mx my)
  (setq ed   (entget ent)
        norm (cdr (assoc 210 ed)))
  (if (null norm) (setq norm '(0.0 0.0 1.0)))
  (setq r  (cdr (assoc 40 ed))
        cx (cadr  (assoc 10 ed))
        cy (caddr (assoc 10 ed))
        sa (cdr (assoc 50 ed))
        ea (cdr (assoc 51 ed)))
  (if (< ea sa) (setq ea (+ ea (* 2.0 pi))))
  (setq arclen (* r (- ea sa))
        ma     (/ (+ sa ea) 2.0)
        mx     (+ cx (* r (cos ma)))
        my     (+ cy (* r (sin ma))))
  (_XRTG:label mx my (+ ma (* 0.5 pi)) cx cy r arclen norm mat ucsT placefn)
)

(defun _XRTG:nearest_arcseg_xr (ed pickpt norm mat
                                / vlist numV closed idx best bestd
                                  p0 p1 x0 y0 x1 y1 b info mLoc mW d)
  (setq vlist  (_RTG:verts ed)
        numV   (length vlist)
        closed (= (logand (cdr (assoc 70 ed)) 1) 1)
        idx 0 best nil bestd nil)
  (while (< idx numV)
    (if (or (< (1+ idx) numV) closed)
      (progn
        (setq p0 (nth idx vlist)
              p1 (nth (if (< (1+ idx) numV) (1+ idx) 0) vlist)
              x0 (car p0) y0 (cadr p0) b (caddr p0)
              x1 (car p1) y1 (cadr p1))
        (if (/= (fix (* b 1e6)) 0)
          (progn
            (setq info (_RTG:arc_info x0 y0 x1 y1 b)
                  mLoc (_RTG:o2w (nth 0 info) norm))
            (setq mW (_XRTG:topt mat mLoc))
            (setq d (distance mW pickpt))
            (if (or (null bestd) (< d bestd)) (setq bestd d best idx))
          )
        )
      )
    )
    (setq idx (1+ idx)))
  best
)

(defun _XRTG:do_pline_seg_xr (ent mat ucsT idx placefn
                              / ed norm vlist p0 p1 x0 y0 b0 x1 y1
                                info mPt tang-ocs r cx cy arclen)
  (setq ed   (entget ent)
        norm (cdr (assoc 210 ed)))
  (if (null norm) (setq norm '(0.0 0.0 1.0)))
  (setq vlist (_RTG:verts ed)
        p0 (nth idx vlist)
        p1 (nth (if (< (1+ idx) (length vlist)) (1+ idx) 0) vlist)
        x0 (car p0) y0 (cadr p0) b0 (caddr p0)
        x1 (car p1) y1 (cadr p1))
  (setq info     (_RTG:arc_info x0 y0 x1 y1 b0)
        mPt      (nth 0 info)
        tang-ocs (nth 1 info)
        r        (nth 2 info)
        cx       (nth 3 info)
        cy       (nth 4 info)
        arclen   (* r 4.0 (atan (abs b0))))
  (_XRTG:label (car mPt) (cadr mPt) tang-ocs cx cy r arclen norm mat ucsT placefn)
)

(defun c:XRADPICK ( / *error* nsel ent ed etype norm ucsXv ucsT mat pickpt idx)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*")))
      (princ (strcat "\nXRADPICK error: " msg)))
    (princ))
  (setq ucsXv (getvar "UCSXDIR")
        ucsT  (atan (cadr ucsXv) (car ucsXv)))
  (initget "Settings")
  (setq nsel (nentsel "\nXRADPICK: pick an arc or polyline arc segment (xref/block OK) [Settings]: "))
  (cond
    ((null nsel) (princ "\nXRADPICK: Nothing picked."))
    ((and (= (type nsel) 'STR) (= nsel "Settings")) (c:RADCFG))
    ((= (type nsel) 'STR)
     (princ (strcat "\nXRADPICK: unrecognized keyword '" nsel "'.")))
    (T
     (setq ent    (car nsel)
           pickpt (cadr nsel)
           mat    (if (> (length nsel) 2) (caddr nsel) nil))
     (setq ed    (entget ent)
           etype (cdr (assoc 0 ed))
           norm  (cdr (assoc 210 ed)))
     (if (null norm) (setq norm '(0.0 0.0 1.0)))
     (cond
       ((= etype "ARC")
        (_XRTG:do_arc_xr ent mat ucsT '_RTG:place_direct))
       ((= etype "LWPOLYLINE")
        (setq idx (_XRTG:nearest_arcseg_xr ed pickpt norm mat))
        (if (null idx)
          (princ "\n  No arc segment on that polyline.")
          (_XRTG:do_pline_seg_xr ent mat ucsT idx '_RTG:place_direct)))
       (T (princ "\n  Not an arc or polyline."))
     )
    )
  )
  (princ)
)

(princ "\nXRADPICK loaded. Type XRADPICK to run it.")
(princ)
