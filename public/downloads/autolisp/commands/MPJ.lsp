;;; MPJ.lsp
;;;
;;; Joins any number of separate chains in one selection wherever
;;; endpoints meet. Single lines and arcs are converted to polylines.
;;;
;;; Use it: Join hundreds of short pieces, such as linework from a
;;; converted PDF, into clean polylines in one pick. JOIN handles
;;; simple cases; MPJ also converts loose lines and arcs as it goes.
;;;
;;; Command: MPJ
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *MPJ:ENDTOL*  0.1)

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

(defun MPJ:ToPline (ent)
  (command "_.PEDIT" ent)
  (repeat 3
    (if (> (getvar "CMDACTIVE") 0) (command ""))
  )
  T
)

(defun MPJS:EndPts (ent / edata etype closed vlist)
  (setq edata (entget ent))
  (setq etype (cdr (assoc 0 edata)))
  (cond
    ((= etype "LINE")
     (list (MPJ:To2D (trans (cdr (assoc 10 edata)) ent 0))
           (MPJ:To2D (trans (cdr (assoc 11 edata)) ent 0))))
    ((= etype "ARC")
     (list (MPJ:To2D (MPJ:ArcEndPt ent edata 0)) (MPJ:To2D (MPJ:ArcEndPt ent edata 1))))
    ((= etype "LWPOLYLINE")
     (setq closed (= 1 (logand 1 (cdr (assoc 70 edata)))))
     (if closed
       nil
       (progn
         (setq vlist '())
         (foreach pr edata
           (if (= (car pr) 10) (setq vlist (cons (MPJ:To2D (trans (cdr pr) ent 0)) vlist)))
         )
         (setq vlist (reverse vlist))
         (if (>= (length vlist) 2)
           (list (car vlist) (last vlist))
           nil
         )
       )
     ))
    (T nil)
  )
)

(defun MPJS:Cluster (ss / n i ent recs allrecs buckets key idx
                        parent root grp rootmap clusters nk r rr)
  (setq n (sslength ss))
  (setq parent '())
  (setq i 0)
  (repeat n (setq parent (cons i parent)) (setq i (1+ i)))
  (setq parent (reverse parent))

  (setq allrecs '())
  (setq i 0)
  (while (< i n)
    (setq ent (ssname ss i))
    (setq recs (MPJS:EndPts ent))
    (foreach pt recs
      (setq allrecs (append allrecs (list (list pt i))))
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

  (foreach r allrecs
    (setq key (MPJ:BucketKey (car r) *MPJ:ENDTOL*))
    (foreach nk (MPJ:NeighborKeys key)
      (setq idx (assoc nk buckets))
      (if idx
        (foreach rr (cdr idx)
          (if (and (/= (cadr rr) (cadr r))
                   (<= (distance (car r) (car rr)) *MPJ:ENDTOL*))
            (setq parent (MPJ:UFUnion parent (cadr r) (cadr rr)))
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
  clusters
)

(defun c:MPJ ( / ss n clusters cl joinable singles converted
                 joined oldcmdecho oldpeditaccept *error*)

  (defun *error* (msg)
    (setvar "CMDECHO" 1)
    (if oldpeditaccept (setvar "PEDITACCEPT" oldpeditaccept))
    (if (and msg (/= msg "Function cancelled") (/= msg "quit / exit abort"))
      (princ (strcat "\nMPJ error: " msg))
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
    (princ "\nMPJ: nothing selected.")
    (progn
      (setq n (sslength ss))
      (if (< n 1)
        (princ "\nMPJ: nothing selected.")
        (progn
          (setq oldcmdecho (getvar "CMDECHO"))
          (setq oldpeditaccept (getvar "PEDITACCEPT"))
          (setvar "CMDECHO" 0)
          (setvar "PEDITACCEPT" 1)

          (command "._UNDO" "_Begin")

          (setq clusters (MPJS:Cluster ss))

          (setq converted 0)
          (foreach cl clusters
            (if (and (= (length cl) 1)
                     (member (cdr (assoc 0 (entget (car cl)))) '("LINE" "ARC")))
              (progn
                (MPJ:ToPline (car cl))
                (setq converted (1+ converted))
              )
            )
          )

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

          (princ "\n--- MPJ summary ---")
          (princ (strcat "\n  Singletons made polylines: " (itoa converted)))
          (princ (strcat "\n  Entities selected:      " (itoa n)))
          (princ (strcat "\n  Clusters found:         " (itoa (length clusters))))
          (princ (strcat "\n  Clusters joined:        " (itoa joined)))
          (princ (strcat "\n  Singletons skipped:     " (itoa (length singles))))
          (princ (strcat "\n  Resulting polylines:    " (itoa (+ joined (length singles)))))
          (princ)
        )
      )
    )
  )

  (setq *error* nil)
  (princ)
)

(princ "\nMPJ loaded. Type MPJ to run it.")
(princ)
