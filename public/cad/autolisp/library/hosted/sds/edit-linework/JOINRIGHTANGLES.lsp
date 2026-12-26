;;; JOINRIGHTANGLES.lsp
;;;
;;; Joins open polylines whose ends meet at 90 degrees, within a
;;; tolerance (default 5). Type S to change it.
;;;
;;; Use it: Rebuild rectangular outlines that were drawn as separate
;;; pieces.
;;;
;;; Command: JOINRIGHTANGLES   Aliases: JRA
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *MPJ:ENDTOL*  0.1)

(if (not (boundp '*raj:angtol*)) (setq *raj:angtol* 5.0))

(defun MPJ:To2D (pt)
  (list (car pt) (cadr pt))
)

(defun MPJ:ArcEndPt (ent edata whichidx / c r a0 a1 a pt)
  (setq c  (cdr (assoc 10 edata)))
  (setq r  (cdr (assoc 40 edata)))
  (setq a0 (cdr (assoc 50 edata)))
  (setq a1 (cdr (assoc 51 edata)))
  (setq a (if (= whichidx 0) a0 a1))
  (setq pt (list (+ (car c) (* r (cos a))) (+ (cadr c) (* r (sin a))) 0.0))

  (trans pt ent 0)
)

(defun MPJ:BucketKey (pt tol / gx gy)
  (setq gx (fix (/ (+ (car pt) 1.0e-9) tol)))
  (setq gy (fix (/ (+ (cadr pt) 1.0e-9) tol)))
  (list gx gy)
)

(defun MPJ:NeighborKeys (key / gx gy res dx dy)
  (setq gx (car key) gy (cadr key) res '() dx -1)
  (while (<= dx 1)
    (setq dy -1)
    (while (<= dy 1)
      (setq res (cons (list (+ gx dx) (+ gy dy)) res))
      (setq dy (1+ dy))
    )
    (setq dx (1+ dx))
  )
  res
)

(defun MPJ:UFFind (parent i / p)
  (setq p (nth i parent))
  (if (= p i) i (MPJ:UFFind parent p))
)

(defun MPJ:UFSet (lst idx val / i res)
  (setq res '() i 0)
  (foreach x lst
    (setq res (cons (if (= i idx) val x) res))
    (setq i (1+ i))
  )
  (reverse res)
)

(defun MPJ:UFUnion (parent i j / ri rj)
  (setq ri (MPJ:UFFind parent i))
  (setq rj (MPJ:UFFind parent j))
  (if (/= ri rj)
    (setq parent (MPJ:UFSet parent rj ri))
  )
  parent
)

(defun MPJ:JoinCluster (entlist / base joinset e)
  (setq base (car entlist))
  (setq joinset (ssadd))
  (foreach e (cdr entlist) (ssadd e joinset))

  (command "_.PEDIT" base)
  (command "_J")
  (command joinset "")
  (command "")
  (repeat 3
    (if (> (getvar "CMDACTIVE") 0) (command ""))
  )
  T
)

(defun mpjc:acos (x / s)
  (setq x (cond ((> x 1.0) 1.0) ((< x -1.0) -1.0) (t x)))
  (setq s (sqrt (- 1.0 (* x x))))
  (atan s x)
)

(defun mpjc:pi () 3.14159265358979323846)

(defun mpjc:vec-angle (v1 v2 / d1 d2 dot cosang)
  (setq d1 (sqrt (+ (* (car v1) (car v1)) (* (cdr v1) (cdr v1)))))
  (setq d2 (sqrt (+ (* (car v2) (car v2)) (* (cdr v2) (cdr v2)))))
  (if (or (< d1 1e-9) (< d2 1e-9))
    nil
    (progn
      (setq dot (+ (* (car v1) (car v2)) (* (cdr v1) (cdr v2))))
      (setq cosang (/ dot (* d1 d2)))
      (if (> cosang 1.0) (setq cosang 1.0))
      (if (< cosang -1.0) (setq cosang -1.0))
      (/ (* (mpjc:acos cosang) 180.0) (mpjc:pi))
    )
  )
)

(defun mpjc:arc-tangent-dir (a b bulge whichend / chord clen theta half rot cosr sinr cx cy)
  (setq chord (cons (- (car b) (car a)) (- (cadr b) (cadr a))))
  (setq clen (sqrt (+ (* (car chord) (car chord)) (* (cdr chord) (cdr chord)))))
  (if (< clen 1e-9)
    nil
    (progn
      (setq theta (* 4.0 (atan bulge)))
      (setq half (/ theta 2.0))
      (setq rot (if (eq whichend 'start) (- half) half))
      (setq cosr (cos rot))
      (setq sinr (sin rot))
      (setq cx (- (* cosr (car chord)) (* sinr (cdr chord))))
      (setq cy (+ (* sinr (car chord)) (* cosr (cdr chord))))
      (cons cx cy)
    )
  )
)

(defun MPJC:ArcBulge (edata / a0 a1 dtheta half)
  (setq a0 (cdr (assoc 50 edata)))
  (setq a1 (cdr (assoc 51 edata)))
  (setq dtheta (- a1 a0))
  (while (< dtheta 0.0) (setq dtheta (+ dtheta (* 2.0 (mpjc:pi)))))
  (setq half (/ dtheta 4.0))
  (/ (sin half) (cos half))
)

(defun MPJC:EndRecs (ent entidx / edata etype closed vlist blist
                      p0 p1 pl bl b0 b1 dir0 dir1 recs)
  (setq edata (entget ent))
  (setq etype (cdr (assoc 0 edata)))
  (setq recs '())
  (cond

    ((= etype "LINE")
     (setq p0 (MPJ:To2D (cdr (assoc 10 edata))) p1 (MPJ:To2D (cdr (assoc 11 edata))))
     (setq dir0 (cons (- (car p1) (car p0)) (- (cadr p1) (cadr p0))))
     (setq dir1 (cons (- (car p0) (car p1)) (- (cadr p0) (cadr p1))))
     (setq recs (list (list p0 dir0 entidx) (list p1 dir1 entidx))))

    ((= etype "ARC")
     (setq p0 (MPJ:To2D (MPJ:ArcEndPt ent edata 0)) p1 (MPJ:To2D (MPJ:ArcEndPt ent edata 1)))
     (setq b0 (MPJC:ArcBulge edata))
     (setq dir0 (mpjc:arc-tangent-dir p0 p1 b0 'start))
     (setq dir1 (mpjc:arc-tangent-dir p0 p1 b0 'end))
     (if dir1 (setq dir1 (cons (- (car dir1)) (- (cdr dir1)))))
     (if (and dir0 dir1)
       (setq recs (list (list p0 dir0 entidx) (list p1 dir1 entidx)))))

    ((= etype "LWPOLYLINE")
     (setq closed (= 1 (logand 1 (cdr (assoc 70 edata)))))
     (if (not closed)
       (progn
         (setq vlist '() blist '())
         (foreach pr edata
           (cond
             ((= (car pr) 10) (setq vlist (cons (MPJ:To2D (cdr pr)) vlist))
                               (setq blist (cons 0.0 blist)))
             ((= (car pr) 42) (setq blist (cons (cdr pr) (cdr blist))))
           )
         )
         (setq vlist (reverse vlist) blist (reverse blist))
         (if (>= (length vlist) 2)
           (progn
             (setq p0 (nth 0 vlist) p1 (nth 1 vlist) b0 (nth 0 blist))
             (if (equal b0 0.0 1e-9)
               (setq dir0 (cons (- (car p1) (car p0)) (- (cadr p1) (cadr p0))))
               (setq dir0 (mpjc:arc-tangent-dir p0 p1 b0 'start))
             )
             (setq pl (nth (1- (length vlist)) vlist))
             (setq bl (nth (- (length vlist) 2) blist))
             (setq p0 (nth (- (length vlist) 2) vlist) p1 pl)
             (if (equal bl 0.0 1e-9)
               (setq dir1 (cons (- (car p0) (car p1)) (- (cadr p0) (cadr p1))))
               (progn
                 (setq dir1 (mpjc:arc-tangent-dir p0 p1 bl 'end))
                 (if dir1 (setq dir1 (cons (- (car dir1)) (- (cdr dir1)))))
               )
             )
             (if (and dir0 dir1)
               (setq recs (list (list (nth 0 vlist) dir0 entidx)
                                 (list pl dir1 entidx))))
           )
         )
       )
     ))

    (T nil)
  )
  recs
)

(defun raj:print-settings ( / )
  (princ "\n--- JOINRIGHTANGLES SETTINGS ---")
  (princ (strcat "\n  A  Angle tolerance, +/- deg around 90 : " (rtos *raj:angtol* 2 1)))
  (princ "\n  Q  Done")
)

(defun raj:show-settings ( / kw done newval)
  (setq done nil)
  (while (not done)
    (raj:print-settings)
    (initget "A Q")
    (setq kw (getkword "\nOption [A/Q] <Q>: "))
    (cond
      ((= kw "A")
       (initget 6)
       (setq newval (getreal (strcat "\nAngle tolerance, > 0 and <= 45 deg <"
                                     (rtos *raj:angtol* 2 1) ">: ")))
       (cond
         ((null newval))
         ((> newval 45.0)
          (princ "\n  Must be > 0 and <= 45 deg - unchanged.")
         )
         (T (setq *raj:angtol* newval))
       )
      )
      ((or (null kw) (= kw "Q")) (setq done T))
    )
  )
)

(defun raj:get-selection ( / pss pk done)
  (setq pss (ssget "_I"))
  (if (and pss (> (sslength pss) 0))
    (sssetfirst nil nil)
    (progn
      (setq pss nil done nil)
      (while (not done)
        (initget "Settings")
        (setq pk (getpoint (strcat
          "\nSelect polylines to join at right angles (S=settings) <+/-"
          (rtos *raj:angtol* 2 1) " deg>: ")))
        (cond
          ((= pk "Settings") (raj:show-settings))
          (T (setq pss (ssget) done T))
        )
      )
    )
  )
  pss
)

(defun RAJ:EndRecs (ent entidx / recs elev out r p d wp wd)
  (setq recs (MPJC:EndRecs ent entidx))
  (setq elev (cdr (assoc 38 (entget ent))))
  (if (not elev) (setq elev 0.0))
  (setq out nil)
  (foreach r recs
    (setq p (car r) d (cadr r))
    (setq wp (trans (list (car p) (cadr p) elev) ent 0))
    (setq wd (trans (list (car d) (cdr d) 0.0) ent 0 T))
    (setq out (append out (list (list (MPJ:To2D wp) (cons (car wd) (cadr wd)) entidx))))
  )
  out
)

(defun RAJ:Cluster (ents angtol / n i m e r rr allrecs buckets key idx nk
                      recparent parent junctions jroot jgrp ra rb ang
                      njoin nwrong namb rootmap root grp clusters)
  (setq n (length ents))
  (setq parent '() i 0)
  (repeat n (setq parent (cons i parent)) (setq i (1+ i)))
  (setq parent (reverse parent))

  (setq allrecs '() m 0 i 0)
  (foreach e ents
    (foreach r (RAJ:EndRecs e i)
      (setq allrecs (append allrecs (list (list (nth 0 r) (nth 1 r) (nth 2 r) m))))
      (setq m (1+ m))
    )
    (setq i (1+ i))
  )

  (setq buckets '())
  (foreach r allrecs
    (setq key (MPJ:BucketKey (car r) *MPJ:ENDTOL*))
    (setq idx (assoc key buckets))
    (if idx
      (setq buckets (subst (cons key (cons r (cdr idx))) idx buckets))
      (setq buckets (cons (cons key (list r)) buckets))
    )
  )

  (setq recparent '() i 0)
  (repeat m (setq recparent (cons i recparent)) (setq i (1+ i)))
  (setq recparent (reverse recparent))
  (foreach r allrecs
    (setq key (MPJ:BucketKey (car r) *MPJ:ENDTOL*))
    (foreach nk (MPJ:NeighborKeys key)
      (setq idx (assoc nk buckets))
      (if idx
        (foreach rr (cdr idx)
          (if (and (/= (nth 3 rr) (nth 3 r))
                   (<= (distance (car r) (car rr)) *MPJ:ENDTOL*))
            (setq recparent (MPJ:UFUnion recparent (nth 3 r) (nth 3 rr)))
          )
        )
      )
    )
  )

  (setq junctions '())
  (foreach r allrecs
    (setq jroot (MPJ:UFFind recparent (nth 3 r)))
    (setq idx (assoc jroot junctions))
    (if idx
      (setq junctions (subst (cons jroot (cons r (cdr idx))) idx junctions))
      (setq junctions (cons (cons jroot (list r)) junctions))
    )
  )
  (setq junctions (mapcar 'cdr junctions))

  (setq njoin 0 nwrong 0 namb 0)
  (foreach jgrp junctions
    (cond
      ((< (length jgrp) 2))
      ((> (length jgrp) 2)
        (setq namb (1+ namb))
      )
      (T
        (setq ra (car jgrp) rb (cadr jgrp))
        (if (/= (caddr ra) (caddr rb))
          (progn
            (setq ang (mpjc:vec-angle (cadr ra) (cadr rb)))
            (if (and ang (<= (abs (- ang 90.0)) angtol))
              (progn
                (setq parent (MPJ:UFUnion parent (caddr ra) (caddr rb)))
                (setq njoin (1+ njoin))
              )
              (setq nwrong (1+ nwrong))
            )
          )
        )
      )
    )
  )

  (setq rootmap '() i 0)
  (while (< i n)
    (setq root (MPJ:UFFind parent i))
    (setq idx (assoc root rootmap))
    (if idx
      (setq rootmap (subst (cons root (cons i (cdr idx))) idx rootmap))
      (setq rootmap (cons (cons root (list i)) rootmap))
    )
    (setq i (1+ i))
  )
  (setq clusters '())
  (foreach grp rootmap
    (if (>= (length (cdr grp)) 2)
      (setq clusters (cons (mapcar '(lambda (k) (nth k ents)) (cdr grp)) clusters))
    )
  )
  (list clusters njoin nwrong namb)
)

(defun c:JOINRIGHTANGLES ( / ss n i ent ents nskip res clusters nj nwrong namb
                             cl joined nin oldcmdecho oldpeditaccept undoopen *error*)

  (defun *error* (msg)

    (if undoopen (vl-catch-all-apply 'command-s (list "._UNDO" "_End")))
    (if oldcmdecho (setvar "CMDECHO" oldcmdecho))
    (if oldpeditaccept (setvar "PEDITACCEPT" oldpeditaccept))
    (if (and msg (/= msg "Function cancelled") (/= msg "quit / exit abort"))
      (princ (strcat "\nJOINRIGHTANGLES error: " msg))
    )
    (princ)
  )

  (setq ss (raj:get-selection))
  (if (or (null ss) (= (sslength ss) 0))
    (princ "\nJOINRIGHTANGLES: nothing selected.")
    (progn
      (setq ents nil nskip 0 n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (if (= (cdr (assoc 0 (entget ent))) "LWPOLYLINE")
          (setq ents (append ents (list ent)))
          (setq nskip (1+ nskip))
        )
        (setq i (1+ i))
      )
      (if (< (length ents) 2)
        (princ "\nJOINRIGHTANGLES: need at least 2 LWPOLYLINEs in the selection.")
        (progn
          (setq res (RAJ:Cluster ents *raj:angtol*))
          (setq clusters (car res) nj (cadr res) nwrong (caddr res) namb (cadddr res))
          (setq joined 0 nin 0)
          (if clusters
            (progn
              (setq oldcmdecho (getvar "CMDECHO") oldpeditaccept (getvar "PEDITACCEPT"))
              (setvar "CMDECHO" 0)
              (setvar "PEDITACCEPT" 1)
              (command "._UNDO" "_Begin")
              (setq undoopen T)
              (foreach cl clusters
                (MPJ:JoinCluster cl)
                (setq joined (1+ joined) nin (+ nin (length cl)))
              )
              (command "._UNDO" "_End")
              (setq undoopen nil)
              (setvar "PEDITACCEPT" oldpeditaccept)
              (setvar "CMDECHO" oldcmdecho)
            )
          )
          (princ (strcat "\nJOINRIGHTANGLES: " (itoa nj) " right-angle junction(s) (90 +/- "
                         (rtos *raj:angtol* 2 1) " deg) joined -> " (itoa joined)
                         " chain(s) from " (itoa nin) " polyline(s); "
                         (itoa nwrong) " other touching junction(s) outside tolerance; "
                         (itoa namb) " junction(s) with 3+ endpoints skipped (ambiguous)"
                         (if (> nskip 0)
                           (strcat "; " (itoa nskip) " non-LWPOLYLINE ignored")
                           "")
                         "."))
        )
      )
    )
  )
  (setq *error* nil)
  (princ)
)

(defun c:JRA () (c:JOINRIGHTANGLES))

(princ "\nJOINRIGHTANGLES loaded. Type JOINRIGHTANGLES to run it.")
(princ)
