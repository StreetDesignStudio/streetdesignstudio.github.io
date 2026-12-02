;;; EASYANNO.lsp
;;;
;;; Label arc radii, report arc lengths, tick curve endpoints, and
;;; place aligned dimensions with arrows and taper callouts.
;;;
;;; COMMANDS (aliases in brackets)
;;;   RADIUS LABELS
;;;     RADTAG - Label radii in a selection
;;;     RADPICK - Label one radius
;;;     XRADPICK - Label one radius inside a block or xref
;;;     RADLEN - Report arc lengths
;;;     RADCFG - Radius label settings
;;;     RTLA - Label radii, fixed defaults
;;;     FREERTLA [FRTLA] - Label radii, no overlap check
;;;     RADTICK - Ticks at curve endpoints
;;;   DIMENSIONS
;;;     DCOMBO - Aligned dimension with arrows
;;;     DARROW - Aligned dimension with arrows, no taper
;;;     DTAPER - Taper dimension
;;;     DCCFG - Dimension settings
;;;
;;; Type EASYANNO (or EASYAN) for a numbered menu of every command.
;;; Load with APPLOAD, or add this file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *RTG-MIN-RADIUS* 3.0)

(setq *RTG-MAX-RADIUS* nil)

(setq *RTG-MIN-LENGTH* 0.1)

(setq *RTG-OMIT-RADII* (list 10.0 15.0))

(setq *RTG-NEAR-DIST*  10.0)

(setq *RTG-VALUE-TOL*  2.0)

(setq *RTG-VALUE-TOL-MAX* 4.0)

(setq *RTG-VALUE-TOL-R*   200.0)

(setq *RTG-RELABEL-TOL* 2.0)

(setq *RTG-TEXT-HT*    3.5)

(setq *RTG-FOOT-FAC*   0.9)

(setq *RTG-TEXT-STYLE* nil)

(setq *RTG-OFFSET-DIST* 0.5)

(setq *RTG-PLACEMODE*  "Auto")

(setq *RTG-AUTO-LEN-THRESH* 20.0)

(setq *RTG-AUTO-RAD-THRESH* 30.0)

(setq *RTG-AUTO-LOGIC* "OR")

(setq *RTG-LARGE-R-THRESH* 200.0)

(setq *RTG-PLACED* '())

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

(defun _RTG:place_direct (wpt rstr r wang-read jcode / en)
  (setq en (_RTG:mtext wpt rstr wang-read jcode))
  (princ (strcat "\n  Labeled  " rstr))
  T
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

(defun c:RADLEN ( / ss n i ent ed etype r sa ea b0
                    vlist numV closed segs idx pt0 pt1 x0 y0 x1 y1 info
                    lens cnt srt i25 i50 i75)
  (setq ss (ssget '((0 . "ARC,LWPOLYLINE"))))
  (if (null ss)
    (princ "\nRADLEN: Nothing selected.")
    (progn
      (setq n (sslength ss) i 0 lens '())
      (while (< i n)
        (setq ent   (ssname ss i)
              ed    (entget ent)
              etype (cdr (assoc 0 ed)))
        (cond
          ((= etype "ARC")
           (setq r  (cdr (assoc 40 ed))
                 sa (cdr (assoc 50 ed))
                 ea (cdr (assoc 51 ed)))
           (if (< ea sa) (setq ea (+ ea (* 2.0 pi))))
           (if (and (>= r *RTG-MIN-RADIUS*)
                    (or (null *RTG-MAX-RADIUS*) (<= r *RTG-MAX-RADIUS*)))
             (setq lens (cons (* r (- ea sa)) lens))))
          ((= etype "LWPOLYLINE")
           (setq vlist  (_RTG:verts ed)
                 numV   (length vlist)
                 closed (= (logand (cdr (assoc 70 ed)) 1) 1)
                 segs   '() idx 0)
           (while (< idx (1- numV))
             (setq segs (append segs (list (list (nth idx vlist) (nth (1+ idx) vlist))))
                   idx  (1+ idx)))
           (if closed
             (setq segs (append segs (list (list (last vlist) (nth 0 vlist))))))
           (foreach seg segs
             (setq pt0 (car seg) pt1 (cadr seg)
                   x0 (car pt0) y0 (cadr pt0) b0 (caddr pt0)
                   x1 (car pt1) y1 (cadr pt1))
             (if (/= (fix (* b0 1e6)) 0)
               (progn
                 (setq info (_RTG:arc_info x0 y0 x1 y1 b0)
                       r    (nth 2 info))
                 (if (and (>= r *RTG-MIN-RADIUS*)
                          (or (null *RTG-MAX-RADIUS*) (<= r *RTG-MAX-RADIUS*)))
                   (setq lens (cons (* r 4.0 (atan (abs b0))) lens)))))))
        )
        (setq i (1+ i)))
      (setq cnt (length lens))
      (if (= cnt 0)
        (princ "\nRADLEN: No qualifying arc segments found.")
        (progn
          (setq srt (vl-sort lens '<)
                i25 (fix (* 0.25 (1- cnt)))
                i50 (fix (* 0.50 (1- cnt)))
                i75 (fix (* 0.75 (1- cnt))))
          (princ (strcat "\nRADLEN: " (itoa cnt) " arc(s), sorted length (ft):"))
          (foreach L srt (princ (strcat "\n  " (rtos L 2 2))))
          (princ (strcat "\n  ---"
                         "\n  min  " (rtos (car srt) 2 2)
                         "\n  p25  " (rtos (nth i25 srt) 2 2)
                         "\n  p50  " (rtos (nth i50 srt) 2 2)
                         "\n  p75  " (rtos (nth i75 srt) 2 2)
                         "\n  max  " (rtos (last srt) 2 2)))
        )
      )
    )
  )
  (princ)
)

(defun c:RADPICK ( / *error* pk ppt ss ent ed etype norm ucsXv ucsT idx tol
                     ppt-wcs bestent bestd bi cand cpt cd)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*")))
      (princ (strcat "\nRADPICK error: " msg)))
    (princ))
  (setq ucsXv (getvar "UCSXDIR")
        ucsT  (atan (cadr ucsXv) (car ucsXv)))
  (setq ppt nil)
  (while (null ppt)
    (initget "Settings")
    (setq pk (getpoint "\nRADPICK: pick an arc or polyline arc segment [Settings]: "))
    (cond
      ((null pk) (setq ppt 'CANCEL))
      ((= pk "Settings") (c:RADCFG))
      (T (setq ppt pk))))
  (if (= ppt 'CANCEL)
    (princ "\nRADPICK: Nothing picked.")
    (progn

      (setq tol (* 0.01 (getvar "VIEWSIZE")))
      (setq ss (ssget "_C"
                 (list (- (car ppt) tol) (- (cadr ppt) tol))
                 (list (+ (car ppt) tol) (+ (cadr ppt) tol))
                 '((0 . "ARC,LWPOLYLINE"))))
      (if (or (null ss) (= (sslength ss) 0))
        (princ "\n  Nothing found at that point. Try picking directly on an arc/polyline.")
        (progn
          (setq ppt-wcs (trans ppt 1 0)
                bestent nil bestd nil bi 0)
          (while (< bi (sslength ss))
            (setq cand (ssname ss bi)
                  cpt  (vlax-curve-getClosestPointTo cand ppt-wcs)
                  cd   (distance ppt-wcs cpt))
            (if (or (null bestd) (< cd bestd))
              (setq bestd cd bestent cand))
            (setq bi (1+ bi)))
          (setq ent  bestent
                ed   (entget ent)
                etype (cdr (assoc 0 ed))
                norm (cdr (assoc 210 ed)))
          (if (null norm) (setq norm '(0.0 0.0 1.0)))
          (cond
            ((= etype "ARC")
             (_RTG:do_arc ent ucsT '_RTG:place_direct T))
            ((= etype "LWPOLYLINE")
             (setq idx (_RTG:nearest_arcseg ed ppt norm))
             (if (null idx)
               (princ "\n  No arc segment on that polyline.")
               (_RTG:do_pline_seg ent ucsT idx)))
            (T (princ "\n  Not an arc or polyline."))
          )
        )
      )
    )
  )
  (princ)
)

(defun _RTG:nearest_arcseg (ed ppt norm / vlist numV idx best bestd p0 p1 x0 y0
                              x1 y1 b info mx my d closed)
  (setq vlist  (_RTG:verts ed)
        numV   (length vlist)
        closed (= (logand (cdr (assoc 70 ed)) 1) 1)
        idx    0 best nil bestd nil)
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
                  mx   (car  (nth 0 info))
                  my   (cadr (nth 0 info))
                  d    (_RTG:dist2 mx my (trans ppt 0 (cdr (assoc 210 ed))
                                                 )))
            (if (or (null bestd) (< d bestd))
              (setq bestd d best idx))))
      )
    )
    (setq idx (1+ idx)))
  best
)

(defun _RTG:do_pline_seg (ent ucsT idx
                          / ed norm vlist p0 p1 x0 y0 b0 x1 y1
                            info r arclen mPt cx cy ox oy oxu oyu tang-ocs
                            wang-raw wang-read wPt jcode rstr effmode)
  (setq ed   (entget ent)
        norm (cdr (assoc 210 ed)))
  (if (null norm) (setq norm '(0.0 0.0 1.0)))
  (setq vlist (_RTG:verts ed)
        p0 (nth idx vlist)
        p1 (nth (if (< (1+ idx) (length vlist)) (1+ idx) 0) vlist)
        x0 (car p0) y0 (cadr p0) b0 (caddr p0)
        x1 (car p1) y1 (cadr p1))
  (setq info   (_RTG:arc_info x0 y0 x1 y1 b0)
        r      (nth 2 info)
        arclen (* r 4.0 (atan (abs b0))))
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
  (_RTG:place_direct wPt rstr r wang-read jcode)
)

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
             *RTG-OMIT-RADII*  (list 10.0 15.0)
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

(setq *RTGLA-HARD-FLOOR*   2.0)

(setq *RTGLA-MIN-RADIUS*   2.0)

(setq *RTGLA-MAX-RADIUS*   1500.0)

(setq *RTGLA-OMIT-RADII*   (list 10.0))

(setq *RTGLA-MIN-LENGTH*   10.0)

(setq *RTGLA-NEAR-DIST*    25.0)

(setq *RTGLA-OVERLAP-DIST* 2.0)

(setq *RTGLA-TEXT-HT*      3.5)

(setq *RTGLA-FOOT-FAC*     0.6)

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

(defun c:RTLA ( / *error* p ss n i ent etype ucsXv ucsT labeled skipped pcount)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*")))
      (princ (strcat "\nRTLA error: " msg)))
    (princ))
  (setq *RTGLA-PLACED*     '())
  (setq *RTGLA-NOSUPPRESS* nil)

  (initget "Options")
  (setq p (getpoint (strcat "\nSelect arcs/polylines to label"
                            "  [Options]:  omit=" (_RTGLA:omitstr)
                            "  R=" (_RTGLA:boundsstr)
                            "  mode=" *RTGLA-PLACEMODE*
                            "  <select>: ")))
  (if (and p (= (type p) 'STR) (= (strcase p) "OPTIONS"))
    (_RTGLA:menu-main)
  )

  (princ (strcat "\nRTLA: select arcs and/or polylines to label."
                 "\n  Radius bounds: " (_RTGLA:boundsstr)
                 "  omit {" (_RTGLA:omitstr) "}"
                 "\n  Min arc length: " (rtos *RTGLA-MIN-LENGTH* 2 0) "'"
                 "\n  Mode: " *RTGLA-PLACEMODE*
                 (if (= *RTGLA-PLACEMODE* "Auto")
                   (strcat "  (offset if " (_RTGLA:autostr) ", else on-line)")
                   "")))
  (setq ss (ssget '((0 . "ARC,LWPOLYLINE"))))
  (if (null ss)
    (princ "\nRTLA: nothing selected.")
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
      (princ (strcat "\nRTLA done."
                     "  Labels placed: "     (itoa labeled)
                     "  Skipped: "           (itoa skipped)))
    )
  )
  (princ)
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

(setq *RADTICK-LEN*    0.8)

(setq *RADTICK-COTOL*  0.01)

(setq *RADTICK-SEGTOL* (* (/ pi 180.0) 1.0))

(defun RTK:SegIsArc (ent k segtol / p0 p1 d0 d1 a0 a1 da)
  (setq p0 (+ (float k) 0.05)
        p1 (+ (float k) 0.95))
  (setq d0 (vlax-curve-getFirstDeriv ent p0)
        d1 (vlax-curve-getFirstDeriv ent p1))
  (setq a0 (atan (cadr d0) (car d0))
        a1 (atan (cadr d1) (car d1)))
  (setq da (abs (- a1 a0)))
  (if (> da pi) (setq da (- (* 2.0 pi) da)))
  (> da segtol)
)

(defun RTK:is-2d-poly (ent / flags)
  (setq flags (cdr (assoc 70 (entget ent))))
  (if (null flags) (setq flags 0))
  (= (logand flags 88) 0)
)

(defun RTK:targetlayer ( / tbl nm lst)
  (setq lst nil)
  (setq tbl (tblnext "LAYER" T))
  (while tbl
    (setq nm (cdr (assoc 2 tbl)))
    (if (and (not (vl-string-search "|" nm))
             (= 0 (logand 1 (cdr (assoc 70 tbl))))
             (wcmatch (strcase nm) "*-RAD*"))
      (setq lst (cons nm lst))
    )
    (setq tbl (tblnext "LAYER"))
  )
  (if lst
    (car (vl-sort lst '(lambda (a b) (< (strcase a) (strcase b)))))
    nil
  )
)

(defun RTK:tick (wpt ang / px py p1 p2 half)
  (setq half (* 0.5 *RADTICK-LEN*)
        px   (- (sin ang))
        py   (cos ang)
        p1   (list (- (car wpt) (* px half)) (- (cadr wpt) (* py half)) 0.0)
        p2   (list (+ (car wpt) (* px half)) (+ (cadr wpt) (* py half)) 0.0))
  (entmakex
    (append
      (list
        (cons 0   "LWPOLYLINE")
        (cons 100 "AcDbEntity")
      )
      (if *RADTICK-LAYER* (list (cons 8 *RADTICK-LAYER*)) nil)
      (list
        (cons 100 "AcDbPolyline")
        (cons 90  2)
        (cons 70  0)
        (cons 43  0.0)
        (cons 10  p1) (cons 42 0.0)
        (cons 10  p2) (cons 42 0.0)
      )
    )
  )
)

(defun RTK:dup (pt / hit)
  (setq hit nil)
  (foreach p *RADTICK-PLACED*
    (if (< (distance pt p) *RADTICK-COTOL*) (setq hit T)))
  hit
)

(defun RTK:place (pt ang)
  (if (not (RTK:dup pt))
    (progn
      (RTK:tick pt ang)
      (setq *RADTICK-PLACED* (cons pt *RADTICK-PLACED*))
      T
    )
    nil
  )
)

(defun RTK:do_ent (ent / etype maxp j p0 p1 d0 d1 a0 a1 placed)
  (setq etype  (cdr (assoc 0 (entget ent)))
        placed 0)
  (cond
    ((= etype "ARC")
     (setq maxp (vlax-curve-getEndParam ent))
     (setq p0 (vlax-curve-getStartPoint ent)
           p1 (vlax-curve-getEndPoint   ent))
     (setq p0 (list (car p0) (cadr p0) 0.0)
           p1 (list (car p1) (cadr p1) 0.0))
     (setq d0 (vlax-curve-getFirstDeriv ent 0.0001)
           d1 (vlax-curve-getFirstDeriv ent (- maxp 0.0001)))
     (setq a0 (atan (cadr d0) (car d0))
           a1 (atan (cadr d1) (car d1)))
     (if (RTK:place p0 a0) (setq placed (1+ placed)))
     (if (RTK:place p1 a1) (setq placed (1+ placed)))
    )
    ((and (member etype '("LWPOLYLINE" "POLYLINE"))
          (or (= etype "LWPOLYLINE") (RTK:is-2d-poly ent)))
     (setq maxp (fix (vlax-curve-getEndParam ent))
           j    0)
     (while (< j maxp)
       (if (RTK:SegIsArc ent j *RADTICK-SEGTOL*)
         (progn
           (setq p0 (vlax-curve-getPointAtParam ent (float j))
                 p1 (vlax-curve-getPointAtParam ent (float (1+ j))))
           (setq p0 (list (car p0) (cadr p0) 0.0)
                 p1 (list (car p1) (cadr p1) 0.0))
           (setq d0 (vlax-curve-getFirstDeriv ent (+ (float j) 0.0001))
                 d1 (vlax-curve-getFirstDeriv ent (- (float (1+ j)) 0.0001)))
           (setq a0 (atan (cadr d0) (car d0))
                 a1 (atan (cadr d1) (car d1)))
           (if (RTK:place p0 a0) (setq placed (1+ placed)))
           (if (RTK:place p1 a1) (setq placed (1+ placed)))
         )
       )
       (setq j (1+ j))
     )
    )
    ((= etype "POLYLINE")
     (princ (strcat "\n  Skipped POLYLINE (3D/mesh, not a 2D curve)  handle="
                    (cdr (assoc 5 (entget ent)))))
    )
  )
  placed
)

(defun c:RADTICK ( / *error* ss n i ent total skipped result)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*")))
      (princ (strcat "\nRADTICK error: " msg)))
    (princ))
  (setq *RADTICK-PLACED* '())
  (setq *RADTICK-LAYER* (RTK:targetlayer))
  (princ
    (if *RADTICK-LAYER*
      (strcat "\n[RADTICK -- placing on layer \"" *RADTICK-LAYER* "\" (matched *-RAD*)]")
      (strcat "\n[RADTICK -- no unfrozen non-xref *-RAD* layer found, placing on current layer \""
              (getvar "CLAYER") "\"]")
    )
  )

  (setq ss (ssget "_I" '((0 . "LINE,LWPOLYLINE,POLYLINE,ARC"))))
  (if (null ss)
    (progn
      (princ "\nSelect lines/polylines/arcs (window, crossing, or fence):")
      (setq ss (ssget '((0 . "LINE,LWPOLYLINE,POLYLINE,ARC"))))
    )
  )

  (if (null ss)
    (princ "\nRADTICK: nothing selected.")
    (progn
      (setq n (sslength ss) i 0 total 0 skipped 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (setq result (vl-catch-all-apply 'RTK:do_ent (list ent)))
        (if (vl-catch-all-error-p result)
          (progn
            (setq skipped (1+ skipped))
            (princ (strcat "\n  Skipped entity (error: "
                           (vl-catch-all-error-message result)
                           ")  handle=" (cdr (assoc 5 (entget ent)))))
          )
          (setq total (+ total result))
        )
        (setq i (1+ i))
      )
      (princ (strcat "\nRADTICK done.  Ticks placed: " (itoa total)
                     (if (> skipped 0)
                       (strcat "  Entities skipped (error): " (itoa skipped))
                       "")))
    )
  )
  (princ)
)

(setq *dc-offset*    3.5)

(setq *dc-tolerance* 250.0)

(setq *dc-arrow-block* "dim-block-arrow-1")

(defun c:DCCFG (/ newval newtol run)
  (princ "\n--- DCOMBO CONFIG ---")
  (princ "\n  Offset    : dimension line distance from picked points")
  (princ "\n  Tolerance : ratio >= this uses plain dim; < this tags TAPER")
  (princ "\n---------------------")

  (setq newval (getdist (strcat "\nOffset <" (rtos *dc-offset* 2 4) ">: ")))
  (if newval (setq *dc-offset* newval))

  (setq newtol (getreal (strcat "\nTaper tolerance ratio (N:1) <" (rtos *dc-tolerance* 2 1) ">: ")))
  (if newtol (setq *dc-tolerance* newtol))

  (princ (strcat "\n  Offset=" (rtos *dc-offset* 2 4)
                 "  Tolerance=" (rtos *dc-tolerance* 2 1) ":1"))

  (initget "Y N")
  (setq run (getkword "\nRun DCOMBO now? [Y/N] <Y>: "))
  (if (or (not run) (= run "Y")) (c:DCOMBO))
  (princ)
)

(defun c:DCOMBO (/ result)
  (while
    (progn
      (setq result (vl-catch-all-apply 'dc:place-one (list nil)))
      (cond
        ((vl-catch-all-error-p result)
         (princ (strcat "\nDCOMBO error: " (vl-catch-all-error-message result)))
         nil
        )
        ((= result 'cancelled) nil)
        (result nil)
        (t t)
      )
    )
  )
  (princ)
)

(defun c:DARROW (/ result)
  (while
    (progn
      (setq result (vl-catch-all-apply 'dc:place-one (list 'plain)))
      (cond
        ((vl-catch-all-error-p result)
         (princ (strcat "\nDARROW error: " (vl-catch-all-error-message result)))
         nil
        )
        ((= result 'cancelled) nil)
        (t t)
      )
    )
  )
  (princ)
)

(defun c:DTAPER (/ result)
  (setq result (vl-catch-all-apply 'dc:place-one (list t)))
  (if (vl-catch-all-error-p result)
    (princ (strcat "\nDTAPER error: " (vl-catch-all-error-message result)))
  )
  (princ)
)

(defun dc:avoid37 (raw / r m d1 d2)
  (setq r (fix (+ raw 0.5)))
  (setq m (rem r 10))
  (if (and (>= r 10) (< r 100) (or (= m 3) (= m 7)))
    (progn
      (setq d1 (abs (- raw (float (1- r))))
            d2 (abs (- raw (float (1+ r)))))
      (setq r (if (< d1 d2) (1- r) (1+ r)))
    )
  )
  r
)

(defun dc:place-one (force-taper / pt1 pt2 ang perp-ang side yscale dimpt
                       dx dy length vdelta ratio ratio-str use-taper taper-mode
                       taper-override old-dimtih old-dimtoh old-error
                       old-selcycle grdata curpt prev-side d1 d2
                       first-pick arrows-placed cancelled
                       dim-ent dim-layer old-clayer)

  (setq old-error *error*)
  (defun *error* (msg)
    (setvar "SELECTIONCYCLING" old-selcycle)
    (setvar "DIMTIH" old-dimtih)
    (setvar "DIMTOH" old-dimtoh)
    (if old-clayer (setvar "CLAYER" old-clayer))
    (setvar "CMDECHO" 1)
    (setq *error* old-error)
    (if (and msg (/= msg "Function cancelled") (/= msg "quit / exit abort"))
      (princ (strcat "\nDCOMBO error: " msg))
    )
    (princ)
  )

  (setq old-dimtih     (getvar "DIMTIH")
        old-dimtoh     (getvar "DIMTOH")
        taper-mode     (if (= force-taper t) t nil)
  )

  (setq cancelled nil)

  (if (and (not taper-mode) (/= force-taper 'plain))
    (progn
      (initget "T")
      (setq first-pick (getpoint "\nFirst dimension point (or T for taper): "))
      (if (and first-pick (= (type first-pick) 'STR) (= first-pick "T"))
        (setq taper-mode t)
        (setq pt1 first-pick)
      )
    )
  )
  (if (and (not taper-mode) (= force-taper 'plain))
    (setq pt1 (getpoint "\nFirst dimension point: "))
  )

  (if (not taper-mode)
    (progn
      (if (not pt1)
        (setq cancelled t)
        (progn
          (setq pt2 (getpoint pt1 "\nSecond dimension point: "))
          (if (not pt2) (setq cancelled t))
        )
      )
    )
    (progn

      (setvar "CMDECHO" 0)
      (setq pt1 (getpoint "\nTaper dimension - first point: "))
      (if (not pt1)
        (setq cancelled t)
        (progn
          (setq pt2 (getpoint pt1 "\nTaper dimension - second point: "))
          (if (not pt2) (setq cancelled t))
        )
      )
    )
  )

  (if (not cancelled)
    (progn
      (setq ang      (angle pt1 pt2)
            perp-ang (+ ang (* pi 0.5))
            dx       (- (car  pt2) (car  pt1))
            dy       (- (cadr pt2) (cadr pt1))
            length   (distance pt1 pt2)
            vdelta   (abs dy)
      )

      (if (not taper-mode)
        (setq use-taper nil ratio-str "n/a")
        (if (= vdelta 0.0)
          (setq use-taper nil ratio-str "n/a")
          (progn
            (setq ratio     (if (>= (/ length vdelta) 100.0)
                              (* 5 (fix (+ (/ (/ length vdelta) 5.0) 0.5)))
                              (dc:avoid37 (/ length vdelta))
                            )
                  ratio-str (itoa ratio)
            )
            (if (>= ratio *dc-tolerance*)
              (setq use-taper nil)
              (setq use-taper t taper-override (strcat "<>TAPER@" ratio-str ":1"))
            )
          )
        )
      )

      (princ "\nMove the cursor to the side you want the dimension on, then click: ")
      (setq prev-side    nil
            old-selcycle (getvar "SELECTIONCYCLING")
      )
      (setvar "SELECTIONCYCLING" 0)
      (while
        (progn
          (setq grdata (grread t 15 0))
          (cond
            ((= (car grdata) 5)
             (setq curpt (cadr grdata)
                   side  (dc:side-of-line pt1 pt2 curpt)
             )
             (if (/= side prev-side)
               (progn
                 (if prev-side
                   (progn
                     (setq d1 (polar pt1 perp-ang (* (if (= prev-side 1) 1.0 -1.0) *dc-offset*))
                           d2 (polar pt2 perp-ang (* (if (= prev-side 1) 1.0 -1.0) *dc-offset*))
                     )
                     (grdraw pt1 d1 0) (grdraw pt2 d2 0) (grdraw d1 d2 0)
                   )
                 )
                 (setq d1 (polar pt1 perp-ang (* (if (= side 1) 1.0 -1.0) *dc-offset*))
                       d2 (polar pt2 perp-ang (* (if (= side 1) 1.0 -1.0) *dc-offset*))
                 )
                 (grdraw pt1 d1 1) (grdraw pt2 d2 1) (grdraw d1 d2 1)
                 (setq prev-side side)
               )
             )
             t
            )
            ((= (car grdata) 3)
             (setq curpt (cadr grdata)
                   side  (dc:side-of-line pt1 pt2 curpt)
             )
             (if prev-side
               (progn
                 (setq d1 (polar pt1 perp-ang (* (if (= prev-side 1) 1.0 -1.0) *dc-offset*))
                       d2 (polar pt2 perp-ang (* (if (= prev-side 1) 1.0 -1.0) *dc-offset*))
                 )
                 (grdraw pt1 d1 0) (grdraw pt2 d2 0) (grdraw d1 d2 0)
               )
             )
             nil
            )
            (t t)
          )
        )
      )

      (setvar "SELECTIONCYCLING" old-selcycle)

      (setq yscale (if (= side 1) 1.0 -1.0)
            dimpt  (polar pt1 perp-ang (* yscale *dc-offset*))
      )

      (setvar "CMDECHO" 0)
      (command "_.UNDO" "BEGIN")

      (if (/= old-dimtih 0) (setvar "DIMTIH" 0))
      (if (/= old-dimtoh 0) (setvar "DIMTOH" 0))
      (command "_.DIMALIGNED" pt1 pt2 dimpt)
      (if (/= old-dimtih 0) (setvar "DIMTIH" old-dimtih))
      (if (/= old-dimtoh 0) (setvar "DIMTOH" old-dimtoh))

      (setq dim-ent   (entlast)
            dim-layer (if dim-ent (cdr (assoc 8 (entget dim-ent))) (getvar "CLAYER"))
            old-clayer (getvar "CLAYER"))

      (if (and use-taper dim-ent)
        (vla-put-TextOverride (vlax-ename->vla-object dim-ent) taper-override)
      )

      (if (/= (strcase dim-layer) (strcase old-clayer))
        (setvar "CLAYER" dim-layer))

      (setq arrows-placed (tblsearch "BLOCK" *dc-arrow-block*))
      (if arrows-placed
        (progn
          (command "_.INSERT" *dc-arrow-block* pt1 -1.0 yscale (angtos ang 0 8))
          (command "_.INSERT" *dc-arrow-block* pt2 1.0 yscale (angtos ang 0 8))
        )
      )

      (if (/= (strcase dim-layer) (strcase old-clayer))
        (setvar "CLAYER" old-clayer))

      (command "_.UNDO" "END")
    )
  )

  (if (not cancelled)
    (progn
      (cond
        ((= ratio-str "n/a")
         (if taper-mode
           (princ "\nNo vertical difference along that UCS, so no taper ratio - placed as a plain dimension.")
         )
        )
        (use-taper
         (princ (strcat "\nTaper ratio " ratio-str ":1 - dimension tagged TAPER@" ratio-str ":1."))
        )
        (taper-mode
         (princ (strcat "\nTaper ratio " ratio-str ":1 is at or above the " (rtos *dc-tolerance* 2 0)
                         ":1 tolerance, so this was placed as a plain dimension, not tagged as a taper."))
        )
      )
      (if (not arrows-placed)
        (princ "\nNo arrow block found in this drawing - dimension placed without arrows.")
      )
    )
  )

  (setvar "CMDECHO" 1)
  (setq *error* old-error)
  (princ)
  (cond (cancelled 'cancelled) (taper-mode t) (t nil))
)

(defun dc:side-of-line (p1 p2 testpt / dx dy tx ty cross)
  (setq dx (- (car p2) (car p1))  dy (- (cadr p2) (cadr p1))
        tx (- (car testpt) (car p1))  ty (- (cadr testpt) (cadr p1))
        cross (- (* dx ty) (* dy tx))
  )
  (if (>= cross 0) 1 -1)
)

(defun c:FRTLA () (c:FREERTLA))

(defun c:EASYANNO ( / cmds aliases kw n hit)
  (setq cmds '("RADTAG" "RADPICK" "XRADPICK" "RADLEN" "RADCFG" "RTLA" "FREERTLA" "RADTICK" "DCOMBO" "DARROW" "DTAPER" "DCCFG"))
  (setq aliases '(("FRTLA" . "FREERTLA")))
  (princ "\n==================================================================")
  (princ "\n EASYANNO  |  LABELS AND DIMENSIONS")
  (princ "\n==================================================================")
  (princ "\n RADIUS LABELS")
  (princ "\n    1  RADTAG .... Label radii in a selection")
  (princ "\n    2  RADPICK ... Label one radius")
  (princ "\n    3  XRADPICK .. Label one radius inside a block or xref")
  (princ "\n    4  RADLEN .... Report arc lengths")
  (princ "\n    5  RADCFG .... Radius label settings")
  (princ "\n    6  RTLA ...... Label radii, fixed defaults")
  (princ "\n    7  FREERTLA .. Label radii, no overlap check")
  (princ "\n    8  RADTICK ... Ticks at curve endpoints")
  (princ "\n DIMENSIONS")
  (princ "\n    9  DCOMBO .... Aligned dimension with arrows")
  (princ "\n   10  DARROW .... Aligned dimension with arrows, no taper")
  (princ "\n   11  DTAPER .... Taper dimension")
  (princ "\n   12  DCCFG ..... Dimension settings")
  (princ "\n------------------------------------------------------------------")
  (setq kw (strcase (vl-string-trim " " (getstring "\nNumber or command name <exit>: "))))
  (cond
    ((= kw "") (setq hit nil))
    ((and (= kw (itoa (setq n (atoi kw)))) (> n 0) (<= n (length cmds)))
     (setq hit (nth (1- n) cmds)))
    ((member kw cmds) (setq hit kw))
    ((assoc kw aliases) (setq hit (cdr (assoc kw aliases))))
    (T (princ (strcat "\n" kw " is not on the EASYANNO menu.")))
  )
  (if hit
    (progn
      (princ (strcat "\n" hit))
      (eval (list (read (strcat "C:" hit))))
    )
  )
  (princ)
)

(defun c:EASYAN () (c:EASYANNO))

(princ "\nEASYANNO loaded. Type EASYANNO for the menu.")
(princ)
