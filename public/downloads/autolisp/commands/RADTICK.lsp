;;; RADTICK.lsp
;;;
;;; Places a perpendicular tick at the start and end of every arc
;;; segment in a selection. Straight segments are not ticked.
;;;
;;; Use it: Mark the start and end of every curve along a polyline.
;;;
;;; Command: RADTICK
;;; From the EASYANNO suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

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

(princ "\nRADTICK loaded. Type RADTICK to run it.")
(princ)
