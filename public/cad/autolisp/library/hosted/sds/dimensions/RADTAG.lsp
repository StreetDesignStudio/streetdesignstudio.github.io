;;; RADTAG.lsp
;;;
;;; Labels the radius of every arc and polyline arc segment in a
;;; selection, with filters, placement modes and overlap control from
;;; RADCFG.
;;;
;;; Use it: Label every curve radius on a plan in one pass.
;;;
;;; Command: RADTAG
;;; Settings: RADCFG (included in this file)
;;; From the EASYANNO suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *RTG-MIN-RADIUS* 3.0)

(setq *RTG-MAX-RADIUS* nil)

(setq *RTG-MIN-LENGTH* 0.1)

(setq *RTG-OMIT-RADII* nil)

(setq *RTG-RELABEL-TOL* 2.0)

(setq *RTG-TEXT-HT*    (getvar "TEXTSIZE"))

(setq *RTG-FOOT-FAC*   0.9)

(setq *RTG-TEXT-STYLE* nil)

(setq *RTG-OFFSET-DIST* 0.5)

(setq *RTG-PLACEMODE*  "Auto")

(setq *RTG-AUTO-LEN-THRESH* 20.0)

(setq *RTG-AUTO-RAD-THRESH* 30.0)

(setq *RTG-AUTO-LOGIC* "OR")

(setq *RTG-LARGE-R-THRESH* 200.0)

(setq *RTG-PLACED* '())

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

(defun _RTG:justify (tang-ocs ox oy wang-raw wang-read / dot flipped)
  (setq dot     (+ (* ox (- (sin tang-ocs))) (* oy (cos tang-ocs)))
        flipped (> (abs (- (abs wang-raw) (abs wang-read))) 0.001))
  (if flipped (setq dot (- dot)))
  (if (> dot 0) 8 2)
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

(defun _RTG:footprint (txt)
  (* *RTG-TEXT-HT* *RTG-FOOT-FAC* (strlen txt))
)

(defun _RTG:omitted (rr / hit)
  (setq hit nil)
  (foreach v *RTG-OMIT-RADII*
    (if (= (fix (+ v 0.5)) (fix (+ rr 0.5))) (setq hit T)))
  hit
)

(defun _RTG:keep (r arclen / rr)
  (setq rr (_RTG:rround r))
  (and (>= r *RTG-MIN-RADIUS*)
       (or (null *RTG-MAX-RADIUS*) (<= r *RTG-MAX-RADIUS*))
       (>= arclen *RTG-MIN-LENGTH*)
       (not (_RTG:omitted rr)))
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

(defun _RTG:layer_visible (lname / ld flags color)
  (setq ld (tblsearch "LAYER" lname))
  (if (null ld)
    T
    (progn
      (setq flags (cdr (assoc 70 ld))
            color (cdr (assoc 62 ld)))
      (and (= (logand flags 1) 0)
           (or (null color) (>= color 0)))
    )
  )
)

(defun _RTG:cur_space ( / )
  (if (= (getvar "TILEMODE") 1) 0 1)
)

(defun _RTG:visible_mtext ( / ss n i en ed sp cur out)
  (setq ss  (ssget "_X" '((0 . "MTEXT")))
        cur (_RTG:cur_space)
        out '())
  (if ss
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq en (ssname ss i) ed (entget en)
              sp (cdr (assoc 67 ed)))
        (if (null sp) (setq sp 0))
        (if (and (= sp cur)
                 (_RTG:layer_visible (cdr (assoc 8 ed))))
          (setq out (cons en out)))
        (setq i (1+ i))
      )
    )
  )
  out
)

(defun _RTG:dist2 (ax ay wpt)
  (sqrt (+ (* (- ax (car wpt)) (- ax (car wpt)))
           (* (- ay (cadr wpt)) (- ay (cadr wpt)))))
)

(defun _RTG:blocked (wpt txt realr / fp dist ed ipt etxt verdict p)
  (setq fp      (_RTG:footprint txt)
        verdict nil)
  (foreach p *RTG-PLACED*
    (if (null verdict)
      (progn
        (setq dist (_RTG:dist2 (car p) (cadr p) wpt))
        (if (<= dist (+ fp (_RTG:footprint (caddr p))))
          (setq verdict
            (if (< realr (cadddr p))
              (cons "replace" p)
              (list "blocked"
                    (strcat "thisrun-overlap d=" (rtos dist 2 1)
                            " vs '" (caddr p) "'"))))
        )
      )
    )
  )
  (if (null verdict)
    (foreach en (_RTG:visible_mtext)
      (if (null verdict)
        (progn
          (setq ed   (entget en)
                etxt (cdr (assoc 1 ed))
                ipt  (cdr (assoc 10 ed))
                dist (_RTG:dist2 (car ipt) (cadr ipt) wpt))
          (cond
            ((and (= etxt txt) (<= dist *RTG-RELABEL-TOL*))
             (setq verdict (list "blocked" (strcat "already-labeled d=" (rtos dist 2 1)))))
          )
        )
      )
    )
  )
  verdict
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

(defun _RTG:record (wpt txt realr en)
  (setq *RTG-PLACED* (cons (list (car wpt) (cadr wpt) txt realr en) *RTG-PLACED*))
)

(defun _RTG:unrecord (en)
  (setq *RTG-PLACED*
    (vl-remove-if (function (lambda (p) (equal (nth 4 p) en))) *RTG-PLACED*))
)

(defun _RTG:place (wpt rstr r wang-read jcode / verdict en)
  (setq verdict (_RTG:blocked wpt rstr r))
  (cond
    ((and verdict (= (car verdict) "replace"))
     (entdel (nth 4 (cdr verdict)))
     (_RTG:unrecord (nth 4 (cdr verdict)))
     (princ (strcat "\n  Replaced larger duplicate  " rstr))
     (setq en (_RTG:mtext wpt rstr wang-read jcode))
     (_RTG:record wpt rstr r en)
     T)
    (verdict
     (princ (strcat "\n  Suppressed (" (cadr verdict) ")  " rstr)) nil)
    (T
     (setq en (_RTG:mtext wpt rstr wang-read jcode))
     (_RTG:record wpt rstr r en)
     (princ (strcat "\n  Labeled  " rstr))
     T)
  )
)

(defun _RTG:do_arc (ent ucsT placefn nofilter
                    / ed norm r cx cy sa ea arclen ma mx my ox oy oxu oyu
                      tang-ocs wang-raw wang-read wpt jcode rstr effmode)
  (setq ed   (entget ent)
        norm (cdr (assoc 210 ed)))
  (if (null norm) (setq norm '(0.0 0.0 1.0)))
  (if (null placefn) (setq placefn '_RTG:place))
  (setq r  (cdr (assoc 40 ed))
        cx (cadr  (assoc 10 ed))
        cy (caddr (assoc 10 ed))
        sa (cdr (assoc 50 ed))
        ea (cdr (assoc 51 ed)))
  (if (< ea sa) (setq ea (+ ea (* 2.0 pi))))
  (setq arclen (* r (- ea sa)))
  (if (and (not nofilter) (not (_RTG:keep r arclen)))
    (progn (princ (strcat "\n  Skipped ARC  R=" (rtos r 2 0) "'")) nil)
    (progn
      (setq ma        (/ (+ sa ea) 2.0)
            mx        (+ cx (* r (cos ma)))
            my        (+ cy (* r (sin ma)))
            oxu       (/ (- mx cx) r)
            oyu       (/ (- my cy) r)
            ox        (if (> r *RTG-LARGE-R-THRESH*) (- oxu) oxu)
            oy        (if (> r *RTG-LARGE-R-THRESH*) (- oyu) oyu)
            tang-ocs  (+ ma (* 0.5 pi))
            wang-raw  (- tang-ocs ucsT)
            wang-read (_RTG:readable wang-raw)
            rstr      (strcat "R=" (rtos (_RTG:rround r) 2 0) "'")
            effmode   (_RTG:resolve_mode r arclen))
      (if (= effmode "OnLine")
        (setq wpt   (_RTG:o2w (list mx my 0.0) norm)
              jcode 5)
        (setq wpt   (_RTG:o2w (list (+ mx (* *RTG-OFFSET-DIST* ox))
                                    (+ my (* *RTG-OFFSET-DIST* oy))
                                    0.0) norm)
              jcode (_RTG:justify tang-ocs ox oy wang-raw wang-read)))
      (apply placefn (list wpt rstr r wang-read jcode))
    )
  )
)

(defun _RTG:do_pline (ent ucsT
                      / ed norm vlist numV closed segs idx
                        pt0 pt1 x0 y0 b0 x1 y1
                        info r arclen mPt cx cy ox oy oxu oyu tang-ocs
                        wang-raw wang-read wPt jcode rstr placed effmode)
  (setq ed   (entget ent)
        norm (cdr (assoc 210 ed)))
  (if (null norm) (setq norm '(0.0 0.0 1.0)))
  (setq vlist  (_RTG:verts ed)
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
        (setq info   (_RTG:arc_info x0 y0 x1 y1 b0)
              r      (nth 2 info)
              arclen (* r 4.0 (atan (abs b0))))
        (if (not (_RTG:keep r arclen))
          (princ (strcat "\n  Skipped segment  R=" (rtos r 2 0) "'"))
          (progn
            (setq mPt       (nth 0 info)
                  tang-ocs  (nth 1 info)
                  cx        (nth 3 info)
                  cy        (nth 4 info)
                  oxu       (/ (- (car  mPt) cx) r)
                  oyu       (/ (- (cadr mPt) cy) r)
                  ox        (if (> r *RTG-LARGE-R-THRESH*) (- oxu) oxu)
                  oy        (if (> r *RTG-LARGE-R-THRESH*) (- oyu) oyu)
                  wang-raw  (- tang-ocs ucsT)
                  wang-read (_RTG:readable wang-raw)
                  rstr      (strcat "R=" (rtos (_RTG:rround r) 2 0) "'")
                  effmode   (_RTG:resolve_mode r arclen))
            (if (= effmode "OnLine")
              (setq wPt   (_RTG:o2w (list (car mPt) (cadr mPt) 0.0) norm)
                    jcode 5)
              (setq wPt   (_RTG:o2w (list (+ (car  mPt) (* *RTG-OFFSET-DIST* ox))
                                          (+ (cadr mPt) (* *RTG-OFFSET-DIST* oy))
                                          0.0) norm)
                    jcode (_RTG:justify tang-ocs ox oy wang-raw wang-read)))
            (if (_RTG:place wPt rstr r wang-read jcode)
              (setq placed (1+ placed)))
          )
        )
      )
    )
  )
  placed
)

(defun c:RADTAG ( / *error* pk ss done n i ent etype ucsXv ucsT labeled skipped pcount)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*")))
      (princ (strcat "\nRADTAG error: " msg)))
    (princ))
  (setq *RTG-PLACED* '())
  (setq ss nil done nil)
  (while (not done)
    (princ (strcat "\nRADTAG: Filters: R [" (rtos *RTG-MIN-RADIUS* 2 0) ", "
                   (if *RTG-MAX-RADIUS* (rtos *RTG-MAX-RADIUS* 2 0) "none") "]  min length "
                   (rtos *RTG-MIN-LENGTH* 2 0) "'  omit {" (_RTG:omitstr) "}"
                   "  mode=" *RTG-PLACEMODE*
                   (if (= *RTG-PLACEMODE* "Auto")
                     (strcat "  (offset if len<" (rtos *RTG-AUTO-LEN-THRESH* 2 0)
                             "' " *RTG-AUTO-LOGIC* " r<" (rtos *RTG-AUTO-RAD-THRESH* 2 0) "', else on-line)")
                     "")))
    (initget "Settings")
    (setq pk (getpoint "\nPress Enter to select arcs/polylines, or type S for settings: "))
    (cond
      ((= pk "Settings") (c:RADCFG))
      (T (setq ss (ssget '((0 . "ARC,LWPOLYLINE")))
               done T))))
  (if (null ss)
    (princ "\nRADTAG: Nothing selected - exiting.")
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
           (if (_RTG:do_arc ent ucsT nil nil)
             (setq labeled (1+ labeled))
             (setq skipped (1+ skipped))))
          ((= etype "LWPOLYLINE")
           (setq pcount  (_RTG:do_pline ent ucsT)
                 labeled (+ labeled pcount)))
        )
        (setq i (1+ i)))
      (princ (strcat "\nRADTAG done."
                     "  Labels placed: "     (itoa labeled)
                     "  Skipped (filter/dup): " (itoa skipped)))
    )
  )
  (princ)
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

(princ "\nRADTAG loaded. Type RADTAG to run it.")
(princ)
