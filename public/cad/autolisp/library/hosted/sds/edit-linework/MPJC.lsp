;;; MPJC.lsp
;;;
;;; Like MPJ, but only joins through a junction when the angle is 150
;;; degrees or flatter, so sharp corners stay separate.
;;;
;;; Use it: Same as MPJ when sharp corners must stay as separate
;;; polylines.
;;;
;;; Command: MPJC
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *MPJ:ENDTOL*  0.1)

(setq *MPJC:MINANG*  150.0)

(setq *MPJC:TRACE* nil)

(setq *MPJC:TRACELOG* nil)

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

(defun MPJC:Cluster (ss / n i ent recs allrecs buckets key idx
                       parent m recparent jroot junctions
                       jgrp best bestang ra rb ang rejected
                       clusters rootmap root grp nk r rr idx2
                       etype)
  (setq n (sslength ss))
  (setq parent '())
  (setq i 0)
  (repeat n (setq parent (cons i parent)) (setq i (1+ i)))
  (setq parent (reverse parent))

  (setq allrecs '())
  (setq i 0)
  (setq idx2 0)
  (while (< i n)
    (setq ent (ssname ss i))
    (setq etype (cdr (assoc 0 (entget ent))))
    (setq recs (MPJC:EndRecs ent i))
    (if *MPJC:TRACE*
      (setq *MPJC:TRACELOG* (append *MPJC:TRACELOG*
        (list (strcat "ENT[" (itoa i) "] " (vl-prin1-to-string ent)
                      " type=" etype
                      "  endpoints=" (itoa (length recs))
                      (if (= (length recs) 0) "  (NO FREE ENDPOINTS -- forced singleton: closed poly or unsupported type)" ""))))))
    (foreach r recs
      (setq allrecs (append allrecs (list (list (nth 0 r) (nth 1 r) (nth 2 r) idx2))))
      (setq idx2 (1+ idx2))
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

  (setq m (length allrecs))
  (setq recparent '())
  (setq i 0)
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

  (setq rejected 0)
  (foreach jgrp junctions
    (if (>= (length jgrp) 2)
      (progn
        (setq best nil bestang -1.0)
        (setq i 0)
        (while (< i (length jgrp))
          (setq ra (nth i jgrp))
          (setq idx (1+ i))
          (while (< idx (length jgrp))
            (setq rb (nth idx jgrp))
            (if (/= (caddr ra) (caddr rb))
              (progn
                (setq ang (mpjc:vec-angle (cadr ra) (cadr rb)))
                (if *MPJC:TRACE*
                  (setq *MPJC:TRACELOG* (append *MPJC:TRACELOG*
                    (list (strcat "  JUNCTION pair: ent[" (itoa (caddr ra)) "] <-> ent["
                                  (itoa (caddr rb)) "]  angle="
                                  (if ang (rtos ang 2 2) "degenerate") " deg")))))
                (if (and ang (> ang bestang))
                  (setq bestang ang best (list ra rb))
                )
              )
            )
            (setq idx (1+ idx))
          )
          (setq i (1+ i))
        )
        (if (and best (>= bestang *MPJC:MINANG*))
          (progn
            (setq parent (MPJ:UFUnion parent (caddr (car best)) (caddr (cadr best))))
            (if *MPJC:TRACE*
              (setq *MPJC:TRACELOG* (append *MPJC:TRACELOG*
                (list (strcat "  -> JOIN: ent[" (itoa (caddr (car best))) "] <-> ent["
                              (itoa (caddr (cadr best))) "]  winning angle="
                              (rtos bestang 2 2) " deg (>= " (rtos *MPJC:MINANG* 2 0) ")")))))
          )
          (progn
            (setq rejected (1+ rejected))
            (if *MPJC:TRACE*
              (setq *MPJC:TRACELOG* (append *MPJC:TRACELOG*
                (list (strcat "  -> REJECTED (corner): best angle="
                              (if best (rtos bestang 2 2) "n/a -- no valid pair")
                              " deg, threshold=" (rtos *MPJC:MINANG* 2 0))))))
          )
        )
      )
    )
  )

  (setq rootmap '())
  (setq i 0)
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
    (setq clusters (cons (mapcar '(lambda (k) (ssname ss k)) (cdr grp)) clusters))
  )
  (cons clusters rejected)
)

(defun c:MPJC ( / ss n clres clusters rejected cl joinable singles
                 joined oldcmdecho oldpeditaccept *error*)

  (defun *error* (msg)
    (setvar "CMDECHO" 1)
    (if oldpeditaccept (setvar "PEDITACCEPT" oldpeditaccept))
    (if (and msg (/= msg "Function cancelled") (/= msg "quit / exit abort"))
      (princ (strcat "\nMPJC error: " msg))
    )
    (princ)
  )

  (setq ss (ssget "_I"))
  (if (or (null ss) (= (sslength ss) 0))
    (progn
      (princ "\nSelect geometry to join (window/crossing or picks): ")
      (setq ss (ssget))
    )
  )

  (if (or (null ss) (= (sslength ss) 0))
    (princ "\nMPJC: nothing selected.")
    (progn
      (setq n (sslength ss))
      (if (< n 2)
        (princ "\nMPJC: need at least 2 entities to join.")
        (progn
          (setq oldcmdecho (getvar "CMDECHO"))
          (setq oldpeditaccept (getvar "PEDITACCEPT"))
          (setvar "CMDECHO" 0)
          (setvar "PEDITACCEPT" 1)

          (command "._UNDO" "_Begin")

          (setq clres (MPJC:Cluster ss))
          (setq clusters (car clres))
          (setq rejected (cdr clres))

          (setq joinable '() singles '())
          (foreach cl clusters
            (if (>= (length cl) 2)
              (setq joinable (cons cl joinable))
              (setq singles (cons cl singles))
            )
          )

          (setq joined 0)
          (foreach cl joinable
            (MPJ:JoinCluster cl)
            (setq joined (1+ joined))
          )

          (command "._UNDO" "_End")

          (setvar "PEDITACCEPT" oldpeditaccept)
          (setvar "CMDECHO" oldcmdecho)

          (princ "\n--- MPJC summary ---")
          (princ (strcat "\n  Entities selected:      " (itoa n)))
          (princ (strcat "\n  Clusters found:         " (itoa (length clusters))))
          (princ (strcat "\n  Clusters joined:        " (itoa joined)))
          (princ (strcat "\n  Singletons skipped:     " (itoa (length singles))))
          (princ (strcat "\n  Corners rejected (<"
                          (rtos *MPJC:MINANG* 2 0) " deg): " (itoa rejected)))
          (princ (strcat "\n  Resulting polylines:    " (itoa (+ joined (length singles)))))
          (princ)
        )
      )
    )
  )

  (setq *error* nil)
  (princ)
)

(princ "\nMPJC loaded. Type MPJC to run it.")
(princ)
