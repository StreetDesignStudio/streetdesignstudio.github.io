;;; PLNSPLIT.lsp
;;;
;;; Breaks polylines only at vertices farther than a set distance from
;;; both neighbors (default 40). Type S to change it.
;;;
;;; Use it: Split a long polyline into separate runs wherever its
;;; vertices are far apart.
;;;
;;; Command: PLNSPLIT
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (not (boundp '*pns:dist*)) (setq *pns:dist* 40.0))

(defun bac:dbg (msg)
  (if *bac:debug* (princ (strcat "\n[BAC] " msg)))
  (princ)
)

(defun bac:get-vertices (edata / g code val pt bulge verts)
  (setq verts '())
  (setq pt nil bulge 0.0)
  (foreach g edata
    (setq code (car g) val (cdr g))
    (cond
      ((= code 10)
        (if pt
          (setq verts (append verts (list (cons pt bulge))))
        )
        (setq pt (cons (car val) (cadr val)))
        (setq bulge 0.0)
      )
      ((= code 42)
        (setq bulge val)
      )
    )
  )
  (if pt
    (setq verts (append verts (list (cons pt bulge))))
  )
  verts
)

(defun bac:ranges (cuts n / result startidx)
  (setq result '() startidx 0)
  (foreach c cuts
    (setq result (append result (list (cons startidx c))))
    (setq startidx c)
  )
  (setq result (append result (list (cons startidx n))))
  result
)

(defun bac:ranges-closed (cuts nverts / result i j c1 c2 piece)
  (setq result '())
  (setq i 0)
  (while (< i (length cuts))
    (setq c1 (nth i cuts))
    (setq c2 (nth (if (= i (1- (length cuts))) 0 (1+ i)) cuts))
    (setq piece '())
    (setq j c1)
    (setq piece (append piece (list j)))
    (while (/= j c2)
      (setq j (if (= j (1- nverts)) 0 (1+ j)))
      (setq piece (append piece (list j)))
    )
    (setq result (append result (list piece)))
    (setq i (1+ i))
  )
  result
)

(defun bac:make-piece (edata verts s e / newlist i rec pt bulge count hdr code result)
  (setq newlist '())
  (foreach hdr edata
    (setq code (car hdr))
    (if (not (member code '(5 90 10 20 40 41 42 91 330 360 -1)))
      (setq newlist (append newlist (list hdr)))
    )
  )
  (setq count (1+ (- e s)))
  (setq newlist (append newlist (list (cons 90 count))))
  (setq i s)
  (while (<= i e)
    (setq rec (nth i verts))
    (setq pt (car rec))
    (setq bulge (cdr rec))
    (if (= i e) (setq bulge 0.0))
    (setq newlist (append newlist (list (cons 10 (list (car pt) (cdr pt))))))
    (if (not (equal bulge 0.0 1e-9))
      (setq newlist (append newlist (list (cons 42 bulge))))
    )
    (setq i (1+ i))
  )
  (bac:dbg (strcat "make-piece newlist about to entmakex: " (vl-prin1-to-string newlist)))
  (setq result (vl-catch-all-apply 'entmakex (list newlist)))
  (if (vl-catch-all-error-p result)
    (progn
      (bac:dbg (strcat "entmakex FAILED: " (vl-catch-all-error-message result)))
      nil
    )
    (progn
      (if (boundp '*bac:piece-collector*)
        (setq *bac:piece-collector* (cons result *bac:piece-collector*))
      )
      result
    )
  )
)

(defun bac:make-piece-from-indices (edata verts idxlist / newlist idx rec pt bulge count hdr code result lastidx)
  (setq newlist '())
  (foreach hdr edata
    (setq code (car hdr))
    (if (not (member code '(5 90 10 20 40 41 42 91 330 360 -1)))
      (setq newlist (append newlist (list hdr)))
    )
  )
  (setq count (length idxlist))
  (setq newlist (append newlist (list (cons 90 count))))
  (setq lastidx (nth (1- count) idxlist))
  (foreach idx idxlist
    (setq rec (nth idx verts))
    (setq pt (car rec))
    (setq bulge (cdr rec))
    (if (= idx lastidx) (setq bulge 0.0))
    (setq newlist (append newlist (list (cons 10 (list (car pt) (cdr pt))))))
    (if (not (equal bulge 0.0 1e-9))
      (setq newlist (append newlist (list (cons 42 bulge))))
    )
  )
  (bac:dbg (strcat "make-piece-from-indices newlist about to entmakex: " (vl-prin1-to-string newlist)))
  (setq result (vl-catch-all-apply 'entmakex (list newlist)))
  (if (vl-catch-all-error-p result)
    (progn
      (bac:dbg (strcat "entmakex FAILED: " (vl-catch-all-error-message result)))
      nil
    )
    (progn
      (if (boundp '*bac:piece-collector*)
        (setq *bac:piece-collector* (cons result *bac:piece-collector*))
      )
      result
    )
  )
)

(defun bac:filter-lwpolylines (ss / i cnt ent skipped kept)
  (setq kept '() skipped 0)
  (if ss
    (progn
      (setq cnt (sslength ss) i 0)
      (while (< i cnt)
        (setq ent (ssname ss i))
        (if (= (cdr (assoc 0 (entget ent))) "LWPOLYLINE")
          (setq kept (append kept (list ent)))
          (setq skipped (1+ skipped))
        )
        (setq i (1+ i))
      )
    )
  )
  (cons kept skipped)
)

(defun pns:dist2d (p1 p2 / dx dy)
  (setq dx (- (car p2) (car p1)))
  (setq dy (- (cdr p2) (cdr p1)))
  (sqrt (+ (* dx dx) (* dy dy)))
)

(defun pns:cut-indices (verts n tol / i cuts prevpt curpt nextpt dprev dnext)
  (setq cuts '() i 1)
  (while (<= i (1- n))
    (setq prevpt (car (nth (1- i) verts)))
    (setq curpt  (car (nth i verts)))
    (setq nextpt (car (nth (1+ i) verts)))
    (setq dprev (pns:dist2d prevpt curpt))
    (setq dnext (pns:dist2d curpt nextpt))
    (if (and (> dprev tol) (> dnext tol))
      (setq cuts (append cuts (list i)))
    )
    (setq i (1+ i))
  )
  cuts
)

(defun pns:cut-indices-closed (verts nverts tol / i iprev inext cuts prevpt curpt nextpt dprev dnext)
  (setq cuts '() i 0)
  (while (< i nverts)
    (setq iprev (if (= i 0) (1- nverts) (1- i)))
    (setq inext (if (= i (1- nverts)) 0 (1+ i)))
    (setq prevpt (car (nth iprev verts)))
    (setq curpt  (car (nth i verts)))
    (setq nextpt (car (nth inext verts)))
    (setq dprev (pns:dist2d prevpt curpt))
    (setq dnext (pns:dist2d curpt nextpt))
    (if (and (> dprev tol) (> dnext tol))
      (setq cuts (append cuts (list i)))
    )
    (setq i (1+ i))
  )
  cuts
)

(defun pns:run-open (ent edata / verts n cuts ranges piece s e pieces)
  (setq verts (bac:get-vertices edata))
  (setq n (1- (length verts)))
  (if (< n 1)
    (cons 'skip "fewer than 2 vertices")
    (progn
      (setq cuts (pns:cut-indices verts n *pns:dist*))
      (if (null cuts)
        (cons 'skip "no isolated vertices at this distance")
        (progn
          (setq ranges (bac:ranges cuts n))
          (setq pieces '())
          (foreach r ranges
            (setq s (car r) e (cdr r))
            (if (> e s)
              (progn
                (setq piece (bac:make-piece edata verts s e))
                (if piece (setq pieces (append pieces (list piece))))
              )
            )
          )
          (if (> (length pieces) 0)
            (progn
              (entdel ent)
              (cons 'split (length pieces))
            )
            (cons 'skip "no pieces were built -- original left untouched")
          )
        )
      )
    )
  )
)

(defun pns:run-closed (ent edata / verts nverts cuts pieces-idx piece pieces)
  (setq verts (bac:get-vertices edata))
  (setq nverts (length verts))
  (if (< nverts 3)
    (cons 'skip "closed polyline has fewer than 3 vertices")
    (progn
      (setq cuts (pns:cut-indices-closed verts nverts *pns:dist*))
      (if (< (length cuts) 2)
        (cons 'skip "fewer than 2 isolated vertices -- ring left closed")
        (progn
          (setq pieces-idx (bac:ranges-closed cuts nverts))
          (setq pieces '())
          (foreach idxlist pieces-idx
            (setq piece (bac:make-piece-from-indices edata verts idxlist))
            (if piece (setq pieces (append pieces (list piece))))
          )
          (if (> (length pieces) 0)
            (progn
              (entdel ent)
              (cons 'split (length pieces))
            )
            (cons 'skip "no pieces were built -- original left untouched")
          )
        )
      )
    )
  )
)

(defun pns:run (ent / edata closedflag)
  (setq edata (entget ent))
  (setq closedflag (boole 1 (cdr (assoc 70 edata)) 1))
  (if (= closedflag 1)
    (pns:run-closed ent edata)
    (pns:run-open ent edata)
  )
)

(defun pns:print-settings ( / )
  (princ "\n--- PLNSPLIT SETTINGS ---")
  (princ (strcat "\n  D  Isolation distance, ft (cut only if BOTH neighbors are farther than this) : "
                 (rtos *pns:dist* 2 2)))
  (princ "\n  Q  Done")
)

(defun pns:show-settings ( / kw newval done)
  (setq done nil)
  (while (not done)
    (pns:print-settings)
    (initget "D Q")
    (setq kw (getkword "\nOption [D/Q] <Q>: "))
    (cond
      ((= kw "D")
       (initget 6)
       (setq newval (getdist (strcat "\nIsolation distance <" (rtos *pns:dist* 2 2) ">: ")))
       (if newval (setq *pns:dist* newval))
      )
      ((or (null kw) (= kw "Q")) (setq done T))
    )
  )
)

(defun pns:get-selection ( / pss pk done)
  (setq pss (ssget "_I"))
  (if (and pss (> (sslength pss) 0))
    (sssetfirst nil nil)
    (progn
      (setq pss nil done nil)
      (while (not done)
        (initget "Settings")
        (setq pk (getpoint (strcat
          "\nSelect LWPOLYLINE(s) to split at isolated vertices (S=settings) <dist "
          (rtos *pns:dist* 2 2) ">: ")))
        (cond
          ((= pk "Settings") (pns:show-settings))
          (T (setq pss (ssget) done T))
        )
      )
    )
  )
  pss
)

(defun c:PLNSPLIT ( / ss filtered ents skipped-nonpoly ent result
                 total-split total-pieces total-skip total-err i n)

  (setq ss (pns:get-selection))

  (if (or (null ss) (= (sslength ss) 0))
    (princ "\nNothing selected.")
    (progn
      (setq filtered (bac:filter-lwpolylines ss))
      (setq ents (car filtered))
      (setq skipped-nonpoly (cdr filtered))

      (if (= (length ents) 0)
        (princ "\nNo LWPOLYLINEs in selection -- nothing to do.")
        (progn
          (setq total-split 0 total-pieces 0 total-skip 0 total-err 0)
          (setq n (length ents) i 0)
          (while (< i n)
            (setq ent (nth i ents))
            (setq result (vl-catch-all-apply 'pns:run (list ent)))
            (cond
              ((vl-catch-all-error-p result)
                (setq total-err (1+ total-err))
                (princ (strcat "\nPLNSPLIT error on entity " (itoa i) ": "
                  (vl-catch-all-error-message result)))
              )
              ((eq (car result) 'split)
                (setq total-split (1+ total-split))
                (setq total-pieces (+ total-pieces (cdr result)))
              )
              ((eq (car result) 'skip)
                (setq total-skip (1+ total-skip))
              )
            )
            (setq i (1+ i))
          )
          (princ (strcat "\nPLNSPLIT: " (itoa total-split) " polyline(s) split into "
            (itoa total-pieces) " piece(s) at isolation distance " (rtos *pns:dist* 2 2)
            "'; " (itoa total-skip) " unchanged; " (itoa total-err) " error(s)."))
          (if (> skipped-nonpoly 0)
            (princ (strcat " " (itoa skipped-nonpoly) " non-LWPOLYLINE entit"
              (if (= skipped-nonpoly 1) "y" "ies") " in selection ignored."))
          )
        )
      )
    )
  )
  (princ)
)

(princ "\nPLNSPLIT loaded. Type PLNSPLIT to run it.")
(princ)
