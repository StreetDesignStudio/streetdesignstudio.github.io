;;; BRKATANGLES.lsp
;;;
;;; Like BAC with an adjustable angle cutoff (default 150 degrees).
;;; Type S to change it.
;;;
;;; Use it: Same as BAC for gentler bends.
;;;
;;; Command: BRKATANGLES   Aliases: BRKANG, BREAKATANGLES
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (not (boundp '*braa:angle*)) (setq *braa:angle* 150.0))

(defun bac:dbg (msg)
  (if *bac:debug* (princ (strcat "\n[BAC] " msg)))
  (princ)
)

(defun bac:acos (x / s)
  (setq x (cond ((> x 1.0) 1.0) ((< x -1.0) -1.0) (t x)))
  (setq s (sqrt (- 1.0 (* x x))))
  (atan s x)
)

(defun bac:pi () 3.14159265358979323846)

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

(defun bac:vec-angle (v1 v2 / d1 d2 dot cosang)
  (setq d1 (sqrt (+ (* (car v1) (car v1)) (* (cdr v1) (cdr v1)))))
  (setq d2 (sqrt (+ (* (car v2) (car v2)) (* (cdr v2) (cdr v2)))))
  (if (or (< d1 1e-9) (< d2 1e-9))
    nil
    (progn
      (setq dot (+ (* (car v1) (car v2)) (* (cdr v1) (cdr v2))))
      (setq cosang (/ dot (* d1 d2)))
      (if (> cosang 1.0) (setq cosang 1.0))
      (if (< cosang -1.0) (setq cosang -1.0))
      (/ (* (bac:acos cosang) 180.0) (bac:pi))
    )
  )
)

(defun bac:interior-angle-line-line (prev cur next / v1 v2)
  (setq v1 (cons (- (car prev) (car cur)) (- (cdr prev) (cdr cur))))
  (setq v2 (cons (- (car next) (car cur)) (- (cdr next) (cdr cur))))
  (bac:vec-angle v1 v2)
)

(defun bac:arc-tangent-dir (a b bulge whichend / chord clen theta half rot cosr sinr cx cy)
  (setq chord (cons (- (car b) (car a)) (- (cdr b) (cdr a))))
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

(defun bac:vertex-is-corner (prevpt curpt nextpt bprev bcur cutoff eps label
                              / straightprev straightcur ang v1 v2 tan iscorner)
  (setq straightprev (equal bprev 0.0 eps))
  (setq straightcur  (equal bcur 0.0 eps))
  (setq iscorner nil)
  (cond
    ((and (not straightprev) (not straightcur))
      (progn
        (setq tan (bac:arc-tangent-dir prevpt curpt bprev 'end))
        (setq v1 (if tan (cons (- (car tan)) (- (cdr tan))) nil))
        (setq v2 (bac:arc-tangent-dir curpt nextpt bcur 'start))
        (setq ang (if (and v1 v2) (bac:vec-angle v1 v2) nil))
        (if (and ang (< ang (+ cutoff eps)))
          (progn
            (setq iscorner T)
            (bac:dbg (strcat label ": arc-arc tangent angle " (rtos ang 2 2) " deg -> CUT"))
          )
          (bac:dbg (strcat label ": arc-arc tangent angle "
            (if ang (rtos ang 2 2) "degenerate") " deg -> no cut"))
        )
      )
    )
    ((and straightprev straightcur)
      (setq ang (bac:interior-angle-line-line prevpt curpt nextpt))
      (if (and ang (< ang (+ cutoff eps)))
        (progn
          (setq iscorner T)
          (bac:dbg (strcat label ": line-line interior " (rtos ang 2 2) " deg -> CUT"))
        )
        (bac:dbg (strcat label ": line-line interior "
          (if ang (rtos ang 2 2) "degenerate") " deg -> no cut"))
      )
    )
    (t
      (progn
        (if straightprev
          (progn
            (setq v1 (cons (- (car prevpt) (car curpt)) (- (cdr prevpt) (cdr curpt))))
            (setq v2 (bac:arc-tangent-dir curpt nextpt bcur 'start))
          )
          (progn
            (setq v1 (cons (- (car nextpt) (car curpt)) (- (cdr nextpt) (cdr curpt))))
            (setq tan (bac:arc-tangent-dir prevpt curpt bprev 'end))
            (if tan (setq v2 (cons (- (car tan)) (- (cdr tan)))) (setq v2 nil))
          )
        )
        (setq ang (if v2 (bac:vec-angle v1 v2) nil))
        (if (and ang (< ang (+ cutoff eps)))
          (progn
            (setq iscorner T)
            (bac:dbg (strcat label ": line-arc tangent angle " (rtos ang 2 2) " deg -> CUT"))
          )
          (bac:dbg (strcat label ": line-arc tangent angle "
            (if ang (rtos ang 2 2) "degenerate") " deg -> no cut"))
        )
      )
    )
  )
  iscorner
)

(defun bac:cut-indices (verts n thresh tol / i cuts bprev bcur prevpt curpt nextpt eps cutoff)
  (setq eps 1e-9)
  (setq cutoff (+ thresh tol))
  (setq cuts '() i 1)
  (while (<= i (1- n))
    (setq bprev (cdr (nth (1- i) verts)))
    (setq bcur  (cdr (nth i verts)))
    (setq prevpt (car (nth (1- i) verts)))
    (setq curpt  (car (nth i verts)))
    (setq nextpt (car (nth (1+ i) verts)))
    (if (bac:vertex-is-corner prevpt curpt nextpt bprev bcur cutoff eps (strcat "vtx " (itoa i)))
      (setq cuts (append cuts (list i)))
    )
    (setq i (1+ i))
  )
  cuts
)

(defun bac:cut-indices-closed (verts nverts thresh tol / i iprev inext cuts bprev bcur prevpt curpt nextpt eps cutoff)
  (setq eps 1e-9)
  (setq cutoff (+ thresh tol))
  (setq cuts '() i 0)
  (while (< i nverts)
    (setq iprev (if (= i 0) (1- nverts) (1- i)))
    (setq inext (if (= i (1- nverts)) 0 (1+ i)))
    (setq bprev (cdr (nth iprev verts)))
    (setq bcur  (cdr (nth i verts)))
    (setq prevpt (car (nth iprev verts)))
    (setq curpt  (car (nth i verts)))
    (setq nextpt (car (nth inext verts)))
    (if (bac:vertex-is-corner prevpt curpt nextpt bprev bcur cutoff eps (strcat "vtx " (itoa i) " (closed)"))
      (setq cuts (append cuts (list i)))
    )
    (setq i (1+ i))
  )
  cuts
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

(defun bac:dedupe-verts (verts closedp / out v pa pb)
  (setq out nil)
  (foreach v verts
    (if out
      (progn
        (setq pa (car v) pb (car (car out)))
        (if (and (equal (car pa) (car pb) 1e-6) (equal (cdr pa) (cdr pb) 1e-6))
          (setq out (cons v (cdr out)))
          (setq out (cons v out))
        )
      )
      (setq out (list v))
    )
  )
  (setq out (reverse out))
  (if (and closedp (> (length out) 1))
    (progn
      (setq pa (car (car out)) pb (car (last out)))
      (if (and (equal (car pa) (car pb) 1e-6) (equal (cdr pa) (cdr pb) 1e-6))
        (setq out (reverse (cdr (reverse out))))
      )
    )
  )
  out
)

(defun bac:run (ent / edata closedflag)
  (setq edata (entget ent))
  (setq closedflag (boole 1 (cdr (assoc 70 edata)) 1))
  (if (= closedflag 1)
    (bac:run-closed ent edata)
    (bac:run-open ent edata)
  )
)

(defun bac:run-open (ent edata / verts n cuts ranges piece s e pieces)
  (setq verts (bac:dedupe-verts (bac:get-vertices edata) nil))
  (setq n (1- (length verts)))
  (bac:dbg (strcat "vertex count (0-based end idx): " (itoa n)))

  (if (< n 1)
    (cons 'skip "fewer than 2 vertices")
    (progn
      (setq cuts (bac:cut-indices verts n *bac:corner-threshold* *bac:angle-tol*))

      (if (null cuts)
        (cons 'skip "no corners found")
        (progn
          (setq ranges (bac:ranges cuts n))
          (bac:dbg (strcat "piece count: " (itoa (length ranges))))

          (setq pieces '())
          (foreach r ranges
            (setq s (car r) e (cdr r))
            (if (> e s)
              (progn
                (setq piece (bac:make-piece edata verts s e))
                (if piece
                  (setq pieces (append pieces (list piece)))
                  (bac:dbg (strcat "WARNING: failed to build piece for vertex range "
                    (itoa s) "-" (itoa e)))
                )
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

(defun bac:run-closed (ent edata / verts nverts cuts pieces-idx piece s e pieces)
  (setq verts (bac:dedupe-verts (bac:get-vertices edata) T))
  (setq nverts (length verts))
  (bac:dbg (strcat "closed vertex count: " (itoa nverts)))

  (if (< nverts 3)
    (cons 'skip "closed polyline has fewer than 3 vertices")
    (progn
      (setq cuts (bac:cut-indices-closed verts nverts *bac:corner-threshold* *bac:angle-tol*))
      (bac:dbg (strcat "closed cut count: " (itoa (length cuts))))

      (if (< (length cuts) 2)
        (cons 'skip "fewer than 2 qualifying corners -- ring left closed")
        (progn
          (setq pieces-idx (bac:ranges-closed cuts nverts))
          (bac:dbg (strcat "piece count: " (itoa (length pieces-idx))))

          (setq pieces '())
          (foreach idxlist pieces-idx
            (setq piece (bac:make-piece-from-indices edata verts idxlist))
            (if piece
              (setq pieces (append pieces (list piece)))
              (bac:dbg (strcat "WARNING: failed to build closed-ring piece for indices "
                (vl-prin1-to-string idxlist)))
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

(defun braa:print-settings ( / )
  (princ "\n--- BRKATANGLES SETTINGS ---")
  (princ (strcat "\n  A  Corner angle cutoff, deg (cuts at/below this) : "
                 (rtos *braa:angle* 2 1)))
  (princ "\n  Q  Done")
)

(defun braa:show-settings ( / kw done newval)
  (setq done nil)
  (while (not done)
    (braa:print-settings)
    (initget "A Q")
    (setq kw (getkword "\nOption [A/Q] <Q>: "))
    (cond
      ((= kw "A")
       (initget 6)
       (setq newval (getreal (strcat "\nCorner angle cutoff, 0-180 deg <"
                                     (rtos *braa:angle* 2 1) ">: ")))
       (cond
         ((null newval))
         ((or (<= newval 0.0) (> newval 180.0))
          (princ "\n  Must be > 0 and <= 180 deg - unchanged.")
         )
         (T (setq *braa:angle* newval))
       )
      )
      ((or (null kw) (= kw "Q")) (setq done T))
    )
  )
)

(defun braa:get-selection ( / pss pk done)
  (setq pss (ssget "_I"))
  (if (and pss (> (sslength pss) 0))
    (sssetfirst nil nil)
    (progn
      (setq pss nil done nil)
      (while (not done)
        (initget "Settings")
        (setq pk (getpoint (strcat
          "\nSelect LWPOLYLINE(s) to break at corners (S=settings) <angle "
          (rtos *braa:angle* 2 1) ">: ")))
        (cond
          ((= pk "Settings") (braa:show-settings))
          (T (setq pss (ssget) done T))
        )
      )
    )
  )
  pss
)

(defun C:BRKATANGLES ( / ss filtered ents skipped-nonpoly ent result
                 total-split total-pieces total-skip total-err i n)

  (setq *bac:debug* nil)
  (setq *bac:corner-threshold* *braa:angle*)
  (setq *bac:angle-tol* 0.0)

  (setq ss (braa:get-selection))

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
            (setq result (vl-catch-all-apply 'bac:run (list ent)))
            (cond
              ((vl-catch-all-error-p result)
                (setq total-err (1+ total-err))
                (princ (strcat "\nBRKATANGLES error on entity " (itoa i) ": "
                  (vl-catch-all-error-message result)))
              )
              ((eq (car result) 'split)
                (setq total-split (1+ total-split))
                (setq total-pieces (+ total-pieces (cdr result)))
              )
              ((eq (car result) 'skip)
                (setq total-skip (1+ total-skip))
                (bac:dbg (strcat "entity " (itoa i) " skipped: " (cdr result)))
              )
            )
            (setq i (1+ i))
          )
          (princ (strcat "\nBRKATANGLES: " (itoa total-split) " polyline(s) split into "
            (itoa total-pieces) " piece(s); " (itoa total-skip)
            " unchanged (no bend at/below " (rtos *braa:angle* 2 1) " deg cutoff); "
            (itoa total-err) " error(s)."))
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

(defun c:BRKANG () (c:BRKATANGLES))

(defun c:BREAKATANGLES () (c:BRKATANGLES))

(princ "\nBRKATANGLES loaded. Type BRKATANGLES to run it.")
(princ)
