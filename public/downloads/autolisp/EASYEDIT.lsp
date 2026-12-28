;;; EASYEDIT.lsp
;;;
;;; Break, join, split, divide and resize polylines, build offset
;;; helpers, and create, copy and manage blocks.
;;;
;;; COMMANDS (aliases in brackets)
;;;   BREAK
;;;     BRKALL [BRKA, BREAKALL] - Break at intersections
;;;     BRKSPINE [BRKSPN] - Break at intersections, keep longest
;;;     BAC - Break polylines at tight corners
;;;     BRKATANGLES [BRKANG, BREAKATANGLES] - Break at corners, set angle
;;;     CURVEBREAK [CRVBRK] - Break at straight-curve changes
;;;     SUPERBREAK [SUPBRK] - Corner break, then intersection break
;;;     PLSPLIT - Split polyline at every vertex
;;;     PLNSPLIT - Split at isolated vertices
;;;   JOIN AND RESHAPE
;;;     MPJ - Join by touching endpoints
;;;     MPJC - Join, keep sharp corners
;;;     JOINRIGHTANGLES [JRA] - Join at right-angle corners
;;;     MPM - Lines and arcs to polylines
;;;     SHARPCORNERS [SHCRN] - Remove small fillets
;;;     CURVETOSTRAIGHT [CR2S] - Straighten one curved segment
;;;     NEWLENGTH - Resize straight polylines
;;;     PLDIVIDE [PDIV] - Divide a polyline into equal parts
;;;     CHORD - Replace polylines with chords
;;;     MIDPOINTCONNECT [MDPC] - Polyline through midpoints
;;;     RNDCAP [CAP] - Round cap between two ends
;;;   OFFSET AND OUTLINE
;;;     TWINOFFSET [TWOFF] - Parallel lines along a baseline
;;;     BOXBOUND - Offset box around a selection
;;;     BOXBOUNDCFG - BOXBOUND settings
;;;     VP2PL - Viewport boundary to polyline
;;;     COPYINPLACE [CIP] - Copy in place to current layer
;;;     PLOUTLINE [PLO] - Outline wide polylines
;;;     PLOUTLINECFG - PLOUTLINE settings
;;;   BLOCKS
;;;     BLKZERO [B0] - Block on layer 0, ByBlock color
;;;     EZBLKZERO [EZBZ] - BLKZERO with an automatic base point
;;;     BN0 - Block on layer 0, keep colors
;;;     DYNROTBLOCK [DRB] - Block with a rotation grip
;;;     COLBBB [BBB] - Block contents to ByBlock color
;;;     CB - Copy a block as a new definition
;;;     RB - Rename one block reference
;;;     BLKXP - Explode blocks to fills and lines
;;;     BLKMRG [BMRG] - Merge block references into one block
;;;     BLOCKCAPS [BCAPS] - Block names in capitals
;;;
;;; Type EASYEDIT (or EASYED) for a numbered menu of every command.
;;; Load with APPLOAD, or add this file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun BA:layer-locked-p (ent / lyr e)
  (setq lyr (cdr (assoc 8 (entget ent))))
  (setq e (tblobjname "LAYER" lyr))
  (and e (= 4 (logand 4 (cdr (assoc 70 (entget e))))))
)

(defun BA:filter-supported (ss / ssout i ent etype)
  (setq ssout (ssadd))
  (if ss
    (progn
      (setq i 0)
      (repeat (sslength ss)
        (setq ent (ssname ss i))
        (setq etype (cdr (assoc 0 (entget ent))))
        (if (member etype '("LINE" "ARC" "LWPOLYLINE"))
          (ssadd ent ssout)
        )
        (setq i (1+ i))
      )
    )
  )
  ssout
)

(defun BA:get-interpts (obj1 obj2 / result pts)
  (setq result (vl-catch-all-apply
                 'vlax-safearray->list
                 (list (vlax-variant-value (vla-intersectwith obj1 obj2 acextendnone)))
               ))
  (if (vl-catch-all-error-p result)
    nil
    (BA:list->3pt result)
  )
)

(defun BA:list->3pt (flat / out)
  (setq out nil)
  (while flat
    (setq out (cons (list (car flat) (cadr flat) (caddr flat)) out))
    (setq flat (cdddr flat))
  )
  (reverse out)
)

(defun BA:break-entity-at-points (ent ptlist / obj tagged p param dupe out cnt wcspt)
  (setq obj (vlax-ename->vla-object ent))

  (setq tagged nil)
  (foreach p ptlist
    (setq param (vl-catch-all-apply 'vlax-curve-getparamatpoint (list obj p)))
    (if (not (vl-catch-all-error-p param))
      (progn
        (setq dupe nil)
        (foreach existing tagged
          (if (equal (car existing) param 1e-9) (setq dupe T))
        )
        (if (not dupe)
          (setq tagged (cons (cons param p) tagged))
        )
      )
    )
  )

  (setq tagged (vl-sort tagged '(lambda (a b) (> (car a) (car b)))))

  (setq cnt 0)
  (foreach entry tagged
    (setq wcspt (trans (cdr entry) 0 1))
    (command "._break" ent "_non" wcspt "_non" wcspt)
    (setq cnt (1+ cnt))
  )
  cnt
)

(defun C:BRKALL ( / *error* ss ssf objs i j n obj1 obj2 pts ptmap ent existing brkcount entcount cmdecho undo-open)

  (defun *error* (msg)
    (if undo-open
      (vl-catch-all-apply 'command-s (list "._undo" "_end")))
    (if cmdecho (setvar "CMDECHO" cmdecho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nBRKALL error: " msg)))
    (princ))

  (setq ss (ssget "_I"))
  (if ss
    (sssetfirst nil nil)
    (progn
      (prompt "\nSelect LINE/ARC/LWPOLYLINE objects to break at intersections: ")
      (setq ss (ssget))
    )
  )

  (setq ssf (BA:filter-supported ss))
  (setq entcount (sslength ssf))

  (if (= entcount 0)
    (princ "\nNO LINE/ARC/LWPOLYLINE ENTITIES IN SELECTION.")
    (progn
      (setq cmdecho (getvar "CMDECHO"))
      (setvar "CMDECHO" 0)
      (command "._undo" "_begin")
      (setq undo-open T)

      (setq objs nil)
      (setq i 0)
      (repeat entcount
        (setq ent (ssname ssf i))
        (setq objs (cons (cons ent (vlax-ename->vla-object ent)) objs))
        (setq i (1+ i))
      )
      (setq objs (reverse objs))

      (setq ptmap nil)
      (setq n (length objs))
      (setq i 0)
      (repeat n
        (setq j (1+ i))
        (repeat (- n i 1)
          (setq obj1 (nth i objs))
          (setq obj2 (nth j objs))
          (setq pts (BA:get-interpts (cdr obj1) (cdr obj2)))
          (if pts
            (progn
              (setq existing (assoc (car obj1) ptmap))
              (if existing
                (setq ptmap (subst (cons (car obj1) (append (cdr existing) pts)) existing ptmap))
                (setq ptmap (cons (cons (car obj1) pts) ptmap))
              )
              (setq existing (assoc (car obj2) ptmap))
              (if existing
                (setq ptmap (subst (cons (car obj2) (append (cdr existing) pts)) existing ptmap))
                (setq ptmap (cons (cons (car obj2) pts) ptmap))
              )
            )
          )
          (setq j (1+ j))
        )
        (setq i (1+ i))
      )

      (setq brkcount 0)
      (foreach entry ptmap
        (setq brkcount (+ brkcount (BA:break-entity-at-points (car entry) (cdr entry))))
      )

      (command "._undo" "_end")
      (setq undo-open nil)
      (setvar "CMDECHO" cmdecho)

      (princ (strcat "\n" (itoa entcount) " entity(s) checked, "
                     (itoa (length ptmap)) " entity(s) had crossings, "
                     (itoa brkcount) " break point(s) processed."))
    )
  )
  (princ)
)

(defun BS:ent-length (obj / ep result)
  (setq ep (vl-catch-all-apply 'vlax-curve-getEndParam (list obj)))
  (if (vl-catch-all-error-p ep)
    0.0
    (progn
      (setq result (vl-catch-all-apply 'vlax-curve-getDistAtParam (list obj ep)))
      (if (vl-catch-all-error-p result) 0.0 result)
    )
  )
)

(defun C:BRKSPINE ( / *error* ss ssf objs i j n obj1 obj2 pts ptmap ent existing brkcount entcount cmdecho
                     undo-open spine-ent spine-len this-len)

  (defun *error* (msg)
    (if undo-open
      (vl-catch-all-apply 'command-s (list "._undo" "_end")))
    (if cmdecho (setvar "CMDECHO" cmdecho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nBRKSPINE error: " msg)))
    (princ))

  (setq ss (ssget "_I"))
  (if ss
    (sssetfirst nil nil)
    (progn
      (prompt "\nSelect LINE/ARC/LWPOLYLINE objects to break at intersections (longest entity excluded from breaking): ")
      (setq ss (ssget))
    )
  )

  (setq ssf (BA:filter-supported ss))
  (setq entcount (sslength ssf))

  (if (= entcount 0)
    (princ "\nNO LINE/ARC/LWPOLYLINE ENTITIES IN SELECTION.")
    (progn
      (setq cmdecho (getvar "CMDECHO"))
      (setvar "CMDECHO" 0)
      (command "._undo" "_begin")
      (setq undo-open T)

      (setq objs nil)
      (setq i 0)
      (repeat entcount
        (setq ent (ssname ssf i))
        (setq objs (cons (cons ent (vlax-ename->vla-object ent)) objs))
        (setq i (1+ i))
      )
      (setq objs (reverse objs))

      (setq spine-ent nil spine-len -1.0)
      (foreach entry objs
        (setq this-len (BS:ent-length (cdr entry)))
        (if (> this-len spine-len)
          (setq spine-len this-len spine-ent (car entry))
        )
      )

      (setq ptmap nil)
      (setq n (length objs))
      (setq i 0)
      (repeat n
        (setq j (1+ i))
        (repeat (- n i 1)
          (setq obj1 (nth i objs))
          (setq obj2 (nth j objs))
          (setq pts (BA:get-interpts (cdr obj1) (cdr obj2)))
          (if pts
            (progn
              (if (/= (car obj1) spine-ent)
                (progn
                  (setq existing (assoc (car obj1) ptmap))
                  (if existing
                    (setq ptmap (subst (cons (car obj1) (append (cdr existing) pts)) existing ptmap))
                    (setq ptmap (cons (cons (car obj1) pts) ptmap))
                  )
                )
              )
              (if (/= (car obj2) spine-ent)
                (progn
                  (setq existing (assoc (car obj2) ptmap))
                  (if existing
                    (setq ptmap (subst (cons (car obj2) (append (cdr existing) pts)) existing ptmap))
                    (setq ptmap (cons (cons (car obj2) pts) ptmap))
                  )
                )
              )
            )
          )
          (setq j (1+ j))
        )
        (setq i (1+ i))
      )

      (setq brkcount 0)
      (foreach entry ptmap
        (setq brkcount (+ brkcount (BA:break-entity-at-points (car entry) (cdr entry))))
      )

      (command "._undo" "_end")
      (setq undo-open nil)
      (setvar "CMDECHO" cmdecho)

      (princ (strcat "\n" (itoa entcount) " entity(s) checked, "
                     (itoa (length ptmap)) " entity(s) had crossings and were broken, "
                     (itoa brkcount) " break point(s) processed. Spine (excluded from breaking, length "
                     (rtos spine-len 2 4) "): handle " (cdr (assoc 5 (entget spine-ent)))))
    )
  )
  (princ)
)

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
      (if *bac:piece-collector-active*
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
      (if *bac:piece-collector-active*
        (setq *bac:piece-collector* (cons result *bac:piece-collector*))
      )
      result
    )
  )
)

(defun bac:get-selection ( / pss)
  (setq pss (ssget "_I"))
  (bac:dbg (strcat "pickfirst (ssget _I) result: " (if pss (strcat "set with " (itoa (sslength pss)) " item(s)") "nil")))
  (if (and pss (> (sslength pss) 0))
    (progn
      (bac:dbg "using pickfirst selection")
      (sssetfirst nil nil)
    )
    (progn
      (bac:dbg "no pickfirst -- invoking interactive ssget prompt now")
      (princ "\nSelect LWPOLYLINE(s) to break at corners: ")
      (setq pss (ssget))
      (bac:dbg (strcat "interactive ssget result: " (if pss (strcat "set with " (itoa (sslength pss)) " item(s)") "nil")))
    )
  )
  pss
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

(defun C:BAC ( / ss filtered ents skipped-nonpoly ent result
                 total-split total-pieces total-skip total-err i n)

  (setq *bac:debug* nil)
  (setq *bac:corner-threshold* 90.0)
  (setq *bac:angle-tol* 1.0)

  (setq ss (bac:get-selection))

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
                (princ (strcat "\nBAC error on entity " (itoa i) ": "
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
          (princ (strcat "\nBAC: " (itoa total-split) " polyline(s) split into "
            (itoa total-pieces) " piece(s); " (itoa total-skip)
            " unchanged (no qualifying corners); " (itoa total-err) " error(s)."))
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

(if (not (boundp '*braa:angle*)) (setq *braa:angle* 150.0))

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

(defun cvb:straight-p (b eps) (equal b 0.0 eps))

(defun cvb:cut-indices (verts n eps / i cuts bprev bcur)
  (setq cuts '() i 1)
  (while (<= i (1- n))
    (setq bprev (cdr (nth (1- i) verts)))
    (setq bcur  (cdr (nth i verts)))
    (if (not (eq (cvb:straight-p bprev eps) (cvb:straight-p bcur eps)))
      (setq cuts (append cuts (list i)))
    )
    (setq i (1+ i))
  )
  cuts
)

(defun cvb:cut-indices-closed (verts nverts eps / i iprev cuts bprev bcur)
  (setq cuts '() i 0)
  (while (< i nverts)
    (setq iprev (if (= i 0) (1- nverts) (1- i)))
    (setq bprev (cdr (nth iprev verts)))
    (setq bcur  (cdr (nth i verts)))
    (if (not (eq (cvb:straight-p bprev eps) (cvb:straight-p bcur eps)))
      (setq cuts (append cuts (list i)))
    )
    (setq i (1+ i))
  )
  cuts
)

(defun cvb:run-open (ent edata / verts n cuts ranges piece s e pieces)
  (setq verts (bac:get-vertices edata))
  (setq n (1- (length verts)))

  (if (< n 1)
    (cons 'skip "fewer than 2 vertices")
    (progn
      (setq cuts (cvb:cut-indices verts n 1e-9))

      (if (null cuts)
        (cons 'skip "no straight/curve transition -- one segment type throughout")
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

(defun cvb:run-closed (ent edata / verts nverts cuts pieces-idx piece pieces)
  (setq verts (bac:get-vertices edata))
  (setq nverts (length verts))

  (if (< nverts 3)
    (cons 'skip "closed polyline has fewer than 3 vertices")
    (progn
      (setq cuts (cvb:cut-indices-closed verts nverts 1e-9))

      (if (< (length cuts) 2)
        (cons 'skip "fewer than 2 straight/curve transitions -- ring left closed")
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

(defun cvb:run (ent / edata closedflag)
  (setq edata (entget ent))
  (setq closedflag (boole 1 (cdr (assoc 70 edata)) 1))
  (if (= closedflag 1)
    (cvb:run-closed ent edata)
    (cvb:run-open ent edata)
  )
)

(defun cvb:get-selection ( / pss)
  (setq pss (ssget "_I"))
  (if (and pss (> (sslength pss) 0))
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect LWPOLYLINE(s) to break at straight/curve transitions: ")
      (setq pss (ssget))
    )
  )
  pss
)

(defun c:CURVEBREAK ( / ss filtered ents skipped-nonpoly ent result
                 total-split total-pieces total-skip total-err i n)

  (setq ss (cvb:get-selection))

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
            (setq result (vl-catch-all-apply 'cvb:run (list ent)))
            (cond
              ((vl-catch-all-error-p result)
                (setq total-err (1+ total-err))
                (princ (strcat "\nCURVEBREAK error on entity " (itoa i) ": "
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
          (princ (strcat "\nCURVEBREAK: " (itoa total-split) " polyline(s) split into "
            (itoa total-pieces) " piece(s); " (itoa total-skip)
            " unchanged (one segment type throughout); " (itoa total-err) " error(s)."))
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

(if (not (boundp '*SHCRN:MAXRAD*)) (setq *SHCRN:MAXRAD* 20.0))

(if (not (boundp '*SHCRN:BIGRAD*)) (setq *SHCRN:BIGRAD* 100.0))

(defun shcrn:print-settings ( / )
  (princ "\n--- SHARPCORNERS SETTINGS ---")
  (princ (strcat "\n  R  Max radius to sharpen (curves with radius < this qualify): "
                 (rtos *SHCRN:MAXRAD* 2 2)))
  (princ "\n  Q  Done")
)

(defun shcrn:show-settings ( / kw done newval)
  (setq done nil)
  (while (not done)
    (shcrn:print-settings)
    (initget "R Q")
    (setq kw (getkword "\nOption [R/Q] <Q>: "))
    (cond
      ((= kw "R")
       (initget 6)
       (setq newval (getdist (strcat "\nMax radius to sharpen <" (rtos *SHCRN:MAXRAD* 2 2) ">: ")))
       (cond
         ((null newval))
         ((<= newval 0.0) (princ "\n  Must be > 0 - unchanged."))
         (T (setq *SHCRN:MAXRAD* newval))
       )
      )
      ((or (null kw) (= kw "Q")) (setq done T))
    )
  )
)

(defun shcrn:radius-of (ptA ptB b / c)
  (setq c (distance (list (car ptA) (cdr ptA)) (list (car ptB) (cdr ptB))))
  (/ (* c (+ 1.0 (* b b))) (* 4.0 (abs b)))
)

(defun shcrn:straight-like-p (b ptA ptB / r)
  (cond
    ((equal b 0.0 1e-9) T)
    (T
     (setq r (shcrn:radius-of ptA ptB b))
     (> r *SHCRN:BIGRAD*)
    )
  )
)

(defun shcrn:merge-point (pA pB pC pD)
  (inters (list (car pA) (cdr pA)) (list (car pB) (cdr pB))
          (list (car pC) (cdr pC)) (list (car pD) (cdr pD)) nil)
)

(defun shcrn:flatten-last (lst / n lastitem)
  (setq n (length lst))
  (setq lastitem (nth (1- n) lst))
  (append (reverse (cdr (reverse lst))) (list (cons (car lastitem) 0.0)))
)

(defun shcrn:process-open (verts / n out i qualifies b_im1 b_i b_ip1
                            v0 v1 v2 v3 cpt rad converted skipped-par skipped-rad flattened)
  (setq n (1- (length verts)))
  (setq out '() converted 0 skipped-par 0 skipped-rad 0 flattened 0)
  (setq i 0)
  (while (<= i n)
    (setq qualifies nil)
    (if (and (>= i 1) (<= i (- n 2)))
      (progn
        (setq b_im1 (cdr (nth (1- i) verts)))
        (setq b_i   (cdr (nth i verts)))
        (setq b_ip1 (cdr (nth (1+ i) verts)))
        (setq v0 (car (nth (1- i) verts)))
        (setq v1 (car (nth i verts)))
        (setq v2 (car (nth (1+ i) verts)))
        (setq v3 (car (nth (+ i 2) verts)))
        (if (and (shcrn:straight-like-p b_im1 v0 v1)
                 (not (equal b_i 0.0 1e-9))
                 (shcrn:straight-like-p b_ip1 v2 v3))
          (setq qualifies T)
        )
      )
    )
    (cond
      (qualifies
        (setq rad (shcrn:radius-of v1 v2 b_i))
        (if (< rad *SHCRN:MAXRAD*)
          (progn
            (setq cpt (shcrn:merge-point v0 v1 v2 v3))
            (if cpt
              (progn
                (if (not (equal b_im1 0.0 1e-9))
                  (progn
                    (setq out (shcrn:flatten-last out))
                    (setq flattened (1+ flattened))
                  )
                )
                (if (not (equal b_ip1 0.0 1e-9))
                  (setq flattened (1+ flattened))
                )
                (setq out (append out (list (cons (cons (car cpt) (cadr cpt)) 0.0))))
                (setq converted (1+ converted))
                (setq i (+ i 2))
              )
              (progn
                (setq skipped-par (1+ skipped-par))
                (setq out (append out (list (nth i verts))))
                (setq i (1+ i))
              )
            )
          )
          (progn
            (setq skipped-rad (1+ skipped-rad))
            (setq out (append out (list (nth i verts))))
            (setq i (1+ i))
          )
        )
      )
      (T
        (setq out (append out (list (nth i verts))))
        (setq i (1+ i))
      )
    )
  )
  (list out converted skipped-par skipped-rad flattened)
)

(defun shcrn:rebuild-entity (edata newverts / newlist hdr code v pt bulge result)
  (setq newlist '())
  (foreach hdr edata
    (setq code (car hdr))
    (if (not (member code '(5 90 10 20 40 41 42 91 330 360 -1)))
      (setq newlist (append newlist (list hdr)))
    )
  )
  (setq newlist (append newlist (list (cons 90 (length newverts)))))
  (foreach v newverts
    (setq pt (car v))
    (setq bulge (cdr v))
    (setq newlist (append newlist (list (cons 10 (list (car pt) (cdr pt))))))
    (if (not (equal bulge 0.0 1e-9))
      (setq newlist (append newlist (list (cons 42 bulge))))
    )
  )
  (setq result (vl-catch-all-apply 'entmakex (list newlist)))
  (if (vl-catch-all-error-p result) nil result)
)

(defun shcrn:run (ent / edata closedflag verts result newverts converted skipped-par skipped-rad flattened newent)
  (setq edata (entget ent))
  (setq closedflag (boole 1 (cdr (assoc 70 edata)) 1))
  (if (= closedflag 1)
    (cons 'skip "closed polyline -- SHARPCORNERS handles open polylines only")
    (progn
      (setq verts (bac:get-vertices edata))
      (if (< (length verts) 3)
        (cons 'skip "fewer than 3 vertices -- no interior curve possible")
        (progn
          (setq result (shcrn:process-open verts))
          (setq newverts (nth 0 result) converted (nth 1 result)
                skipped-par (nth 2 result) skipped-rad (nth 3 result)
                flattened (nth 4 result))
          (if (= converted 0)
            (cons 'skip
              (cond
                ((> skipped-rad 0)
                 (strcat (itoa skipped-rad) " candidate curve(s) at/above max radius "
                         (rtos *SHCRN:MAXRAD* 2 2)
                         (if (> skipped-par 0)
                           (strcat " excluded; " (itoa skipped-par) " more skipped (parallel/degenerate tangents).")
                           " excluded."
                         )
                 )
                )
                ((> skipped-par 0)
                 (strcat (itoa skipped-par) " candidate curve(s) skipped (parallel/degenerate tangents).")
                )
                (T "no qualifying curves found (none fully bounded by straight segments on both sides).")
              )
            )
            (progn
              (setq newent (shcrn:rebuild-entity edata newverts))
              (if newent
                (progn
                  (entdel ent)
                  (list 'sharpened converted (+ skipped-par skipped-rad) flattened)
                )
                (cons 'skip "entmakex failed -- original left untouched")
              )
            )
          )
        )
      )
    )
  )
)

(defun shcrn:get-selection ( / pss pk done)
  (setq pss (ssget "_I"))
  (if (and pss (> (sslength pss) 0))
    (sssetfirst nil nil)
    (progn
      (setq pss nil done nil)
      (while (not done)
        (initget "Settings")
        (setq pk (getpoint (strcat
          "\nSelect LWPOLYLINE(s) to sharpen bounded curves on (S=settings) <max radius "
          (rtos *SHCRN:MAXRAD* 2 2) ">: ")))
        (cond
          ((= pk "Settings") (shcrn:show-settings))
          (T (setq pss (ssget) done T))
        )
      )
    )
  )
  pss
)

(defun c:SHARPCORNERS ( / ss filtered ents skipped-nonpoly ent result
                 total-sharp total-converted total-skip total-err total-flattened i n)

  (setq ss (shcrn:get-selection))

  (if (or (null ss) (= (sslength ss) 0))
    (princ "\nNothing selected.")
    (progn
      (setq filtered (bac:filter-lwpolylines ss))
      (setq ents (car filtered))
      (setq skipped-nonpoly (cdr filtered))

      (if (= (length ents) 0)
        (princ "\nNo LWPOLYLINEs in selection -- nothing to do.")
        (progn
          (setq total-sharp 0 total-converted 0 total-skip 0 total-err 0 total-flattened 0)
          (setq n (length ents) i 0)
          (while (< i n)
            (setq ent (nth i ents))
            (setq result (vl-catch-all-apply 'shcrn:run (list ent)))
            (cond
              ((vl-catch-all-error-p result)
                (setq total-err (1+ total-err))
                (princ (strcat "\nSHARPCORNERS error on entity " (itoa i) ": "
                  (vl-catch-all-error-message result)))
              )
              ((eq (car result) 'sharpened)
                (setq total-sharp (1+ total-sharp))
                (setq total-converted (+ total-converted (nth 1 result)))
                (setq total-flattened (+ total-flattened (nth 2 result)))
              )
              ((eq (car result) 'skip)
                (setq total-skip (1+ total-skip))
              )
            )
            (setq i (1+ i))
          )
          (princ (strcat "\nSHARPCORNERS: " (itoa total-sharp) " polyline(s) modified, "
            (itoa total-converted) " curve(s) sharpened to angle point(s) (radius < "
            (rtos *SHCRN:MAXRAD* 2 2) "); "
            (itoa total-skip) " polyline(s) unchanged; " (itoa total-err) " error(s)."))
          (if (> total-flattened 0)
            (princ (strcat " " (itoa total-flattened)
              " flanking large-radius segment(s) (>" (rtos *SHCRN:BIGRAD* 2 2)
              ") straightened to true lines at the new corner point(s)."))
          )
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

(defun cr2s:arcinfo (pA pB b / p1 p2 theta halftheta d rsigned apothem mid chordang perpang cen)
  (setq p1 (list (car pA) (cdr pA)) p2 (list (car pB) (cdr pB)))
  (setq d (distance p1 p2))
  (setq theta (* 4.0 (atan b)))
  (setq halftheta (/ theta 2.0))
  (setq rsigned (/ d (* 2.0 (sin halftheta))))
  (setq apothem (* rsigned (cos halftheta)))
  (setq mid (list (/ (+ (car p1) (car p2)) 2.0) (/ (+ (cadr p1) (cadr p2)) 2.0)))
  (setq chordang (angle p1 p2))
  (setq perpang (+ chordang (/ pi 2.0)))
  (setq cen (polar mid perpang apothem))
  (list cen (shcrn:radius-of pA pB b) (angle cen p1) (angle cen p2))
)

(defun cr2s:normang (a / twopi)
  (setq twopi (* 2.0 pi))
  (while (>= a twopi) (setq a (- a twopi)))
  (while (< a 0.0) (setq a (+ a twopi)))
  a
)

(defun cr2s:distarc (pt pA pB b / info cen radius a1 a2 ccw ang sweep rel)
  (setq info (cr2s:arcinfo pA pB b))
  (setq cen (nth 0 info) radius (nth 1 info) a1 (nth 2 info) a2 (nth 3 info))
  (setq ccw (> b 0.0))
  (setq ang (cr2s:normang (angle cen pt)))
  (setq a1 (cr2s:normang a1) a2 (cr2s:normang a2))
  (if ccw
    (progn (setq sweep (cr2s:normang (- a2 a1))) (setq rel (cr2s:normang (- ang a1))))
    (progn (setq sweep (cr2s:normang (- a1 a2))) (setq rel (cr2s:normang (- a1 ang))))
  )
  (if (<= rel sweep)
    (abs (- (distance cen pt) radius))
    (min (distance pt (list (car pA) (cdr pA))) (distance pt (list (car pB) (cdr pB))))
  )
)

(defun cr2s:nearestcurve (verts closedflag pt / n i b pA pB d best bestidx)
  (setq n (length verts))
  (setq best nil bestidx nil)
  (setq i 0)
  (while (< i n)
    (setq b (cdr (nth i verts)))
    (if (and (not (equal b 0.0 1e-9))
             (or (< i (1- n)) closedflag))
      (progn
        (setq pA (car (nth i verts)))
        (setq pB (car (nth (if (= i (1- n)) 0 (1+ i)) verts)))
        (setq d (cr2s:distarc pt pA pB b))
        (if (or (not best) (< d best))
          (setq best d bestidx i)
        )
      )
    )
    (setq i (1+ i))
  )
  bestidx
)

(defun cr2s:straighten (edata targetidx / out vidx pair)
  (setq out nil vidx -1)
  (foreach pair edata
    (cond
      ((= (car pair) 10)
        (setq vidx (1+ vidx))
        (setq out (cons pair out))
      )
      ((and (= (car pair) 42) (= vidx targetidx))
        (setq out (cons (cons 42 0.0) out))
      )
      (T (setq out (cons pair out)))
    )
  )
  (reverse out)
)

(defun c:CURVETOSTRAIGHT ( / *error* oldcmdecho es ent pickpt etype edata ext
                              closedflag verts pickocs targetidx newedata modresult)
  (defun *error* (msg)
    (setvar "CMDECHO" oldcmdecho)
    (if (and msg (/= msg "Function cancelled") (/= msg "quit / exit abort"))
      (princ (strcat "\nCURVETOSTRAIGHT error: " msg))
    )
    (princ)
  )
  (setq oldcmdecho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq es (entsel "\nCURVETOSTRAIGHT - pick a curved segment of a polyline to straighten: "))
  (cond
    ((not es)
      (princ "\nCURVETOSTRAIGHT: nothing selected.")
    )
    (T
      (setq ent (car es))
      (setq pickpt (trans (cadr es) 1 0))
      (setq edata (entget ent))
      (setq etype (cdr (assoc 0 edata)))
      (cond
        ((= etype "LWPOLYLINE")
          (setq ext (cdr (assoc 210 edata)))
          (if (not ext) (setq ext (list 0.0 0.0 1.0)))
          (setq closedflag (= 1 (logand 1 (cdr (assoc 70 edata)))))
          (setq verts (bac:get-vertices edata))
          (if (< (length verts) 2)
            (princ "\nCURVETOSTRAIGHT: polyline has fewer than 2 vertices.")
            (progn
              (setq pickocs (trans pickpt 0 ext))
              (setq pickocs (list (car pickocs) (cadr pickocs)))
              (setq targetidx (cr2s:nearestcurve verts closedflag pickocs))
              (if (not targetidx)
                (princ "\nCURVETOSTRAIGHT: this polyline has no curved segments.")
                (progn
                  (setq newedata (cr2s:straighten edata targetidx))
                  (command "_.UNDO" "_Begin")
                  (setq modresult (vl-catch-all-apply 'entmod (list newedata)))
                  (command "_.UNDO" "_End")
                  (if (vl-catch-all-error-p modresult)
                    (princ (strcat "\nCURVETOSTRAIGHT: entmod failed -- "
                                   (vl-catch-all-error-message modresult) ". Nothing changed."))
                    (progn
                      (entupd ent)
                      (princ (strcat "\nCURVETOSTRAIGHT: segment at vertex " (itoa targetidx)
                                     " straightened (bulge -> 0)."))
                    )
                  )
                )
              )
            )
          )
        )
        ((= etype "POLYLINE")
          (princ "\nCURVETOSTRAIGHT: old-style POLYLINE not supported -- explode first.")
        )
        (T
          (princ (strcat "\nCURVETOSTRAIGHT: selected entity is " etype ", not a polyline."))
        )
      )
    )
  )
  (setvar "CMDECHO" oldcmdecho)
  (princ)
)

(defun sup:get-selection ( / pss pk done)
  (setq pss (ssget "_I"))
  (if (and pss (> (sslength pss) 0))
    (sssetfirst nil nil)
    (progn
      (setq pss nil done nil)
      (while (not done)
        (initget "Settings")
        (setq pk (getpoint (strcat
          "\nSelect entities for SUPERBREAK -- corners + intersections (S=settings) <angle "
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

(defun C:SUPERBREAK ( / *error* ss n i ent ents-corner ents-other result
                 total-split total-pieces total-skip total-err
                 surviving-corner combined-ss ssf entcount objs
                 obj1 obj2 pts ptmap j existing brkcount lockskip cmdecho
                 undo-open e entry)
  (defun *error* (msg)
    (setq *bac:piece-collector-active* nil)
    (if undo-open
      (vl-catch-all-apply 'command-s (list "._undo" "_end")))
    (if cmdecho (setvar "CMDECHO" cmdecho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSUPERBREAK error: " msg)))
    (princ))

  (setq *bac:debug* nil)
  (setq *bac:angle-tol* 0.0)
  (setq *bac:corner-threshold* *braa:angle*)

  (setq ss (sup:get-selection))

  (if (or (null ss) (= (sslength ss) 0))
    (princ "\nNothing selected.")
    (progn

      (setq ents-corner '() ents-other '())
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (if (= (cdr (assoc 0 (entget ent))) "LWPOLYLINE")
          (setq ents-corner (append ents-corner (list ent)))
          (setq ents-other (append ents-other (list ent)))
        )
        (setq i (1+ i))
      )

      (setq *bac:piece-collector-active* T *bac:piece-collector* '())
      (setq total-split 0 total-pieces 0 total-skip 0 total-err 0)
      (setq surviving-corner '())
      (setq n (length ents-corner) i 0)
      (while (< i n)
        (setq ent (nth i ents-corner))
        (if (BA:layer-locked-p ent)
          (progn

            (setq total-skip (1+ total-skip))
            (setq surviving-corner (append surviving-corner (list ent)))
          )
          (progn
            (setq result (vl-catch-all-apply 'bac:run (list ent)))
            (cond
              ((vl-catch-all-error-p result)
                (setq total-err (1+ total-err))
                (princ (strcat "\nSUPERBREAK corner-break error on entity " (itoa i) ": "
                  (vl-catch-all-error-message result)))
                (if (entget ent) (setq surviving-corner (append surviving-corner (list ent))))
              )
              ((eq (car result) 'split)
                (setq total-split (1+ total-split))
                (setq total-pieces (+ total-pieces (cdr result)))
              )
              ((eq (car result) 'skip)
                (setq total-skip (1+ total-skip))
                (setq surviving-corner (append surviving-corner (list ent)))
              )
            )
          )
        )
        (setq i (1+ i))
      )
      (setq surviving-corner (append surviving-corner *bac:piece-collector*)
            *bac:piece-collector-active* nil)

      (setq combined-ss (ssadd))
      (foreach e surviving-corner (ssadd e combined-ss))
      (foreach e ents-other (ssadd e combined-ss))

      (setq ssf (BA:filter-supported combined-ss))
      (setq entcount (sslength ssf))

      (if (= entcount 0)
        (princ (strcat "\nSUPERBREAK: corner-break at <= " (rtos *braa:angle* 2 1)
          " deg -> " (itoa total-split) " polyline(s) split into " (itoa total-pieces)
          " piece(s), " (itoa total-skip) " unchanged, " (itoa total-err)
          " error(s). No LINE/ARC/LWPOLYLINE entities available for the intersection-break phase."))
        (progn
          (setq cmdecho (getvar "CMDECHO"))
          (setvar "CMDECHO" 0)
          (command "._undo" "_begin")
          (setq undo-open T)

          (setq objs nil)
          (setq i 0)
          (repeat entcount
            (setq ent (ssname ssf i))
            (setq objs (cons (cons ent (vlax-ename->vla-object ent)) objs))
            (setq i (1+ i))
          )
          (setq objs (reverse objs))

          (setq ptmap nil)
          (setq n (length objs))
          (setq i 0)
          (repeat n
            (setq j (1+ i))
            (repeat (- n i 1)
              (setq obj1 (nth i objs))
              (setq obj2 (nth j objs))
              (setq pts (BA:get-interpts (cdr obj1) (cdr obj2)))
              (if pts
                (progn
                  (setq existing (assoc (car obj1) ptmap))
                  (if existing
                    (setq ptmap (subst (cons (car obj1) (append (cdr existing) pts)) existing ptmap))
                    (setq ptmap (cons (cons (car obj1) pts) ptmap))
                  )
                  (setq existing (assoc (car obj2) ptmap))
                  (if existing
                    (setq ptmap (subst (cons (car obj2) (append (cdr existing) pts)) existing ptmap))
                    (setq ptmap (cons (cons (car obj2) pts) ptmap))
                  )
                )
              )
              (setq j (1+ j))
            )
            (setq i (1+ i))
          )

          (setq brkcount 0)
          (setq lockskip 0)
          (foreach entry ptmap
            (if (BA:layer-locked-p (car entry))
              (setq lockskip (1+ lockskip))
              (setq brkcount (+ brkcount (BA:break-entity-at-points (car entry) (cdr entry))))
            )
          )

          (command "._undo" "_end")
          (setq undo-open nil)
          (setvar "CMDECHO" cmdecho)

          (princ (strcat "\nSUPERBREAK: corner-break at <= " (rtos *braa:angle* 2 1)
            " deg -> " (itoa total-split) " polyline(s) split into " (itoa total-pieces)
            " piece(s), " (itoa total-skip) " unchanged, " (itoa total-err) " error(s). "
            "Intersection-break -> " (itoa entcount) " entity(s) checked, "
            (itoa (length ptmap)) " had crossing(s), " (itoa brkcount) " break point(s) processed"
            (if (> lockskip 0)
              (strcat ", " (itoa lockskip) " on locked layer(s) used as cutting edge only (not broken)")
              ""
            )
            "."))
        )
      )
    )
  )
  (princ)
)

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

(defun c:MPM ( / ss n i ent ents nskip nconv oldcmdecho oldpeditaccept undoopen *error*)

  (defun *error* (msg)
    (if undoopen (vl-catch-all-apply 'command-s (list "._UNDO" "_End")))
    (if oldcmdecho (setvar "CMDECHO" oldcmdecho))
    (if oldpeditaccept (setvar "PEDITACCEPT" oldpeditaccept))
    (if (and msg (/= msg "Function cancelled") (/= msg "quit / exit abort"))
      (princ (strcat "\nMPM error: " msg))
    )
    (princ)
  )

  (setq ss (ssget "_I"))
  (if (or (null ss) (= (sslength ss) 0))
    (progn
      (princ "\nSelect LINEs/ARCs to convert to polylines (no joining): ")
      (setq ss (ssget))
    )
  )

  (if (or (null ss) (= (sslength ss) 0))
    (princ "\nMPM: nothing selected.")
    (progn
      (setq ents nil nskip 0 n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (if (member (cdr (assoc 0 (entget ent))) '("LINE" "ARC"))
          (setq ents (append ents (list ent)))
          (setq nskip (1+ nskip))
        )
        (setq i (1+ i))
      )
      (if (null ents)
        (princ (strcat "\nMPM: no LINE/ARC in selection (" (itoa nskip) " other entit(ies) ignored)."))
        (progn
          (sssetfirst nil nil)
          (setq oldcmdecho (getvar "CMDECHO") oldpeditaccept (getvar "PEDITACCEPT"))
          (setvar "CMDECHO" 0)
          (setvar "PEDITACCEPT" 1)
          (command "._UNDO" "_Begin")
          (setq undoopen T)
          (setq nconv 0)
          (foreach ent ents
            (MPJ:ToPline ent)
            (setq nconv (1+ nconv))
          )
          (command "._UNDO" "_End")
          (setq undoopen nil)
          (setvar "PEDITACCEPT" oldpeditaccept)
          (setvar "CMDECHO" oldcmdecho)
          (princ (strcat "\nMPM: " (itoa nconv) " LINE/ARC converted to polylines; "
                         (itoa nskip) " other entit(ies) ignored."))
        )
      )
    )
  )
  (setq *error* nil)
  (princ)
)

(setq *MPJC:MINANG*  150.0)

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

(setq *MPJC:TRACE* nil)

(setq *MPJC:TRACELOG* nil)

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

(defun NEWLEN:verts (ed / vlist x y)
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

(defun NEWLEN:replace-verts (ed newpts / result queue item)
  (setq result '() queue newpts)
  (foreach item ed
    (if (= (car item) 10)
      (progn
        (setq result (cons (cons 10 (car queue)) result))
        (setq queue (cdr queue))
      )
      (setq result (cons item result))
    )
  )
  (reverse result)
)

(defun NEWLEN:do_ent (ent newdist / ed vlist numV closed bulge0 p0 p1
                          dx dy len0 ux uy mpx mpy half newp0 newp1 newed)
  (setq ed     (entget ent)
        vlist  (NEWLEN:verts ed)
        numV   (length vlist)
        closed (= (logand (cdr (assoc 70 ed)) 1) 1))
  (setq bulge0 (if (> numV 0) (caddr (nth 0 vlist)) 0.0))
  (cond
    ((or (/= numV 2) closed (> (abs bulge0) 1e-9))
     (princ (strcat "\n  Skipped (not a straight 2-vertex open polyline)  handle="
                    (cdr (assoc 5 ed))))
     nil
    )
    (T
     (setq p0 (nth 0 vlist)
           p1 (nth 1 vlist))
     (setq dx   (- (car p1) (car p0))
           dy   (- (cadr p1) (cadr p0)))
     (setq len0 (sqrt (+ (* dx dx) (* dy dy))))
     (if (< len0 1e-9)
       (progn
         (princ (strcat "\n  Skipped (zero-length, no direction)  handle="
                        (cdr (assoc 5 ed))))
         nil
       )
       (progn
         (setq ux (/ dx len0)
               uy (/ dy len0)
               mpx (* 0.5 (+ (car p0) (car p1)))
               mpy (* 0.5 (+ (cadr p0) (cadr p1)))
               half (* 0.5 newdist))
         (setq newp0 (list (- mpx (* ux half)) (- mpy (* uy half)))
               newp1 (list (+ mpx (* ux half)) (+ mpy (* uy half))))
         (setq newed (NEWLEN:replace-verts ed (list newp0 newp1)))
         (entmod newed)
         (entupd ent)
         T
       )
     )
    )
  )
)

(defun c:NEWLENGTH ( / *error* ss n i ent newdist total skipped result)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*")))
      (princ (strcat "\nNEWLENGTH error: " msg)))
    (princ))

  (setq ss (ssget "_I" '((0 . "LWPOLYLINE"))))
  (if (null ss)
    (progn
      (princ "\nSelect straight single-segment polylines (window, crossing, or fence):")
      (setq ss (ssget '((0 . "LWPOLYLINE"))))
    )
  )

  (if (null ss)
    (princ "\nNEWLENGTH: nothing selected.")
    (progn
      (initget 4)
      (setq newdist (getdist "\nNew length: "))
      (if (null newdist)
        (princ "\nNEWLENGTH: cancelled.")
        (progn
          (setq n (sslength ss) i 0 total 0 skipped 0)
          (while (< i n)
            (setq ent (ssname ss i))
            (setq result (vl-catch-all-apply 'NEWLEN:do_ent (list ent newdist)))
            (cond
              ((vl-catch-all-error-p result)
               (setq skipped (1+ skipped))
               (princ (strcat "\n  Skipped entity (error: "
                              (vl-catch-all-error-message result)
                              ")  handle=" (cdr (assoc 5 (entget ent))))))
              (result (setq total (1+ total)))
              (T (setq skipped (1+ skipped)))
            )
            (setq i (1+ i))
          )
          (princ (strcat "\nNEWLENGTH done.  Resized: " (itoa total)
                         "  Skipped: " (itoa skipped)))
        )
      )
    )
  )
  (princ)
)

(defun pls:cut-indices (verts n / i cuts)
  (setq cuts '() i 1)
  (while (<= i (1- n))
    (setq cuts (append cuts (list i)))
    (setq i (1+ i))
  )
  cuts
)

(defun pls:cut-indices-closed (verts nverts / i cuts)
  (setq cuts '() i 0)
  (while (< i nverts)
    (setq cuts (append cuts (list i)))
    (setq i (1+ i))
  )
  cuts
)

(defun pls:run-open (ent edata / verts n cuts ranges piece s e pieces)
  (setq verts (bac:get-vertices edata))
  (setq n (1- (length verts)))
  (if (< n 1)
    (cons 'skip "fewer than 2 vertices")
    (progn
      (setq cuts (pls:cut-indices verts n))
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

(defun pls:run-closed (ent edata / verts nverts cuts pieces-idx piece pieces)
  (setq verts (bac:get-vertices edata))
  (setq nverts (length verts))
  (if (< nverts 3)
    (cons 'skip "closed polyline has fewer than 3 vertices")
    (progn
      (setq cuts (pls:cut-indices-closed verts nverts))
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

(defun pls:run (ent / edata closedflag)
  (setq edata (entget ent))
  (setq closedflag (boole 1 (cdr (assoc 70 edata)) 1))
  (if (= closedflag 1)
    (pls:run-closed ent edata)
    (pls:run-open ent edata)
  )
)

(defun pls:get-selection ( / pss)
  (setq pss (ssget "_I"))
  (if (and pss (> (sslength pss) 0))
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect LWPOLYLINE(s) to split at every vertex: ")
      (setq pss (ssget))
    )
  )
  pss
)

(defun c:PLSPLIT ( / ss filtered ents skipped-nonpoly ent result
                 total-split total-pieces total-skip total-err i n)

  (setq ss (pls:get-selection))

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
            (setq result (vl-catch-all-apply 'pls:run (list ent)))
            (cond
              ((vl-catch-all-error-p result)
                (setq total-err (1+ total-err))
                (princ (strcat "\nPLSPLIT error on entity " (itoa i) ": "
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
          (princ (strcat "\nPLSPLIT: " (itoa total-split) " polyline(s) split into "
            (itoa total-pieces) " piece(s); " (itoa total-skip)
            " unchanged (fewer than 2-3 vertices); " (itoa total-err) " error(s)."))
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

(if (not (boundp '*pns:dist*)) (setq *pns:dist* 40.0))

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

(defun pdv:make-segment (edata p0 p1 / newlist code result)
  (setq newlist '())
  (foreach hdr edata
    (setq code (car hdr))
    (if (not (member code '(5 90 10 20 40 41 42 91 330 360 -1)))
      (setq newlist (append newlist (list hdr)))
    )
  )
  (setq newlist (append newlist (list (cons 90 2))))
  (setq newlist (append newlist (list (cons 10 (list (car p0) (cdr p0))))))
  (setq newlist (append newlist (list (cons 10 (list (car p1) (cdr p1))))))
  (setq result (vl-catch-all-apply 'entmakex (list newlist)))
  (if (vl-catch-all-error-p result) nil result)
)

(defun pdv:run (ent nparts / ed handle closed verts p0 p1 bulge dx dy len0
                    ux uy seglen k pt-a pt-b newent pieces)
  (setq ed (entget ent))
  (setq handle (cdr (assoc 5 ed)))
  (setq closed (= (logand (cdr (assoc 70 ed)) 1) 1))
  (setq verts (bac:get-vertices ed))
  (cond
    ((/= (length verts) 2)
      (list 'skip (strcat "more than 2 vertices (handle " handle ")"))
    )
    (closed
      (list 'skip (strcat "closed polyline, not a valid straight segment (handle " handle ")"))
    )
    (T
      (setq p0 (car (nth 0 verts)) p1 (car (nth 1 verts)) bulge (cdr (nth 0 verts)))
      (cond
        ((> (abs bulge) 1e-9)
          (list 'skip (strcat "bulged (arc) segment, not straight (handle " handle ")"))
        )
        (T
          (setq dx (- (car p1) (car p0)) dy (- (cdr p1) (cdr p0)))
          (setq len0 (sqrt (+ (* dx dx) (* dy dy))))
          (if (< len0 1e-9)
            (list 'skip (strcat "zero-length segment (handle " handle ")"))
            (progn
              (setq ux (/ dx len0) uy (/ dy len0))
              (setq seglen (/ len0 (float nparts)))
              (setq pieces '() k 0)
              (while (< k nparts)
                (setq pt-a (cons (+ (car p0) (* ux (* seglen k))) (+ (cdr p0) (* uy (* seglen k)))))
                (setq pt-b (cons (+ (car p0) (* ux (* seglen (1+ k)))) (+ (cdr p0) (* uy (* seglen (1+ k))))))
                (setq newent (pdv:make-segment ed pt-a pt-b))
                (if newent (setq pieces (append pieces (list newent))))
                (setq k (1+ k))
              )
              (if (> (length pieces) 0)
                (progn
                  (entdel ent)
                  (list 'split (length pieces) seglen handle)
                )
                (list 'err (strcat "piece creation failed (handle " handle ")"))
              )
            )
          )
        )
      )
    )
  )
)

(defun c:PLDIVIDE ( / ss n i ent nparts result total-div total-pieces total-skip total-err)
  (setq ss (ssget "_I" '((0 . "LWPOLYLINE"))))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect straight 2-vertex LWPOLYLINE(s) to divide: ")
      (setq ss (ssget '((0 . "LWPOLYLINE"))))
    )
  )
  (if (or (null ss) (= (sslength ss) 0))
    (princ "\nPLDIVIDE: nothing selected.")
    (progn
      (initget 6)
      (setq nparts (getint "\nNumber of equal parts: "))
      (cond
        ((null nparts) (princ "\nPLDIVIDE: cancelled."))
        ((< nparts 2) (princ "\nPLDIVIDE: number of parts must be 2 or more."))
        (T
          (setq total-div 0 total-pieces 0 total-skip 0 total-err 0)
          (setq n (sslength ss) i 0)
          (while (< i n)
            (setq ent (ssname ss i))
            (setq result (vl-catch-all-apply 'pdv:run (list ent nparts)))
            (cond
              ((vl-catch-all-error-p result)
                (setq total-err (1+ total-err))
                (princ (strcat "\nPLDIVIDE error on entity " (itoa i) ": "
                  (vl-catch-all-error-message result)))
              )
              ((eq (car result) 'split)
                (setq total-div (1+ total-div))
                (setq total-pieces (+ total-pieces (cadr result)))
                (princ (strcat "\n  " (nth 3 result) ": " (itoa (cadr result))
                  " parts of " (rtos (caddr result) 2 4) "' each"))
                (if (/= (cadr result) nparts)
                  (princ (strcat "  [WARNING: " (itoa nparts) " requested, only "
                    (itoa (cadr result)) " piece(s) built -- one or more entmakex calls failed]"))
                )
              )
              ((eq (car result) 'skip)
                (setq total-skip (1+ total-skip))
                (princ (strcat "\n  Skipped -- " (cadr result)))
              )
              ((eq (car result) 'err)
                (setq total-err (1+ total-err))
                (princ (strcat "\n  Error -- " (cadr result)))
              )
            )
            (setq i (1+ i))
          )
          (princ (strcat "\nPLDIVIDE: " (itoa total-div) " polyline(s) divided into "
            (itoa total-pieces) " total piece(s); " (itoa total-skip)
            " skipped; " (itoa total-err) " error(s)."))
        )
      )
    )
  )
  (princ)
)

(defun bb-fold (pt minpt maxpt)
  (list
    (list (min (car minpt) (car pt)) (min (cadr minpt) (cadr pt)))
    (list (max (car maxpt) (car pt)) (max (cadr maxpt) (cadr pt)))
  )
)

(if (not (boundp '*BB:MODE*)) (setq *BB:MODE* "UCS"))

(if (not (boundp '*BB:OFFSET*)) (setq *BB:OFFSET* 0.0))

(defun bb-fold-frame-to-wcs (framept)
  (if (= *BB:MODE* "UCS")
    (trans framept 1 0)
    framept
  )
)

(defun bb:print-settings ( / )
  (princ "\n--- BOXBOUND SETTINGS ---")
  (princ (strcat "\n  M  Axis mode      : " *BB:MODE* "  (UCS/WCS)"))
  (princ (strcat "\n  D  Default offset : " (rtos *BB:OFFSET* 2 3)))
  (princ "\n  Q  Done")
)

(defun c:BOXBOUNDCFG ( / kw done newval)
  (setq done nil)
  (while (not done)
    (bb:print-settings)
    (initget "M D Q")
    (setq kw (getkword "\nOption [M/D/Q] <Q>: "))
    (cond
      ((= kw "M")
       (initget "UCS WCS")
       (setq newval (getkword (strcat "\nAxis mode [UCS/WCS] <" *BB:MODE* ">: ")))
       (if newval (setq *BB:MODE* newval))
      )
      ((= kw "D")
       (initget 6)
       (setq newval (getreal (strcat "\nDefault offset <" (rtos *BB:OFFSET* 2 3) ">: ")))
       (if newval (setq *BB:OFFSET* newval))
      )
      ((or (null kw) (= kw "Q")) (setq done T))
    )
  )
  (princ)
)

(defun bb-insert-wcs-extents (ent obj / doc srcarr copyresult tmpobj tmpent
                                subs sub subext minpt maxpt result)
  (setq result nil)
  (setq doc (vla-get-activedocument (vlax-get-acad-object)))
  (setq srcarr (vlax-make-safearray vlax-vbObject '(0 . 0)))
  (vlax-safearray-put-element srcarr 0 obj)
  (setq copyresult (vl-catch-all-apply 'vla-copyobjects
                      (list doc srcarr (vla-get-modelspace doc))))
  (setq tmpobj nil tmpent nil)
  (if (and (not (vl-catch-all-error-p copyresult)) copyresult)
    (progn
      (setq tmpobj (vlax-safearray-get-element (vlax-variant-value copyresult) 0))
      (setq tmpent (vlax-vla-object->ename tmpobj))
    )
  )
  (if tmpent
    (progn
      (setq subs (vl-catch-all-apply 'vlax-invoke (list tmpobj 'explode)))
      (if (and (not (vl-catch-all-error-p subs)) subs)
        (progn
          (setq minpt nil maxpt nil)
          (foreach sub subs
            (setq subext (vl-catch-all-apply 'bb-entity-wcs-extents
                           (list (vlax-vla-object->ename sub))))
            (if (and subext (not (vl-catch-all-error-p subext)))
              (progn
                (if (null minpt)
                  (progn (setq minpt (car subext)) (setq maxpt (cadr subext)))
                  (progn
                    (setq minpt (car (bb-fold (car subext) minpt maxpt)))
                    (setq maxpt (cadr (bb-fold (car subext) minpt maxpt)))
                    (setq minpt (car (bb-fold (cadr subext) minpt maxpt)))
                    (setq maxpt (cadr (bb-fold (cadr subext) minpt maxpt)))
                  )
                )
              )
            )
          )
          (if minpt (setq result (list minpt maxpt)))
          (foreach sub subs
            (vl-catch-all-apply 'vla-delete (list sub))
          )
        )
      )
      (vl-catch-all-apply 'vla-delete (list tmpobj))
    )
  )
  result
)

(defun bb-entity-wcs-extents (ent / obj etype minpt maxpt bb bbmin bbmax
                              corners c curveobj sp ep startparam totparam nsamp k
                              pparam pt result)
  (setq result nil)
  (setq obj (vl-catch-all-apply 'vlax-ename->vla-object (list ent)))
  (if (or (null obj) (vl-catch-all-error-p obj))
    nil
    (progn
      (setq etype (cdr (assoc 0 (entget ent))))
      (cond

        ((member etype '("LINE" "ARC" "CIRCLE" "ELLIPSE" "LWPOLYLINE" "SPLINE" "POLYLINE"))
         (setq curveobj obj)
         (setq sp (vl-catch-all-apply 'vlax-curve-getStartPoint (list curveobj)))
         (setq ep (vl-catch-all-apply 'vlax-curve-getEndPoint (list curveobj)))
         (if (or (vl-catch-all-error-p sp) (vl-catch-all-error-p ep))
           (setq result nil)
           (progn
             (setq totparam (vl-catch-all-apply 'vlax-curve-getEndParam (list curveobj)))
             (if (vl-catch-all-error-p totparam) (setq totparam nil))
             ;; an arc's parameters are angles, so they do not start at 0
             (setq startparam (vl-catch-all-apply 'vlax-curve-getStartParam (list curveobj)))
             (if (or (null startparam) (vl-catch-all-error-p startparam)) (setq startparam 0.0))
             (setq nsamp 24)
             (setq c sp)
             (setq minpt (list (car c) (cadr c)) maxpt (list (car c) (cadr c)))
             (setq c ep)
             (setq minpt (car (bb-fold c minpt maxpt)))
             (setq maxpt (cadr (bb-fold c minpt maxpt)))
             (if totparam
               (progn
                 (setq k 0)
                 (repeat (1+ nsamp)
                   (setq pparam (+ startparam (* (- totparam startparam) (/ (float k) nsamp))))
                   (setq pt (vl-catch-all-apply 'vlax-curve-getPointAtParam (list curveobj pparam)))
                   (if (and pt (not (vl-catch-all-error-p pt)))
                     (progn
                       (setq c pt)
                       (setq minpt (car (bb-fold c minpt maxpt)))
                       (setq maxpt (cadr (bb-fold c minpt maxpt)))
                     )
                   )
                   (setq k (1+ k))
                 )
               )
             )
             (setq result (list minpt maxpt))
           )
         )
        )

        ((= etype "INSERT")
         (setq result (bb-insert-wcs-extents ent obj))
        )

        (T
         (setq bbmin nil bbmax nil)
         (setq bb (vl-catch-all-apply 'vla-getboundingbox (list obj 'bbmin 'bbmax)))
         (if (or (vl-catch-all-error-p bb)
                 (null bbmin) (null bbmax)
                 (not (vlax-safearray-type bbmin))
                 (not (vlax-safearray-type bbmax)))
           (setq result nil)
           (progn
             (setq bbmin (vlax-safearray->list bbmin))
             (setq bbmax (vlax-safearray->list bbmax))
             (setq corners (list
                             (list (car bbmin) (cadr bbmin))
                             (list (car bbmax) (cadr bbmin))
                             (list (car bbmax) (cadr bbmax))
                             (list (car bbmin) (cadr bbmax))
                           ))
             (setq minpt (car corners) maxpt (car corners))
             (foreach c corners
               (setq minpt (car (bb-fold c minpt maxpt)))
               (setq maxpt (cadr (bb-fold c minpt maxpt)))
             )
             (setq result (list minpt maxpt))
           )
         )
        )
      )
      result
    )
  )
)

(defun bb-make-wcs-rect (minpt maxpt / x0 y0 x1 y1 p1 p2 p3 p4)
  (setq x0 (car minpt) y0 (cadr minpt) x1 (car maxpt) y1 (cadr maxpt))
  (setq p1 (bb-fold-frame-to-wcs (list x0 y0 0.0)))
  (setq p2 (bb-fold-frame-to-wcs (list x1 y0 0.0)))
  (setq p3 (bb-fold-frame-to-wcs (list x1 y1 0.0)))
  (setq p4 (bb-fold-frame-to-wcs (list x0 y1 0.0)))
  (entmakex
    (list
      '(0 . "LWPOLYLINE")
      '(100 . "AcDbEntity")
      '(100 . "AcDbPolyline")
      (cons 90 4)
      (cons 70 1)
      (cons 10 (list (car p1) (cadr p1)))
      (cons 10 (list (car p2) (cadr p2)))
      (cons 10 (list (car p3) (cadr p3)))
      (cons 10 (list (car p4) (cadr p4)))
      (cons 210 (list 0.0 0.0 1.0))
    )
  )
)

(defun c:BOXBOUND ( / *error* ss i ent ext minpt maxpt offd obminpt
                    obmaxpt offbox oldos oldcmdecho skipped)

  (defun *error* (msg)
    (if (and oldos (/= (getvar "OSMODE") oldos)) (setvar "OSMODE" oldos))
    (if (and oldcmdecho (/= (getvar "CMDECHO") oldcmdecho)) (setvar "CMDECHO" oldcmdecho))
    (if (not (member msg '("Function cancelled" "quit / exit abort")))
      (princ (strcat "\nBOXBOUND error: " msg))
    )
    (princ)
  )

  (setq ss (ssget))
  (if (null ss)
    (progn (princ "\nNo entities selected.") (princ))
    (progn
      (setq offd (getreal (strcat "\nOffset distance from bounding box <" (rtos *BB:OFFSET* 2 3) ">: ")))
      (if (null offd) (setq offd *BB:OFFSET*))
      (if (< offd 0.0) (setq offd (- offd)))

      (setq oldos (getvar "OSMODE"))
      (setq oldcmdecho (getvar "CMDECHO"))
      (setvar "OSMODE" 0)
      (setvar "CMDECHO" 0)

      (setq minpt nil maxpt nil skipped 0)
      (setq i 0)
      (repeat (sslength ss)
        (setq ent (ssname ss i))
        (setq ext (bb-entity-wcs-extents ent))
        (if ext
          (progn
            (if (null minpt)
              (progn (setq minpt (car ext)) (setq maxpt (cadr ext)))
              (progn
                (setq minpt (car (bb-fold (car ext) minpt maxpt)))
                (setq maxpt (cadr (bb-fold (car ext) minpt maxpt)))
                (setq minpt (car (bb-fold (cadr ext) minpt maxpt)))
                (setq maxpt (cadr (bb-fold (cadr ext) minpt maxpt)))
              )
            )
          )
          (progn
            (setq skipped (1+ skipped))
            (princ (strcat "\n  [entity type " (cdr (assoc 0 (entget ent))) " could not be measured - skipped from extents]"))
          )
        )
        (setq i (1+ i))
      )

      (if (null minpt)
        (progn
          (setvar "OSMODE" oldos) (setvar "CMDECHO" oldcmdecho)
          (princ "\nNo measurable geometry in selection.") (princ)
        )
        (progn
          (setq obminpt (list (- (car minpt) offd) (- (cadr minpt) offd)))
          (setq obmaxpt (list (+ (car maxpt) offd) (+ (cadr maxpt) offd)))
          (setq offbox (bb-make-wcs-rect obminpt obmaxpt))

          (if (null offbox)
            (princ "\n  [FAILED: entmakex returned nil - offset box was not created]")
            (progn
              (vl-catch-all-apply 'vla-put-color (list (vlax-ename->vla-object offbox) 6))
              (command "_.ZOOM" "_Object" ss "")
              (command "_.ZOOM" "0.8X")
              (princ (strcat "\nOffset box created at " (rtos offd 2 3)
                              " (magenta, ename " (vl-princ-to-string offbox) "). "
                              (itoa skipped) " entit"
                              (if (= skipped 1) "y" "ies")
                              " skipped from extents."))
            )
          )

          (setvar "OSMODE" oldos)
          (setvar "CMDECHO" oldcmdecho)
        )
      )
    )
  )
  (princ)
)

(defun vsub (a b) (list (- (car a) (car b)) (- (cadr a) (cadr b))))

(defun vadd (a b) (list (+ (car a) (car b)) (+ (cadr a) (cadr b))))

(defun vscale (a s) (list (* (car a) s) (* (cadr a) s)))

(defun vdot (a b) (+ (* (car a) (car b)) (* (cadr a) (cadr b))))

(defun vlen (a) (sqrt (vdot a a)))

(defun vunit (a) (vscale a (/ 1.0 (vlen a))))

(defun vcrossz (a b) (- (* (car a) (cadr b)) (* (cadr a) (car b))))

(defun vmid (a b) (vscale (vadd a b) 0.5))

(defun vr-pt (v) (car v))

(defun vr-sw (v) (cadr v))

(defun vr-ew (v) (caddr v))

(defun vr-bulge (v) (cadddr v))

(defun rc-butlast (lst) (reverse (cdr (reverse lst))))

(defun rc-line-to-chain (p1 p2)
  (list (list p1 0.0 0.0 0.0) (list p2 0.0 0.0 0.0))
)

(defun rc-lwp-to-chain (edata / chain cur code val)
  (setq chain '())
  (setq cur nil)
  (foreach pr edata
    (setq code (car pr) val (cdr pr))
    (cond
      ((= code 10)
       (if cur (setq chain (append chain (list cur))))
       (setq cur (list (list (car val) (cadr val)) 0.0 0.0 0.0))
      )
      ((and cur (= code 40)) (setq cur (list (vr-pt cur) val (vr-ew cur) (vr-bulge cur))))
      ((and cur (= code 41)) (setq cur (list (vr-pt cur) (vr-sw cur) val (vr-bulge cur))))
      ((and cur (= code 42)) (setq cur (list (vr-pt cur) (vr-sw cur) (vr-ew cur) val)))
    )
  )
  (if cur (setq chain (append chain (list cur))))
  chain
)

(defun rc-reverse-chain (chain / n result i j srcSeg)
  (setq n (length chain))
  (setq result '())
  (setq i 0)
  (repeat n
    (setq j (- n 1 i))
    (if (= i (1- n))
      (setq result (append result (list (list (vr-pt (nth j chain)) 0.0 0.0 0.0))))
      (progn
        (setq srcSeg (nth (1- j) chain))
        (setq result
          (append result
            (list (list (vr-pt (nth j chain)) (vr-ew srcSeg) (vr-sw srcSeg) (- (vr-bulge srcSeg))))
          )
        )
      )
    )
    (setq i (1+ i))
  )
  result
)

(defun rc-orient-near-end (chain pickpt)
  (if (<= (vlen (vsub (vr-pt (car chain)) pickpt)) (vlen (vsub (vr-pt (last chain)) pickpt)))
    (rc-reverse-chain chain)
    chain
  )
)

(defun rc-set-last-bulge (chain b / lastV)
  (setq lastV (last chain))
  (append (rc-butlast chain) (list (list (vr-pt lastV) (vr-sw lastV) (vr-ew lastV) b)))
)

(defun rc-set-first-pt (chain newpt / firstV)
  (setq firstV (car chain))
  (cons (list newpt (vr-sw firstV) (vr-ew firstV) (vr-bulge firstV)) (cdr chain))
)

(defun rc-getentity (msg / es ent edata etype chain z layer closedFlag pt10 pt11 pkWCS)
  (setq es nil)
  (while (not es)
    (setq es (entsel msg))
    (if es
      (progn
        (setq ent (car es) edata (entget ent) etype (cdr (assoc 0 edata)))
        (cond
          ((= etype "LINE")
           (setq pt10 (cdr (assoc 10 edata)) pt11 (cdr (assoc 11 edata)))
           (setq chain (rc-line-to-chain (list (car pt10) (cadr pt10)) (list (car pt11) (cadr pt11))))
           (setq z (caddr pt10))
           (setq closedFlag nil)
          )
          ((= etype "LWPOLYLINE")
           (setq chain (rc-lwp-to-chain edata))
           (setq z (if (assoc 38 edata) (cdr (assoc 38 edata)) 0.0))
           (setq closedFlag (= 1 (logand 1 (cdr (assoc 70 edata)))))
           (cond
             ((< (length chain) 2)
              (princ "\nPOLYLINE HAS FEWER THAN 2 VERTICES - PICK ANOTHER.")
              (setq es nil)
             )
             (closedFlag
              (princ "\nPOLYLINE IS CLOSED - NO OPEN END TO CAP - PICK ANOTHER.")
              (setq es nil)
             )
           )
          )
          (t
           (princ (strcat "\nSELECTED ENTITY IS " etype " - MUST BE LINE OR LWPOLYLINE."))
           (setq es nil)
          )
        )
      )
    )
  )
  (setq layer (cdr (assoc 8 edata)))
  (setq pkWCS (trans (cadr es) 1 0))
  (list ent chain z layer (list (car pkWCS) (cadr pkWCS)))
)

(defun c:RNDCAP ( / infoA infoB entA entB chainA chainB zA zB layA layB pkA pkB
                     zTol adjA adjB nearA nearB dirA dirB
                     crossPar sinAng angDeg denom t-param nearB2
                     dOff radius center chordV cz bulgeVal
                     chainB-asm finalChain nVerts item ptOut )

  (setq zTol 1e-4)

  (setq infoA (rc-getentity "\nSELECT FIRST ENTITY NEAR CAP END (LINE OR LWPOLYLINE): "))
  (setq entA (nth 0 infoA) chainA (nth 1 infoA) zA (nth 2 infoA) layA (nth 3 infoA) pkA (nth 4 infoA))

  (setq infoB (rc-getentity "\nSELECT SECOND ENTITY NEAR CAP END (LINE OR LWPOLYLINE): "))
  (setq entB (nth 0 infoB) chainB (nth 1 infoB) zB (nth 2 infoB) layB (nth 3 infoB) pkB (nth 4 infoB))

  (cond

    ((equal entA entB)
     (princ "\nSAME ENTITY PICKED TWICE - ABORTED.")
    )

    ((> (abs (- zA zB)) zTol)
     (princ (strcat "\nENTITIES NOT COPLANAR - Z MISMATCH ("
                    (rtos zA 2 4) " VS " (rtos zB 2 4)
                    "). FIX ELEVATION BEFORE CAPPING - ABORTED."))
    )

    (t
     (setq chainA (rc-orient-near-end chainA pkA))
     (setq chainB-asm (rc-reverse-chain (rc-orient-near-end chainB pkB)))

     (setq nearA (vr-pt (last chainA)))
     (setq adjA (vr-pt (nth (- (length chainA) 2) chainA)))
     (setq nearB (vr-pt (car chainB-asm)))
     (setq adjB (vr-pt (nth 1 chainB-asm)))

     (cond

       ((/= 0.0 (vr-bulge (nth (- (length chainA) 2) chainA)))
        (princ "\nFIRST ENTITY: TERMINAL SEGMENT AT PICKED END IS AN ARC - ABORTED.")
       )

       ((/= 0.0 (vr-bulge (car chainB-asm)))
        (princ "\nSECOND ENTITY: TERMINAL SEGMENT AT PICKED END IS AN ARC - ABORTED.")
       )

       (t
        (setq dirA (vunit (vsub nearA adjA)))
        (setq dirB (vunit (vsub nearB adjB)))

        (setq crossPar (vcrossz dirA dirB))
        (setq sinAng (abs crossPar))

        (if (> sinAng 0.001)
          (progn
            (setq angDeg (atan sinAng (vdot dirA dirB)))
            (princ (strcat "\nTERMINAL SEGMENTS NOT PARALLEL ("
                           (rtos (/ (* angDeg 180.0) pi) 2 3)
                           " DEG) - ABORTED."))
          )
          (progn
            (setq denom (vdot dirB dirA))
            (setq t-param (/ (- (vdot (vsub nearB nearA) dirA)) denom))
            (setq nearB2 (vadd nearB (vscale dirB t-param)))

            (setq dOff (vlen (vsub nearB2 nearA)))

            (if (< dOff 1e-6)
              (princ "\nENTITIES COINCIDENT AT CAP STATION (ZERO OFFSET) - ABORTED.")
              (progn
                (setq radius (/ dOff 2.0))
                (setq center (vmid nearA nearB2))
                (setq chordV (vsub nearB2 nearA))
                (setq cz (vcrossz chordV dirA))
                (setq bulgeVal (if (< cz 0.0) 1.0 -1.0))

                (setq chainA (rc-set-last-bulge chainA bulgeVal))
                (setq chainB-asm (rc-set-first-pt chainB-asm nearB2))
                (setq finalChain (append chainA chainB-asm))
                (setq nVerts (length finalChain))

                (setq item
                  (list
                    (cons 0 "LWPOLYLINE")
                    (cons 100 "AcDbEntity")
                    (cons 8 layA)
                    (cons 100 "AcDbPolyline")
                    (cons 90 nVerts)
                    (cons 70 0)
                    (cons 38 zA)
                  )
                )
                (foreach vr finalChain
                  (setq item (append item (list (cons 10 (vr-pt vr)))))
                  (if (or (/= 0.0 (vr-sw vr)) (/= 0.0 (vr-ew vr)))
                    (setq item (append item (list (cons 40 (vr-sw vr)) (cons 41 (vr-ew vr)))))
                  )
                  (if (/= 0.0 (vr-bulge vr))
                    (setq item (append item (list (cons 42 (vr-bulge vr)))))
                  )
                )

                (entmake item)
                (entdel entA)
                (entdel entB)

                (princ (strcat "\nRNDCAP: R=" (rtos radius 2 4)
                               "  VERTICES=" (itoa nVerts)
                               "  LAYER=" layA
                               (if (/= layA layB) (strcat "  (2ND ENTITY WAS ON " layB ")") "")
                               " - DONE."))
              )
            )
          )
        )
       )
     )
    )
  )
  (princ)
)

(if (null *GDL:DISTF*)  (setq *GDL:DISTF*  10.0))

(if (null *GDL:DISTB*)  (setq *GDL:DISTB*  10.0))

(if (null *GDL:CROSSLEN*) (setq *GDL:CROSSLEN* 10.0))

(if (null *GDL:COUNT*)  (setq *GDL:COUNT*  1))

(if (null *GDL:MODE*)   (setq *GDL:MODE*   "Both"))

(if (null *GDL:COLORS*) (setq *GDL:COLORS* (list 4 6 3 2)))

(if (null *GDL:PICKLEN*) (setq *GDL:PICKLEN* 5.0))

(if (null *GDL:PICKMARK*) (setq *GDL:PICKMARK* T))

(if (not (boundp '*TWOFF:DIST*)) (setq *TWOFF:DIST* 5.0))

(if (not (boundp '*TWOFF:SIDE*)) (setq *TWOFF:SIDE* "Both"))

(defun twoff:print-settings ( / )
  (princ "\n--- TWINOFFSET SETTINGS ---")
  (princ (strcat "\n  D  Offset distance, each side : " (rtos *TWOFF:DIST* 2 2) "'"))
  (princ (strcat "\n  S  Side(s) to draw            : " *TWOFF:SIDE* "  (Left/Right/Both)"))
  (princ "\n  Q  Done")
)

(defun twoff:show-settings ( / kw done newval newside)
  (setq done nil)
  (while (not done)
    (twoff:print-settings)
    (initget "D S Q")
    (setq kw (getkword "\nOption [D/S/Q] <Q>: "))
    (cond
      ((= kw "D")
       (initget 6)
       (setq newval (getdist (strcat "\nOffset distance, each side <" (rtos *TWOFF:DIST* 2 2) "'>: ")))
       (if newval (setq *TWOFF:DIST* newval))
      )
      ((= kw "S")
       (initget "Left Right Both")
       (setq newside (getkword (strcat "\nSide(s) to draw [Left/Right/Both] <" *TWOFF:SIDE* ">: ")))
       (if newside (setq *TWOFF:SIDE* newside))
      )
      ((or (null kw) (= kw "Q")) (setq done T))
    )
  )
)

(defun twoff:build-specs (pt1 pt2 / ang perpang specs)
  (setq pt1 (list (car pt1) (cadr pt1) 0.0))
  (setq pt2 (list (car pt2) (cadr pt2) 0.0))
  (setq ang     (angle pt1 pt2))
  (setq perpang (+ ang (/ pi 2.0)))
  (setq specs '())
  (if (member *TWOFF:SIDE* (list "Left" "Both"))
    (setq specs (append specs (list (list (polar pt1 perpang *TWOFF:DIST*) (polar pt2 perpang *TWOFF:DIST*)))))
  )
  (if (member *TWOFF:SIDE* (list "Right" "Both"))
    (setq specs (append specs (list (list (polar pt1 perpang (- *TWOFF:DIST*)) (polar pt2 perpang (- *TWOFF:DIST*))))))
  )
  specs
)

(defun twoff:filter-lines (ss / out i n ent)
  (setq out nil)
  (if ss
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (if (= (cdr (assoc 0 (entget ent))) "LINE")
          (setq out (cons ent out))
        )
        (setq i (1+ i))
      )
    )
  )
  (reverse out)
)

(defun twoff:auto-from-lines (lines / ent edata p1 p2 specs cnt)
  (setq cnt 0)
  (command-s "_.UNDO" "_BEGIN")
  (foreach ent lines
    (setq edata (entget ent))
    (setq p1 (trans (cdr (assoc 10 edata)) 0 1))
    (setq p2 (trans (cdr (assoc 11 edata)) 0 1))
    (setq specs (twoff:build-specs p1 p2))
    (foreach spec specs
      (ee:doline (nth 0 spec) (nth 1 spec) 256)
    )
    (setq cnt (1+ cnt))
  )
  (command-s "_.UNDO" "_END")
  cnt
)

(defun twoff:doone ( / pt1raw pt1 pt2 specs)
  (initget "S")
  (setq pt1raw (getpoint (strcat "\nPT1 (Enter to exit, S=settings) <offset "
                                 (rtos *TWOFF:DIST* 2 2) "', " *TWOFF:SIDE* ">: ")))
  (cond
    ((and pt1raw (= (type pt1raw) 'STR) (= pt1raw "S"))
     'settings
    )
    ((not pt1raw) nil)
    (t
     (progn
       (setq pt1 pt1raw)
       (setq pt2 (getpoint pt1 "\nPT2: "))
       (if pt2
         (progn
           (setq specs (twoff:build-specs pt1 pt2))

           (setq *twoff-undo-open* t)
           (command-s "_.UNDO" "_BEGIN")

           (foreach spec specs
             (ee:doline (nth 0 spec) (nth 1 spec) 256)
           )

           (command-s "_.UNDO" "_END")
           (setq *twoff-undo-open* nil)
           (princ (strcat "\nPlaced " (itoa (length specs)) " offset line(s), "
                          (rtos *TWOFF:DIST* 2 2) "' (" *TWOFF:SIDE* ")."))
           t
         )
         nil
       )
     )
    )
  )
)

(defun c:TWINOFFSET ( / *error* saved-sc saved-osmode saved-cmdecho result
                        ss lines linecount)

  (defun *error* (msg)
    (if *twoff-undo-open* (progn (command-s "_.UNDO" "_END") (setq *twoff-undo-open* nil)))
    (if saved-osmode  (setvar "OSMODE" saved-osmode))
    (if saved-sc      (setvar "SELECTIONCYCLING" saved-sc))
    (if saved-cmdecho (setvar "CMDECHO" saved-cmdecho))
    (if (and msg (not (member msg '("Function cancelled" "quit / exit abort"))))
      (princ (strcat "TWINOFFSET ERROR: " msg))
    )
    (princ)
  )

  (setq saved-sc      (getvar "SELECTIONCYCLING"))
  (setq saved-osmode  (getvar "OSMODE"))
  (setq saved-cmdecho (getvar "CMDECHO"))
  (setq *twoff-undo-open* nil)

  (setq ss (ssget "_I"))
  (if ss (sssetfirst nil nil))
  (setq lines (if ss (twoff:filter-lines ss) nil))

  (if lines
    (progn
      (setq linecount (twoff:auto-from-lines lines))
      (princ (strcat "\nTWINOFFSET: " (itoa linecount) " pre-selected LINE(s) auto-offset at "
                     (rtos *TWOFF:DIST* 2 2) "' (" *TWOFF:SIDE* ")."))
    )
    (progn
      (setvar "SELECTIONCYCLING" 0)
      (setvar "CMDECHO" 0)
      (setvar "OSMODE" 1)

      (while
        (progn
          (setq result (twoff:doone))
          (if (equal result 'settings)
            (progn (twoff:show-settings) t)
            result
          )
        )
      )

      (setvar "OSMODE" saved-osmode)
      (setvar "SELECTIONCYCLING" saved-sc)
      (setvar "CMDECHO" saved-cmdecho)
    )
  )

  (princ)
)

(setq *DLOFF-CLAYER-MODE* nil)

(defun ee:doline (start end clr / dxf normal wp1 wp2 elev)
  (setq normal (trans '(0.0 0.0 1.0) 1 0 T))
  (setq wp1 (trans start 1 0))
  (setq wp2 (trans end 1 0))
  (setq elev (+ (* (car normal) (car wp1)) (* (cadr normal) (cadr wp1)) (* (caddr normal) (caddr wp1))))
  (setq dxf
    (list
      (cons 0 "LWPOLYLINE")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbPolyline")
      (cons 90 2)
      (cons 70 0)
      (cons 38 elev)
      (cons 210 normal)
      (cons 10 (trans wp1 0 normal))
      (cons 10 (trans wp2 0 normal))
    )
  )
  (if (/= clr 256) (setq dxf (append dxf (list (cons 62 clr)))))
  (entmakex dxf)
)

(defun VP2PL:CopyToVP ( srcent vppt / cpy )
  (setq cpy (entmakex (entget srcent)))
  (vl-cmdf "_.chspace" cpy "" "_." vppt)
  cpy
)

(defun VP2PL:LayerVPFrozen ( layname vpEdata / frz hit lname )
  (setq frz (vl-remove-if-not '(lambda (x) (= (car x) 331)) vpEdata)
        hit nil
  )
  (foreach pair frz
    (setq lname (cdr (assoc 2 (entget (cdr pair)))))
    (if (and lname (= (strcase lname) (strcase layname)))
      (setq hit T)
    )
  )
  hit
)

(defun VP2PL:OutputLayer ( vpEdata / cl )
  (setq cl (getvar "CLAYER"))
  (if (VP2PL:LayerVPFrozen cl vpEdata)
    (progn
      (princ (strcat "\n--> NOTE: Current layer \"" cl "\" is VP-frozen in this viewport -- polyline placed on layer 0."))
      "0"
    )
    cl
  )
)

(defun c:VP2PL ( / ss ent edata center w h ang clipid clipent clipdata
                   pts vlist elist p1 p2 p3 p4 newpl ans outlayer )

  (if (= (getvar "TILEMODE") 1)
    (progn
      (princ "\n--> ERROR: Switch to a Paper Space layout tab first.")
      (princ)
    )
    (progn
      (setq ss (ssget "_+.:E:S" '((0 . "VIEWPORT"))))
      (if (not ss)
        (progn (princ "\n--> No viewport selected.") (princ))
        (progn
          (setq ent   (ssname ss 0)
                edata (entget ent)
          )

          (setq center (cdr (assoc 10 edata))
                w      (cdr (assoc 40 edata))
                h      (cdr (assoc 41 edata))
                clipid (cdr (assoc 340 edata))
          )

          (setq outlayer (VP2PL:OutputLayer edata))

          (cond

            (clipid
              (setq clipent (vlax-ename->vla-object clipid))
              (if (member (cdr (assoc 0 (entget clipid))) '("LWPOLYLINE"))
                (progn
                  (setq clipdata (entget clipid)
                        vlist    (mapcar 'cdr
                                   (vl-remove-if-not
                                     '(lambda (x) (= (car x) 10))
                                     clipdata
                                   )
                                 )
                  )
                  (setq elist
                    (append
                      (list
                        '(0 . "LWPOLYLINE")
                        '(100 . "AcDbEntity")
                        (cons 8 outlayer)
                        '(100 . "AcDbPolyline")
                        (cons 90 (length vlist))
                        (cons 70 1)
                      )
                      (mapcar '(lambda (p) (cons 10 p)) vlist)
                    )
                  )
                  (setq newpl (entmakex elist))
                  (princ "\n--> Polyline created from viewport clip boundary.")
                )
                (progn
                  (princ "\n--> ERROR: Clip boundary is not an LWPOLYLINE (spline/region clip unsupported).")
                )
              )
            )

            ((and center w h)
              (setq p1 (list (- (car center) (/ w 2.0)) (- (cadr center) (/ h 2.0)) 0.0)
                    p2 (list (+ (car center) (/ w 2.0)) (- (cadr center) (/ h 2.0)) 0.0)
                    p3 (list (+ (car center) (/ w 2.0)) (+ (cadr center) (/ h 2.0)) 0.0)
                    p4 (list (- (car center) (/ w 2.0)) (+ (cadr center) (/ h 2.0)) 0.0)
              )
              (setq newpl
                (entmakex
                  (list
                    '(0 . "LWPOLYLINE")
                    '(100 . "AcDbEntity")
                    (cons 8 outlayer)
                    '(100 . "AcDbPolyline")
                    '(90 . 4)
                    '(70 . 1)
                    (cons 10 (list (car p1) (cadr p1)))
                    (cons 10 (list (car p2) (cadr p2)))
                    (cons 10 (list (car p3) (cadr p3)))
                    (cons 10 (list (car p4) (cadr p4)))
                  )
                )
              )
              (princ "\n--> Polyline created from viewport frame.")
            )

            (t
              (princ "\n--> ERROR: Could not read viewport geometry (DXF 10/40/41 missing).")
            )
          )

          (if newpl
            (progn
              (initget "Yes No")
              (setq ans (getkword "\nDuplicate and CHSPACE into viewport? [Yes/No] <No>: "))
              (if (= ans "Yes")
                (progn
                  (VP2PL:CopyToVP newpl (cdr (assoc 10 edata)))
                  (princ "\n--> Duplicate created and CHSPACE'd into model space.")
                )
              )
            )
          )

          (princ)
        )
      )
    )
  )
)

(defun EE:space-ents (/ ss i out)
  (if (setq ss (ssget "_A"))
    (progn
      (setq i 0)
      (repeat (sslength ss) (setq out (cons (ssname ss i) out) i (1+ i)))
    )
  )
  out
)

(defun EE:finish-cmd (/ n)
  (setq n 0)
  (while (and (> (getvar "CMDACTIVE") 0) (< n 12))
    (command "")
    (setq n (1+ n))
  )
  ;; still waiting after 12 defaults: cancel it, or every later step would be typed into it
  (repeat 3 (if (> (getvar "CMDACTIVE") 0) (command)))
)

;; What an object in the Block Editor is. A parameter or a grip there may have no readable data
(defun EE:kind (e / k)
  (cond
    ((setq k (cdr (assoc 0 (entget e)))) (strcase k))
    ((and (setq k (vl-catch-all-apply 'vla-get-ObjectName (list (vlax-ename->vla-object e)))) (= (type k) 'STR))
     (strcase k)
    )
    ("")
  )
)

;; the drawn objects of the open block, without its parameters and grips
(defun EE:drawn (/ ss)
  (setq ss (ssadd))
  (foreach e (EE:space-ents)
    (if (and (entget e) (not (wcmatch (EE:kind e) "*PARAMETER*,*GRIP*"))) (ssadd e ss))
  )
  ss
)

;; the parameter of the open block; n picks one when the drawing does not say which object it is
(defun EE:param (n / all named)
  (foreach e (EE:space-ents)
    (cond
      ((wcmatch (EE:kind e) "*PARAMETER*") (setq named e))
      ((wcmatch (EE:kind e) "*GRIP*"))
      ((not (entget e)) (setq all (cons e all)))
    )
  )
  (cond (named) ((nth (min n (max 0 (1- (length all)))) all)))
)

;; does the saved block have an action? Read from the data of the block itself
(defun EE:has-action (name / b found)
  (setq b (vla-item (vla-get-Blocks (vla-get-ActiveDocument (vlax-get-acad-object))) name))
  (if (= (vla-get-HasExtensionDictionary b) :vlax-true)
    (foreach g (dictsearch (vlax-vla-object->ename (vla-GetExtensionDictionary b)) "ACAD_ENHANCEDBLOCK")
      (if (and (= (car g) 360) (wcmatch (strcase (cond ((cdr (assoc 0 (entget (cdr g))))) (""))) "BLOCK*ACTION"))
        (setq found t)
      )
    )
  )
  found
)

(defun EE:cmd-DYNROTBLOCK ( / ss bn bp gp bpblk origin rawvec greplocal ssblk
                          blkref ssclip oldosmode pickosmode try param )

  (setq origin (list 0.0 0.0 0.0))

  (setq ss (ssget (list (cons -4 "<NOT")
                        (cons 0 "TEXT,MTEXT,LEADER,MULTILEADER,DIMENSION")
                        (cons -4 "NOT>"))))
  (if (not ss)
    (princ "\nNo selection.")
    (progn

      (setq bn nil)
      (while (not bn)
        (setq bn (getstring T "\nBlock name: "))
        (cond
          ((= bn "")
           (princ "\nName required.")
           (setq bn nil)
          )
          ((tblsearch "BLOCK" bn)
           (princ (strcat "\n\"" bn "\" already exists."))
           (setq bn nil)
          )
        )
      )

      (setq pickosmode (getvar "OSMODE"))
      (setvar "OSMODE" 33)

      (setq bp (getpoint "\nSpecify base point (rotation center): "))
      (if (not bp)
        (progn
          (setvar "OSMODE" pickosmode)
          (princ "\nCancelled.")
        )
        (progn
          (setq gp (getpoint bp "\nSpecify rotation distance / grip point: "))
          (setvar "OSMODE" pickosmode)
          (if (not gp)
            (princ "\nCancelled.")
            (progn

              (setq bpblk bp)
              (setq greplocal (mapcar '- gp bp))

              (command "_.undo" "_begin")
              (command "_.-BLOCK" bn bpblk ss "")
              (command "_.-INSERT" bn bpblk "1" "" "0")
              (setq blkref (entlast))
              (command "_.CHPROP" blkref "" "_LA" "0" "")
              (command "_.undo" "_end")

              ;; "Select parameter:" is a pick. Releases differ in what they take from a script, so the
              ;; saved block is looked at, and the next way is tried only when it has no rotate action
              (setq oldosmode (getvar "OSMODE") try 0)
              (while (and (< try 5) (not (EE:has-action bn)))
                (command "_.-BEDIT" bn)
                (setvar "OSMODE" 0)
                (setq ssblk (EE:drawn))
                (if (= try 0)
                  (progn
                    (command "_.CHPROP" ssblk "" "_LA" "0" "")
                    (EE:finish-cmd)
                    (command "_.BPARAMETER" "_Rotation" origin greplocal "0" (mapcar '(lambda (v) (* 1.4 v)) greplocal))
                    (EE:finish-cmd)
                  )
                )
                (setq param (EE:param (cdr (nth try '((0 . 0) (0 . 1) (1 . 0) (2 . 0) (2 . 1))))))
                (if param
                  (progn
                    (command "_.BACTIONTOOL" "_Rotate"
                      (nth (car (nth try '((0 . 0) (0 . 1) (1 . 0) (2 . 0) (2 . 1)))) (list (list param greplocal) greplocal param))
                      ssblk "")
                    (EE:finish-cmd)
                  )
                )
                (command "_.BSAVE")
                (EE:finish-cmd)
                (command "_.BCLOSE")
                (EE:finish-cmd)
                (setq try (1+ try))
              )
              (setvar "OSMODE" oldosmode)
              (if (not (EE:has-action bn))
                (princ "\nThe rotation grip could not be added. The block was saved without it.")
              )

              (if blkref
                (progn
                  (setq ssclip (ssadd))
                  (setq ssclip (ssadd blkref ssclip))
                  (command "_.COPYBASE" bpblk ssclip "")
                  (command "_.ZOOM" "_Object" blkref "")
                )
              )
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun c:DYNROTBLOCK () (EE:guard 'EE:cmd-DYNROTBLOCK))

(defun C:CHORD ( / ss n i ent obj stpt endpt elev made skipped)
  (setq made 0 skipped 0)
  (prompt "\nSelect polylines to chord (endpoint-to-endpoint): ")
  (setq ss (ssget '((0 . "LWPOLYLINE"))))
  (if (not ss)
    (prompt "\nNo polylines selected.")
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (setq obj (vlax-ename->vla-object ent))
        (if (= (vla-get-Closed obj) :vlax-true)
          (progn
            (setq skipped (1+ skipped))
            (prompt (strcat "\nSkipped closed polyline, handle " (vla-get-Handle obj)))
          )
          (progn
            (setq stpt  (vlax-curve-getStartPoint obj))
            (setq endpt (vlax-curve-getEndPoint obj))
            (setq elev  (caddr stpt))
            (entmakex
              (list
                (cons 0 "LWPOLYLINE")
                (cons 100 "AcDbEntity")
                (cons 8 (getvar "CLAYER"))
                (cons 100 "AcDbPolyline")
                (cons 90 2)
                (cons 70 0)
                (cons 38 elev)
                (cons 10 (list (car stpt) (cadr stpt)))
                (cons 10 (list (car endpt) (cadr endpt)))
              )
            )
            (entdel ent)
            (setq made (1+ made))
          )
        )
        (setq i (1+ i))
      )
      (prompt (strcat "\nCHORD complete. Created: " (itoa made) "  Skipped (closed, not deleted): " (itoa skipped)))
    )
  )
  (princ)
)

(defun mdpc:midpoint (ent / obj totallen)
  (setq obj (vlax-ename->vla-object ent))
  (setq totallen (vlax-curve-getDistAtParam obj (vlax-curve-getEndParam obj)))
  (vlax-curve-getPointAtDist obj (/ totallen 2.0))
)

(defun mdpc:build (wcspts / normal ocspts elev dxf pt)
  (setq normal (trans '(0.0 0.0 1.0) 1 0 T))
  (setq ocspts nil)
  (foreach pt wcspts
    (setq ocspts (append ocspts (list (trans pt 0 normal))))
  )
  (setq elev (caddr (car ocspts)))
  (setq dxf
    (list
      (cons 0 "LWPOLYLINE")
      (cons 100 "AcDbEntity")
      (cons 8 (getvar "CLAYER"))
      (cons 100 "AcDbPolyline")
      (cons 90 (length ocspts))
      (cons 70 0)
      (cons 38 elev)
      (cons 210 normal)
    )
  )
  (foreach pt ocspts
    (setq dxf (append dxf (list (cons 10 (list (car pt) (cadr pt))))))
  )
  (entmakex dxf)
)

(defun c:MIDPOINTCONNECT ( / ss filtered ents skipped-nonpoly ent edata
                              skipped-vcount skipped-closed pairs p keyed sorted newent)
  (setq ss (ssget "_I"))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect single-segment polylines to connect by midpoint, then Enter: ")
      (setq ss (ssget))
    )
  )
  (if (or (not ss) (= (sslength ss) 0))
    (princ "\nMIDPOINTCONNECT: nothing selected.")
    (progn
      (setq filtered (bac:filter-lwpolylines ss))
      (setq ents (car filtered))
      (setq skipped-nonpoly (cdr filtered))
      (setq pairs nil skipped-vcount 0 skipped-closed 0)
      (foreach ent ents
        (setq edata (entget ent))
        (cond
          ((/= (cdr (assoc 90 edata)) 2)
            (setq skipped-vcount (1+ skipped-vcount))
            (princ (strcat "\n  [skip] handle " (cdr (assoc 5 edata)) ": not single-segment (2 vertices)."))
          )
          ((= 1 (logand 1 (cdr (assoc 70 edata))))
            (setq skipped-closed (1+ skipped-closed))
            (princ (strcat "\n  [skip] handle " (cdr (assoc 5 edata)) ": closed polyline."))
          )
          (T
            (setq pairs (cons (cons (mdpc:midpoint ent) ent) pairs))
          )
        )
      )
      (setq pairs (reverse pairs))
      (cond
        ((< (length pairs) 2)
          (princ (strcat "\nMIDPOINTCONNECT: need at least 2 qualifying single-segment polylines; found "
                         (itoa (length pairs)) "."))
        )
        (T
          (setq keyed nil)
          (foreach p pairs
            (setq keyed (cons (cons (car (trans (car p) 0 1)) p) keyed))
          )
          (setq keyed (mapcar '(lambda (k) (nth k keyed)) (vl-sort-i keyed '(lambda (a b) (< (car a) (car b))))))
          (setq sorted (mapcar 'cdr keyed))
          (setq newent (mdpc:build (mapcar 'car sorted)))
          (if newent
            (princ (strcat "\nMIDPOINTCONNECT: polyline created through " (itoa (length sorted))
                           " midpoint(s), left to right (current UCS X)."))
            (princ "\nMIDPOINTCONNECT: entmakex failed. Nothing created.")
          )
        )
      )
      (if (> skipped-nonpoly 0)
        (princ (strcat "\n  " (itoa skipped-nonpoly) " non-LWPOLYLINE entit"
                       (if (= skipped-nonpoly 1) "y" "ies") " in selection ignored."))
      )
      (if (> skipped-vcount 0)
        (princ (strcat "\n  " (itoa skipped-vcount) " polyline(s) skipped (not single-segment)."))
      )
      (if (> skipped-closed 0)
        (princ (strcat "\n  " (itoa skipped-closed) " closed polyline(s) skipped."))
      )
    )
  )
  (princ)
)

(defun c:COLBBB ( / *error* ss i ename edata bname flags blkdefs skiplist
                    bn beent walkent wdata newdata cnt totalcnt)

  (defun *error* (msg)
    (if (not (member msg '("Function cancelled" "quit / exit abort" nil)))
      (princ (strcat "\nCOLBBB error: " msg))
    )
    (princ)
  )

  (setq blkdefs nil skiplist nil totalcnt 0)

  (prompt "\nCOLBBB: sets every entity in the selected block's DEFINITION to BYBLOCK (affects all inserts of that block).")
  (prompt "\nSelect block reference(s): ")
  (setq ss (ssget '((0 . "INSERT"))))

  (if (not ss)
    (prompt "\nNo block references selected.")
    (progn
      (setq i 0)
      (repeat (sslength ss)
        (setq ename (ssname ss i)
              edata (entget ename)
              bname (cdr (assoc 2 edata))
        )
        (if (and bname (not (member bname blkdefs)) (not (member bname skiplist)))
          (progn
            (setq beent (tblsearch "BLOCK" bname))
            (setq flags (if beent (cdr (assoc 70 beent)) 0))
            (if (and beent (= 0 (logand flags 4)))
              (setq blkdefs (cons bname blkdefs))
              (setq skiplist (cons bname skiplist))
            )
          )
        )
        (setq i (1+ i))
      )

      (if skiplist
        (progn
          (prompt "\nSkipped (xref-dependent or missing) block definitions:")
          (foreach bn skiplist (prompt (strcat " " bn)))
        )
      )

      (if (null blkdefs)
        (prompt "\nNo eligible block definitions found.")
        (progn
          (foreach bn blkdefs
            (setq cnt 0)
            (setq beent (tblobjname "BLOCK" bn))
            (setq walkent (entnext beent))
            (while walkent
              (setq wdata (entget walkent))
              (setq newdata wdata)
              (if (assoc 420 newdata)
                (setq newdata (vl-remove (assoc 420 newdata) newdata))
              )
              (if (assoc 62 newdata)
                (setq newdata (subst (cons 62 0) (assoc 62 newdata) newdata))
                (setq newdata (append newdata (list (cons 62 0))))
              )
              (entmod newdata)
              (setq cnt (1+ cnt))
              (setq walkent (entnext walkent))
            )
            (setq totalcnt (+ totalcnt cnt))
            (prompt (strcat "\n" bn ": " (itoa cnt) " entities set to BYBLOCK"))
          )
          (command "_.REGENALL")
          (prompt (strcat "\nCOLBBB complete. " (itoa totalcnt) " total entities set to BYBLOCK across "
                           (itoa (length blkdefs)) " block definition(s)."))
        )
      )
    )
  )
  (princ)
)

(defun BLKZERO:pad3 (n / s)
  (setq s (itoa n))
  (while (< (strlen s) 3) (setq s (strcat "0" s)))
  s
)

(defun BLKZERO:datestr ()
  (menucmd "M=$(edtime,$(getvar,date),YYYYMMDD)")
)

(defun BLKZERO:autoname (entcount / datestr base seq name)
  (setq datestr (BLKZERO:datestr))
  (setq base (strcat datestr "-BLK-" (itoa entcount) "-"))
  (setq seq 1)
  (setq name (strcat base (BLKZERO:pad3 seq)))
  (while (tblsearch "BLOCK" name)
    (setq seq (1+ seq))
    (setq name (strcat base (BLKZERO:pad3 seq)))
  )
  name
)

(defun BLKZERO:force-byblock (bn / walkent wdata newdata)
  (setq walkent (entnext (tblobjname "BLOCK" bn)))
  (while walkent
    (setq wdata (entget walkent))
    (setq newdata wdata)
    (if (assoc 420 newdata)
      (setq newdata (vl-remove (assoc 420 newdata) newdata))
    )
    (if (assoc 62 newdata)
      (setq newdata (subst (cons 62 0) (assoc 62 newdata) newdata))
      (setq newdata (append newdata (list (cons 62 0))))
    )
    (if (assoc 370 newdata)
      (setq newdata (subst (cons 370 -1) (assoc 370 newdata) newdata))
      (setq newdata (append newdata (list (cons 370 -1))))
    )
    (entmod newdata)
    (setq walkent (entnext walkent))
  )
)

(defun c:BLKZERO ( / *error* ss entcount bp input newname bpname cancelled
                     bn blkref)

  (defun *error* (msg)
    (if (not (member msg '("Function cancelled" "quit / exit abort" nil)))
      (princ (strcat "\nBLKZERO error: " msg))
    )
    (princ)
  )

  (setq ss (ssget "_I"))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (prompt "\nSelect entities for block (layer 0, color BYBLOCK): ")
      (setq ss (ssget))
    )
  )

  (if (or (null ss) (= (sslength ss) 0))
    (prompt "\nBLKZERO: nothing selected.")
    (progn
      (setq entcount (sslength ss))
      (setq bp nil bpname nil cancelled nil)

      (while (and (not bp) (not cancelled))
        (initget "Name")
        (setq input (getpoint "\nSpecify block base point (N=name this block): "))
        (cond
          ((null input) (setq cancelled T))
          ((and (= (type input) 'STR) (= input "Name"))
           (setq newname (getstring T "\nEnter block name: "))
           (cond
             ((= newname "") (prompt "\nName cannot be blank - unchanged."))
             ((not (snvalid newname)) (prompt "\nInvalid block name - unchanged."))
             ((tblsearch "BLOCK" newname) (prompt (strcat "\n\"" newname "\" already exists - unchanged.")))
             (T (setq bpname newname) (prompt (strcat "\nWill name block: " bpname)))
           )
          )
          (T (setq bp input))
        )
      )

      (if cancelled
        (prompt "\nBLKZERO: cancelled, nothing changed.")
        (progn
          (setq bn (if bpname bpname (BLKZERO:autoname entcount)))

          (command "_.UNDO" "_Begin")

          (command "_.CHPROP" ss "" "_LA" "0" "")

          (command "_.-BLOCK" bn bp ss "")
          (command "_.-INSERT" bn bp "1" "" "0")
          (setq blkref (entlast))

          (command "_.CHPROP" blkref "" "_LA" "0" "")

          (BLKZERO:force-byblock bn)

          (command "_.UNDO" "_End")

          (prompt (strcat "\nBLKZERO complete. Block \"" bn "\" (" (itoa entcount)
                           " entities) created on layer 0, reference on layer 0, "
                           "block-definition entities set to BYBLOCK color, BYLAYER lineweight."))
        )
      )
    )
  )
  (setq *error* nil)
  (princ)
)

(defun BN0:force-bylayer (bn / walkent wdata newdata)
  (setq walkent (entnext (tblobjname "BLOCK" bn)))
  (while walkent
    (setq wdata (entget walkent))
    (setq newdata wdata)
    (if (assoc 370 newdata)
      (setq newdata (subst (cons 370 -1) (assoc 370 newdata) newdata))
      (setq newdata (append newdata (list (cons 370 -1))))
    )
    (entmod newdata)
    (setq walkent (entnext walkent))
  )
)

(defun c:BN0 ( / *error* ss entcount bp input newname bpname cancelled
                 bn blkref)

  (defun *error* (msg)
    (if (not (member msg '("Function cancelled" "quit / exit abort" nil)))
      (princ (strcat "\nBN0 error: " msg))
    )
    (princ)
  )

  (setq ss (ssget "_I"))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (prompt "\nSelect entities for block (original layers + color kept, reference -> layer 0): ")
      (setq ss (ssget))
    )
  )

  (if (or (null ss) (= (sslength ss) 0))
    (prompt "\nBN0: nothing selected.")
    (progn
      (setq entcount (sslength ss))
      (setq bp nil bpname nil cancelled nil)

      (prompt "\nEnter block name <auto>: ")
      (setq newname (getstring T))
      (cond
        ((or (null newname) (= newname "")) (setq bpname nil))
        ((not (snvalid newname))
         (prompt "\nInvalid block name - will auto-name.")
         (setq bpname nil)
        )
        ((tblsearch "BLOCK" newname)
         (prompt (strcat "\n\"" newname "\" already exists - will auto-name."))
         (setq bpname nil)
        )
        (T (setq bpname newname))
      )

      (setq input (getpoint "\nSpecify block base point: "))
      (if (null input) (setq cancelled T) (setq bp input))

      (if cancelled
        (prompt "\nBN0: cancelled, nothing changed.")
        (progn
          (setq bn (if bpname bpname (BLKZERO:autoname entcount)))

          (command "_.UNDO" "_Begin")

          (command "_.-BLOCK" bn bp ss "")
          (command "_.-INSERT" bn bp "1" "" "0")
          (setq blkref (entlast))

          (command "_.CHPROP" blkref "" "_LA" "0" "")

          (BN0:force-bylayer bn)

          (command "_.UNDO" "_End")

          (prompt (strcat "\nBN0 complete. Block \"" bn "\" (" (itoa entcount)
                           " entities, original layers + color preserved) created, "
                           "reference on layer 0, block-definition entities "
                           "set to BYLAYER lineweight only."))
        )
      )
    )
  )
  (setq *error* nil)
  (princ)
)

(defun EZBZ:DOMINANCE-RATIO () 1.5)

(defun EZBZ:fallback-point (ent / edata etype obj pt)
  (setq edata (entget ent))
  (setq etype (cdr (assoc 0 edata)))
  (setq pt nil)
  (cond
    ((member etype '("LINE" "ARC" "CIRCLE" "ELLIPSE" "LWPOLYLINE" "SPLINE" "POLYLINE"))
     (setq obj (vlax-ename->vla-object ent))
     (setq pt (vl-catch-all-apply 'vlax-curve-getStartPoint (list obj)))
     (if (vl-catch-all-error-p pt) (setq pt nil))
    )
    ((member etype '("INSERT" "TEXT" "MTEXT"))
     (setq pt (trans (cdr (assoc 10 edata)) ent 0))
    )
  )
  (if (not pt) (setq pt (trans '(0.0 0.0 0.0) ent 0)))
  pt
)

(defun EZBZ:EDGE-TOL-FACTOR () 0.001)

(defun EZBZ:edge-tol (overallmin overallmax)
  (max 0.01 (* (EZBZ:EDGE-TOL-FACTOR) (distance overallmin overallmax)))
)

(defun EZBZ:edge-score (pt overallmin overallmax tol / score)
  (setq score 0)
  (if (or (equal (car pt) (car overallmin) tol) (equal (car pt) (car overallmax) tol))
    (setq score (1+ score))
  )
  (if (or (equal (cadr pt) (cadr overallmin) tol) (equal (cadr pt) (cadr overallmax) tol))
    (setq score (1+ score))
  )
  score
)

(defun EZBZ:pline-edge-candidates (ent overallmin overallmax tol
                                    / edata closed verts n i prevpt curpt nextpt
                                      bprev bcur wpt sc out iscorner)
  (setq edata (entget ent))
  (setq closed (= 1 (logand 1 (cdr (assoc 70 edata)))))
  (setq verts (bac:get-vertices edata))
  (setq n (length verts))
  (setq *bac:debug* nil)
  (setq out nil i 0)
  (while (< i n)
    (setq curpt (car (nth i verts)))
    (setq bcur  (cdr (nth i verts)))
    (setq iscorner nil)
    (if (or closed (and (> i 0) (< i (1- n))))
      (progn
        (setq bprev  (cdr (nth (if (> i 0) (1- i) (1- n)) verts)))
        (setq prevpt (car (nth (if (> i 0) (1- i) (1- n)) verts)))
        (setq nextpt (car (nth (if (< i (1- n)) (1+ i) 0) verts)))
        (setq iscorner (bac:vertex-is-corner prevpt curpt nextpt bprev bcur 179.5 1e-6 "EZBZ"))
      )
    )
    (if (or iscorner (and (not closed) (or (= i 0) (= i (1- n)))))
      (progn
        (setq wpt (trans (list (car curpt) (cdr curpt) 0.0) ent 0))
        (setq sc (EZBZ:edge-score wpt overallmin overallmax tol))
        (if (> sc 0) (setq out (cons (cons wpt sc) out)))
      )
    )
    (setq i (1+ i))
  )
  out
)

(defun EZBZ:pline-better (a b)
  (cond
    ((/= (cdr a) (cdr b)) (> (cdr a) (cdr b)))
    ((/= (car (car a)) (car (car b))) (< (car (car a)) (car (car b))))
    (T (< (cadr (car a)) (cadr (car b))))
  )
)

(defun c:EZBLKZERO ( / *error* ss entcount ent edata etype ext i thissize
                       sizes overallmin overallmax circcands
                       center r avg bestcirc tol plinecands bestpline
                       qualifiedcirc qualifiedpline bp strategy
                       centroidpt nearestpt nearestdist thisobj thispt thisdist
                       bn blkref oldcmdecho)

  (defun *error* (msg)
    (if (not (member msg '("Function cancelled" "quit / exit abort" nil)))
      (princ (strcat "\nEZBLKZERO error: " msg))
    )
    (princ)
  )

  (setq ss (ssget "_I"))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (prompt "\nSelect entities for block (auto basepoint, layer 0, colors BYBLOCK): ")
      (setq ss (ssget))
    )
  )

  (if (or (null ss) (= (sslength ss) 0))
    (prompt "\nEZBLKZERO: nothing selected.")
    (progn
      (setq entcount (sslength ss))

      (setq overallmin nil overallmax nil sizes nil circcands nil)
      (setq i 0)
      (repeat entcount
        (setq ent (ssname ss i))
        (setq edata (entget ent))
        (setq etype (cdr (assoc 0 edata)))
        (setq ext (bb-entity-wcs-extents ent))
        (if ext
          (progn
            (setq thissize (distance (car ext) (cadr ext)))
            (setq sizes (cons thissize sizes))
            (if (null overallmin)
              (progn (setq overallmin (car ext)) (setq overallmax (cadr ext)))
              (progn
                (setq overallmin (car (bb-fold (car ext) overallmin overallmax)))
                (setq overallmax (cadr (bb-fold (car ext) overallmin overallmax)))
                (setq overallmin (car (bb-fold (cadr ext) overallmin overallmax)))
                (setq overallmax (cadr (bb-fold (cadr ext) overallmin overallmax)))
              )
            )
          )
        )
        (cond
          ((= etype "CIRCLE")
           (setq center (trans (cdr (assoc 10 edata)) ent 0))
           (setq r (cdr (assoc 40 edata)))
           (setq circcands (cons (cons center (* 2.0 r)) circcands))
          )
        )
        (setq i (1+ i))
      )

      (setq avg (if sizes (/ (apply '+ sizes) (float (length sizes))) 0.0))

      (setq qualifiedcirc nil)
      (if circcands
        (progn
          (setq bestcirc (car (vl-sort circcands '(lambda (a b) (> (cdr a) (cdr b))))))
          (if (or (= entcount 1) (>= (cdr bestcirc) (* (EZBZ:DOMINANCE-RATIO) avg)))
            (setq qualifiedcirc bestcirc)
          )
        )
      )

      (setq qualifiedpline nil)
      (if overallmin
        (progn
          (setq tol (EZBZ:edge-tol overallmin overallmax))
          (setq plinecands nil)
          (setq i 0)
          (repeat entcount
            (setq ent (ssname ss i))
            (if (= (cdr (assoc 0 (entget ent))) "LWPOLYLINE")
              (setq plinecands
                (append plinecands (EZBZ:pline-edge-candidates ent overallmin overallmax tol))
              )
            )
            (setq i (1+ i))
          )
          (if plinecands
            (setq bestpline (car (vl-sort plinecands 'EZBZ:pline-better)))
          )
          (if bestpline (setq qualifiedpline bestpline))
        )
      )

      (cond
        (qualifiedcirc
         (setq bp (car qualifiedcirc))
         (setq strategy (strcat "CIRCLE CENTER (diameter " (rtos (cdr qualifiedcirc) 2 2) ")"))
        )
        (qualifiedpline
         (setq bp (car qualifiedpline))
         (setq strategy
           (strcat "PLINE CORNER/ENDPOINT AT EDGE (score " (itoa (cdr qualifiedpline)) "/2)")
         )
        )
        (T
         (if (not overallmin)
           (progn

             (setq bp (EZBZ:fallback-point (ssname ss 0)))
             (setq strategy "FALLBACK (no measurable extents in selection -- used first entity's own anchor point)")
           )
           (progn

             (setq centroidpt
               (list (/ (+ (car overallmin) (car overallmax)) 2.0)
                     (/ (+ (cadr overallmin) (cadr overallmax)) 2.0)
                     0.0)
             )
             (setq nearestpt nil nearestdist nil)
             (setq i 0)
             (repeat entcount
               (setq ent (ssname ss i))
               (setq edata (entget ent))
               (setq etype (cdr (assoc 0 edata)))
               (setq thispt nil)
               (cond
                 ((member etype '("LINE" "ARC" "CIRCLE" "ELLIPSE" "LWPOLYLINE" "SPLINE" "POLYLINE"))
                  (setq thisobj (vlax-ename->vla-object ent))
                  (setq thispt (vl-catch-all-apply 'vlax-curve-getClosestPointTo (list thisobj centroidpt)))
                  (if (vl-catch-all-error-p thispt) (setq thispt nil))
                 )
                 ((member etype '("INSERT" "TEXT" "MTEXT"))
                  (setq thispt (trans (cdr (assoc 10 edata)) ent 0))
                 )
                 (T
                  (setq ext (bb-entity-wcs-extents ent))
                  (if ext

                    (setq thispt
                      (list (/ (+ (car (car ext)) (car (cadr ext))) 2.0)
                            (/ (+ (cadr (car ext)) (cadr (cadr ext))) 2.0)
                            0.0)
                    )
                  )
                 )
               )
               (if thispt
                 (progn
                   (setq thisdist (distance centroidpt thispt))
                   (if (or (null nearestdist) (< thisdist nearestdist))
                     (progn (setq nearestdist thisdist) (setq nearestpt thispt))
                   )
                 )
               )
               (setq i (1+ i))
             )
             (setq bp (if nearestpt nearestpt centroidpt))
             (setq strategy
               (strcat "CENTROID, snapped to nearest entity ("
                       (rtos (if nearestdist nearestdist 0.0) 2 2) " from bbox center)")
             )
           )
         )
        )
      )

      (setq bp (trans bp 0 1))

      (prompt (strcat "\n[EZBLKZERO] Basepoint strategy: " strategy "."))

      (setq bn (BLKZERO:autoname entcount))

      (setq oldcmdecho (getvar "CMDECHO"))
      (setvar "CMDECHO" 0)

      (command "_.UNDO" "_Begin")

      (command "_.CHPROP" ss "" "_LA" "0" "")

      (command "_.-BLOCK" bn bp ss "")
      (command "_.-INSERT" bn bp "1" "" "0")
      (setq blkref (entlast))

      (command "_.CHPROP" blkref "" "_LA" "0" "")

      (BLKZERO:force-byblock bn)

      (command "_.UNDO" "_End")

      (setvar "CMDECHO" oldcmdecho)

      (prompt (strcat "\nEZBLKZERO complete. Block \"" bn "\" (" (itoa entcount)
                       " entities) created on layer 0, reference on layer 0, "
                       "block-definition entities set to BYBLOCK color, BYLAYER lineweight."))
    )
  )
  (setq *error* nil)
  (princ)
)

(defun c:COPYINPLACE ( / *error* old-cmdecho ss lastBefore tail result failed ent newss n curLyr)
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*BREAK*")))
      (princ (strcat "\nCOPYINPLACE error: " msg)))
    (princ))
  (setq old-cmdecho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq ss (ssget))
  (if (not ss)
    (princ "\nNo objects selected.")
    (progn
      (setq curLyr (getvar "CLAYER"))
      (setq lastBefore (entlast))
      ;; Skip all subentities of the former last entity before copying.
      (while (and lastBefore (setq tail (entnext lastBefore)))
        (setq lastBefore tail))
      (command "_.COPY" ss "" "_Mode" "_Single" '(0 0 0) '(0 0 0))
      (setq newss (ssadd))
      (setq ent (if lastBefore (entnext lastBefore) (entnext)))
      (setq n 0 failed 0)
      (while ent
        (if (not (member (cdr (assoc 0 (entget ent))) '("ATTRIB" "SEQEND" "VERTEX")))
          (progn
            (setq result (vl-catch-all-apply
              '(lambda (e lay) (vla-put-Layer (vlax-ename->vla-object e) lay))
              (list ent curLyr)))
            (if (vl-catch-all-error-p result)
              (setq failed (1+ failed))
              (setq newss (ssadd ent newss) n (1+ n)))
          )
        )
        (setq ent (entnext ent))
      )
      (if (> failed 0)
        (princ (strcat "\nCopies left on their original layers: " (itoa failed))))
      (if (> n 0)
        (command "_.DRAWORDER" newss "" "_Front")
      )
      (princ (strcat "\n>> " (itoa n) " OBJECT(S) COPIED IN PLACE TO LAYER \"" curLyr "\", BROUGHT TO FRONT <<"))
    )
  )
  (setvar "CMDECHO" old-cmdecho)
  (princ)
)

(setq *BXP:MAXITER* 10000)

(setq *BXP:KILL-ALWAYS* '("SPLINE" "ELLIPSE"))

(setq *BXP:KILL-TYPES* '("ARC" "CIRCLE"))

(setq *BXP:KILL-IN-SUBBLOCKS* nil)

(defun BXP:zero-width-p (en ed / ty ok e ed2 pr)
  (setq ty (cdr (assoc 0 ed)) ok T)
  (foreach pr ed
    (if (and (member (car pr) '(40 41 43)) (> (abs (cdr pr)) 1.0e-9))
      (setq ok nil)))
  (if (and ok (= ty "POLYLINE"))
    (progn
      (setq e (entnext en))
      (while (and e ok)
        (setq ed2 (entget e))
        (if (= (cdr (assoc 0 ed2)) "SEQEND")
          (setq e nil)
          (progn
            (foreach pr ed2
              (if (and (member (car pr) '(40 41)) (> (abs (cdr pr)) 1.0e-9))
                (setq ok nil)))
            (setq e (entnext e))
          )
        )
      )
    )
  )
  ok
)

(defun BXP:xref-p (ed / tb)
  (setq tb (tblsearch "BLOCK" (cdr (assoc 2 ed))))
  (and tb (/= 0 (logand 4 (cdr (assoc 70 tb)))))
)

(defun BXP:explode-one (en / before e ty ents n)
  (setq before (entlast) ents nil)
  (command "_.EXPLODE" en)
  (setq n 0)
  (while (and (> (getvar "CMDACTIVE") 0) (< n 12)) (command "") (setq n (1+ n)))
  (repeat 3 (if (> (getvar "CMDACTIVE") 0) (command)))
  (if (equal (entlast) before)
    nil
    (progn
      (setq e (if before (entnext before) (entnext)))
      (while e
        (setq ty (cdr (assoc 0 (entget e))))
        (if (not (member ty '("VERTEX" "SEQEND" "ATTRIB")))
          (setq ents (cons e ents)))
        (setq e (entnext e))
      )
      (reverse ents)
    )
  )
)

(defun BXP:solidify (en / ed obj r issolid)
  (setq ed (entget en))
  (setq issolid (and (= 1 (cdr (assoc 70 ed)))
                     (member (cdr (assoc 450 ed)) '(nil 0))))
  (setq obj (vlax-ename->vla-object en))
  (if issolid
    (setq r 0)
    (progn
      (setq r (vl-catch-all-apply
                (function (lambda ()
                  (vla-put-HatchObjectType obj 0)
                  (vla-SetPattern obj 1 "SOLID")))
                nil))
      (setq r (if (vl-catch-all-error-p r) -1 1))
    )
  )

  (vl-catch-all-apply
    (function (lambda () (vla-put-PatternScale obj 1.0)))
    nil)
  r
)

(defun BXP:disassoc (en)
  (if (= "HATCH" (cdr (assoc 0 (entget en))))
    (vl-catch-all-apply
      (function (lambda ()
        (vla-put-AssociativeHatch (vlax-ename->vla-object en) :vlax-false))))
  )
)

(defun BXP:process-block (top / pending results nexp failed e ed new cnt own
                                 r nsol nsf nkill keep ty)
  (setq pending (list top) results nil nexp 0 failed nil cnt 0 own nil)

  (while (and pending (< cnt *BXP:MAXITER*))
    (setq e (car pending) pending (cdr pending) cnt (1+ cnt) ed (entget e))
    (if (and (= "INSERT" (cdr (assoc 0 ed))) (not (BXP:xref-p ed)))
      (progn
        (setq new (BXP:explode-one e))
        (if new
          (progn
            (setq nexp (1+ nexp))
            (foreach n new (BXP:disassoc n))
            (foreach n new
              (if (= "INSERT" (cdr (assoc 0 (entget n))))
                (setq pending (append pending (list n)))
                (progn
                  (setq results (cons n results))
                  (if (equal e top) (setq own (cons n own)))
                )
              )
            )
          )
          (setq failed (cons (cdr (assoc 5 ed)) failed)
                results (cons e results))
        )
      )
      (setq results (cons e results))
    )
  )
  (setq results (reverse results))

  (foreach e results (BXP:disassoc e))

  (setq nkill 0 keep nil)
  (foreach e results
    (setq ed (entget e) ty (cdr (assoc 0 ed)))
    (if (or (member ty *BXP:KILL-ALWAYS*)
            (and (or *BXP:KILL-IN-SUBBLOCKS* (member e own))
                 (or (member ty *BXP:KILL-TYPES*)
                     (and (member ty '("LWPOLYLINE" "POLYLINE")) (BXP:zero-width-p e ed)))))
      (progn (entdel e) (setq nkill (1+ nkill)))
      (setq keep (cons e keep))
    )
  )
  (setq results (reverse keep))

  (setq nsol 0 nsf 0)
  (foreach e results
    (if (= "HATCH" (cdr (assoc 0 (entget e))))
      (progn
        (setq r (BXP:solidify e))
        (cond ((= r 1) (setq nsol (1+ nsol)))
              ((= r -1) (setq nsf (1+ nsf))))
      )
    )
  )

  (list nexp nkill nsol nsf failed)
)

(defun BXP:set-layer-lock (lname lock / en rec flags newf r)
  (setq en (tblobjname "LAYER" lname))
  (if (null en)
    nil
    (progn
      (setq rec (entget en) flags (cdr (assoc 70 rec)))
      (setq newf (if lock (logior flags 4) (logand flags (~ 4))))
      (if (/= newf flags)
        (progn
          (setq r (vl-catch-all-apply 'entmod (list (subst (cons 70 newf) (assoc 70 rec) rec))))
          (if (or (vl-catch-all-error-p r) (null r))
            (vl-catch-all-apply
              (function (lambda ()
                (vla-put-Lock
                  (vla-item (vla-get-Layers (vla-get-ActiveDocument (vlax-get-acad-object))) lname)
                  (if lock :vlax-true :vlax-false))))
              nil)
          )
        )
      )
      (eq (/= 0 (logand 4 (cdr (assoc 70 (tblsearch "LAYER" lname))))) (if lock T nil))
    )
  )
)

(defun BXP:unlock-all ( / rec names done ln)
  (setq names nil rec (tblnext "LAYER" T))
  (while rec
    (if (and (/= 0 (logand 4 (cdr (assoc 70 rec))))
             (not (vl-string-search "|" (cdr (assoc 2 rec)))))
      (setq names (cons (cdr (assoc 2 rec)) names))
    )
    (setq rec (tblnext "LAYER"))
  )
  (setq done nil)
  (foreach ln names
    (if (BXP:set-layer-lock ln nil) (setq done (cons ln done)))
  )
  done
)

(defun BXP:cleanup (oldecho uopen unlocked / ln)
  (foreach ln unlocked (BXP:set-layer-lock ln T))
  (repeat 3
    (if (> (getvar "CMDACTIVE") 0) (vl-catch-all-apply 'command-s (list "")))
  )
  (if uopen (vl-catch-all-apply 'command-s (list "_.UNDO" "_E")))
  (if oldecho (setvar "CMDECHO" oldecho))
)

(defun c:BLKXP ( / *error* oldecho uopen unlocked nlock ss pss ent lst i top r nblk
                   tot-b tot-x tot-s tot-sf allfail)
  (defun *error* (m)
    (BXP:cleanup oldecho uopen unlocked)
    (if (and m (not (wcmatch (strcase m) "*CANCEL*,*QUIT*,*EXIT*")))
      (princ (strcat "\nBLKXP error: " m)))
    (princ)
  )

  (setq pss (ssget "_I"))
  (setq ss nil)
  (if (and pss (> (sslength pss) 0))
    (progn
      (sssetfirst nil nil)
      (setq ss (ssadd) i 0)
      (repeat (sslength pss)
        (setq ent (ssname pss i))
        (if (= (cdr (assoc 0 (entget ent))) "INSERT") (ssadd ent ss))
        (setq i (1+ i))
      )
      (if (= (sslength ss) 0) (setq ss nil))
    )
  )

  (setq oldecho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (command "_.UNDO" "_BE")
  (setq uopen T)
  (setq unlocked (BXP:unlock-all))
  (setq nlock (length unlocked))
  (if (null ss)
    (progn
      (princ "\nSelect block references: ")
      (setq ss (ssget '((0 . "INSERT"))))
    )
  )

  (if (null ss)
    (progn
      (BXP:cleanup oldecho uopen unlocked)
      (setq uopen nil unlocked nil)
      (princ "\nNothing selected.")
    )
    (progn

      (setq lst nil i 0 nblk (sslength ss))
      (repeat nblk
        (setq lst (cons (ssname ss i) lst) i (1+ i)))
      (setq lst (reverse lst))

      (setq tot-b 0 tot-x 0 tot-s 0 tot-sf 0 allfail nil)
      (foreach top lst
        (setq r (vl-catch-all-apply 'BXP:process-block (list top)))
        (if (vl-catch-all-error-p r)
          (setq allfail (cons (strcat "ERR:" (vl-catch-all-error-message r)) allfail))
          (setq tot-b  (+ tot-b  (nth 0 r))
                tot-x  (+ tot-x  (nth 1 r))
                tot-s  (+ tot-s  (nth 2 r))
                tot-sf (+ tot-sf (nth 3 r))
                allfail (append (nth 4 r) allfail))
        )
      )

      (BXP:cleanup oldecho uopen unlocked)
      (setq uopen nil unlocked nil)

      (princ (strcat "\nBLKXP: " (itoa nblk) " selected | "
                     (itoa tot-b) " block refs exploded (incl. nested) | "
                     (itoa tot-x) " outline entit(ies) deleted (spline/ellipse/arc/circle/0-width pline) | "
                     (itoa tot-s) " hatch(es) set SOLID"
                     (if (> nlock 0)
                       (strcat " | " (itoa nlock) " locked layer(s) overridden and relocked")
                       "")))
      (if (> tot-sf 0)
        (princ (strcat "\n  WARNING: " (itoa tot-sf) " hatch(es) could not be set SOLID.")))
      (if allfail
        (princ (strcat "\n  NOT EXPLODED (handle/err): " (vl-princ-to-string allfail))))
    )
  )
  (princ)
)

(if (not (boundp '*raj:angtol*)) (setq *raj:angtol* 5.0))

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

(defun EE:blk-pick (verb / e ed lay done)
  (setq done nil e nil)
  (while (not done)
    (setvar "ERRNO" 0)
    (setq e (car (entsel (strcat "\nSelect block reference to " verb ": "))))
    (cond
      ((and (null e) (= (getvar "ERRNO") 7)) (princ "\nNothing there, try again."))
      ((null e) (setq done T))
      ((/= (cdr (assoc 0 (setq ed (entget e)))) "INSERT")
       (princ "\nThat is not a block reference.") (setq e nil))
      ((and (setq lay (tblsearch "LAYER" (cdr (assoc 8 ed))))
            (= 4 (logand 4 (cdr (assoc 70 lay)))))
       (princ "\nThat block is on a locked layer.") (setq e nil))
      (T (setq done T))
    )
  )
  e
)

(defun EE:blk-newname (old / base n def new)
  (setq base (vl-string-left-trim "*" old) n 0)
  (while (tblsearch "BLOCK" (setq def (strcat base "_" (itoa (setq n (1+ n)))))))
  (setq new nil)
  (while (null new)
    (setq new (getstring T (strcat "\nNew block name <" def ">: ")))
    (cond
      ((= new "") (setq new def))
      ((not (snvalid new)) (princ "\nThat name is not valid.") (setq new nil))
      ((tblsearch "BLOCK" new) (princ "\nA block with that name already exists.") (setq new nil))
    )
  )
  new
)

(defun EE:blk-clonedef (doc old new / app ver dbx srcblks tmpblks item)
  (setq app (vlax-get-acad-object))
  (setq ver (atoi (getvar "ACADVER")))
  (setq dbx
    (vl-catch-all-apply 'vla-GetInterfaceObject
      (list app (if (< ver 16) "ObjectDBX.AxDbDocument" (strcat "ObjectDBX.AxDbDocument." (itoa ver))))))
  (if (or (null dbx) (vl-catch-all-error-p dbx))
    (progn (princ "\nCould not open a temporary drawing database.") nil)
    (progn
      (setq srcblks (vla-get-Blocks doc) tmpblks (vla-get-Blocks dbx))
      (setq item
        (vl-catch-all-apply
          (function
            (lambda ( / copied)
              (vlax-invoke doc 'CopyObjects (list (vla-item srcblks old)) tmpblks)
              (setq copied
                (if (wcmatch old "`**")
                  (vla-item tmpblks (1- (vla-get-Count tmpblks)))
                  (vla-item tmpblks old)))
              (vla-put-Name copied new)
              (vlax-invoke dbx 'CopyObjects (list copied) srcblks)
              T
            )
          )
        )
      )
      (vlax-release-object dbx)
      (if (vl-catch-all-error-p item)
        (progn (princ (strcat "\nBlock copy failed: " (vl-catch-all-error-message item))) nil)
        T
      )
    )
  )
)

(defun EE:blk-copyrename (copyp / e obj doc old new dyn vals def)
  (if (setq e (EE:blk-pick (if copyp "copy under a new name" "rename")))
    (progn
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object))
            obj (vlax-ename->vla-object e))
      (setq old (if (vlax-property-available-p obj 'EffectiveName)
                  (vla-get-EffectiveName obj)
                  (vla-get-Name obj)))
      (setq new (EE:blk-newname old))
      (if (EE:blk-clonedef doc old new)
        (progn
          (if copyp (setq obj (vla-Copy obj)))
          (setq dyn (and (vlax-property-available-p obj 'IsDynamicBlock)
                         (= (vla-get-IsDynamicBlock obj) :vlax-true)))
          (if dyn
            (setq vals (mapcar 'vla-get-Value (vlax-invoke obj 'GetDynamicBlockProperties)))
          )
          (vla-put-Name obj new)
          (if dyn
            (mapcar
              (function
                (lambda (p v)
                  (if (/= (strcase (vla-get-PropertyName p)) "ORIGIN")
                    (vl-catch-all-apply 'vla-put-Value (list p v))
                  )
                )
              )
              (vlax-invoke obj 'GetDynamicBlockProperties)
              vals
            )
          )
          (setq def (vla-item (vla-get-Blocks doc) new))
          (if (= (vla-get-IsXRef def) :vlax-true) (vl-catch-all-apply 'vla-Reload (list def)))
          (if copyp
            (progn
              (sssetfirst nil (ssadd (vlax-vla-object->ename obj)))
              (princ (strcat "\nCopied as block " new ". Move the selected copy into place."))
            )
            (princ (strcat "\nReference now uses block " new "."))
          )
        )
      )
    )
  )
  (princ)
)

(defun c:CB ( / *error*)
  (defun *error* (msg)
    (if (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*"))
      (princ (strcat "\nCB error: " msg)))
    (princ))
  (EE:blk-copyrename T)
)

(defun c:RB ( / *error*)
  (defun *error* (msg)
    (if (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*"))
      (princ (strcat "\nRB error: " msg)))
    (princ))
  (EE:blk-copyrename nil)
)

(defun PLO:verts (e / out p)
  ;; vertices of a lightweight polyline as (point . bulge), in order
  (setq out '() p nil)
  (foreach g (entget e)
    (cond
      ((= (car g) 10)
       (if p (setq out (cons (cons p 0.0) out)))
       (setq p (cdr g)))
      ((and (= (car g) 42) p)
       (setq out (cons (cons p (cdr g)) out) p nil))
    )
  )
  (if p (setq out (cons (cons p 0.0) out)))
  (reverse out)
)

(defun PLO:reverse (vs / pts bs i out)
  ;; reverse a vertex list; each bulge moves to the other end of its segment and flips sign
  (setq pts (mapcar 'car vs) bs (mapcar 'cdr vs) i (1- (length vs)) out '())
  (while (>= i 0)
    (setq out (cons (cons (nth i pts) (if (> i 0) (- (nth (1- i) bs)) 0.0)) out))
    (setq i (1- i))
  )
  (reverse out)
)

(defun PLO:maxwidth (e / w)
  (setq w (cond ((cdr (assoc 43 (entget e)))) (0.0)))
  (foreach g (entget e)
    (if (and (member (car g) '(40 41)) (> (cdr g) w)) (setq w (cdr g)))
  )
  w
)

(defun PLO:offset (e d / r)
  (setq r (vl-catch-all-apply 'vla-offset (list (vlax-ename->vla-object e) d)))
  (if (vl-catch-all-error-p r)
    nil
    (mapcar 'vlax-vla-object->ename (vlax-safearray->list (vlax-variant-value r)))
  )
)

(defun PLO:make (vs closed src / ed dxf)
  (setq ed (entget src))
  (setq dxf (list '(0 . "LWPOLYLINE") '(100 . "AcDbEntity") (assoc 8 ed) '(100 . "AcDbPolyline")
                  (cons 90 (length vs)) (cons 70 (if closed 1 0)) '(43 . 0.0)
                  (cons 38 (cond ((cdr (assoc 38 ed))) (0.0)))))
  (if (assoc 210 ed) (setq dxf (append dxf (list (assoc 210 ed)))))
  (foreach v vs
    (setq dxf (append dxf (list (cons 10 (list (car (car v)) (cadr (car v)))) (cons 42 (cdr v)))))
  )
  (entmakex dxf)
)

(defun PLO:outline (e h / closed a b va vb made)
  (setq closed (= 1 (logand 1 (cdr (assoc 70 (entget e))))))
  (setq a (PLO:offset e h) b (PLO:offset e (- h)))
  (if (and a b)
    (progn
      (setq va (PLO:verts (car a)) vb (PLO:verts (car b)))
      (foreach x (append a b) (entdel x))
      (if closed
        (setq made (list (PLO:make va T e) (PLO:make vb T e)))
        (progn
          ;; first side forward, end cap, second side reversed, end cap
          (setq va (append (reverse (cdr (reverse va))) (list (cons (car (last va)) 0.0))))
          (setq made (list (PLO:make (append va (PLO:reverse vb)) T e)))
        )
      )
      (if (member nil made) nil made)
    )
    (progn (foreach x (append a b) (if x (entdel x))) nil)
  )
)

(defun c:PLOUTLINE ( / *error* oldce ss i e w res ok bad doc undo-open)
  (vl-load-com)
  (setq oldce (getvar "CMDECHO") doc (vla-get-ActiveDocument (vlax-get-acad-object)) undo-open nil)
  (defun *error* (msg)
    (if oldce (setvar "CMDECHO" oldce))
    (if undo-open (progn (vla-EndUndoMark doc) (setq undo-open nil)))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*")))
      (princ (strcat "\nPLOUTLINE: " msg)))
    (princ)
  )
  (setvar "CMDECHO" 0)
  (if (not *PLO:erase*) (setq *PLO:erase* "Keep"))
  (if (not (setq ss (ssget "_I" '((0 . "LWPOLYLINE")))))
    (progn
      (princ (strcat "\nSelect wide polylines [originals: " *PLO:erase* ", PLOUTLINECFG to change]: "))
      (setq ss (ssget '((0 . "LWPOLYLINE"))))
    )
  )
  (if ss
    (progn
      (vla-StartUndoMark doc)
      (setq undo-open T i 0 ok 0 bad 0)
      (repeat (sslength ss)
        (setq e (ssname ss i) w (PLO:maxwidth e))
        (if (> w 0.0)
          (progn
            (setq res (vl-catch-all-apply 'PLO:outline (list e (/ w 2.0))))
            (if (or (vl-catch-all-error-p res) (null res))
              (setq bad (1+ bad))
              (progn (setq ok (1+ ok)) (if (= *PLO:erase* "Erase") (entdel e))))
          )
          (setq bad (1+ bad))
        )
        (setq i (1+ i))
      )
      (vla-EndUndoMark doc)
      (setq undo-open nil)
      (princ (strcat "\nPLOUTLINE: " (itoa ok) " outlined"
                     (if (> bad 0) (strcat ", " (itoa bad) " skipped (no width or offset failed)") "") "."))
    )
  )
  (setvar "CMDECHO" oldce)
  (princ)
)

(defun c:PLOUTLINECFG ( / kw)
  (if (not *PLO:erase*) (setq *PLO:erase* "Keep"))
  (initget "Keep Erase")
  (if (setq kw (getkword (strcat "\nAfter outlining, originals [Keep/Erase] <" *PLO:erase* ">: ")))
    (setq *PLO:erase* kw))
  (princ (strcat "\nPLOUTLINE originals: " *PLO:erase*))
  (princ)
)

(if (not *BLKMRG-MODE*) (setq *BLKMRG-MODE* "Copy"))

(defun BMG:point-list (value)
  (vlax-safearray->list (vlax-variant-value value))
)

(defun BMG:left-of-p (a b / fuzz)
  (setq fuzz 1e-9)
  (or (< (car a) (- (car b) fuzz))
      (and (equal (car a) (car b) fuzz)
           (< (cadr a) (cadr b))))
)

(defun BMG:object-array (items / array)
  (setq array (vlax-make-safearray vlax-vbObject (cons 0 (1- (length items)))))
  (vlax-safearray-fill array items)
  (vlax-make-variant array)
)

(defun BMG:xref-p (blocks object / record)
  (setq record (vl-catch-all-apply 'vla-Item (list blocks (vla-get-Name object))))
  (and (not (vl-catch-all-error-p record))
       (= :vlax-true (vla-get-IsXRef record)))
)

(defun BMG:attributed-p (object)
  (and (vlax-property-available-p object 'HasAttributes)
       (= :vlax-true (vla-get-HasAttributes object)))
)

(defun BMG:explode-copy (object / copy result)
  (setq copy (vla-Copy object)
        result (vl-catch-all-apply 'vlax-invoke (list copy 'Explode)))
  (if (not (vlax-erased-p copy)) (vla-Delete copy))
  result
)

(defun BMG:insert-readback-p (blocks insert name base layer expected-count / record point)
  (setq record (vla-Item blocks name)
        point (BMG:point-list (vla-get-InsertionPoint insert)))
  (and (not (vlax-erased-p insert))
       (= "AcDbBlockReference" (vla-get-ObjectName insert))
       (= (strcase name) (strcase (vla-get-Name insert)))
       (vlax-property-available-p insert 'EffectiveName)
       (= (strcase name) (strcase (vla-get-EffectiveName insert)))
       (equal base point 1e-8)
       (= (strcase layer) (strcase (vla-get-Layer insert)))
       (equal 1.0 (vla-get-XScaleFactor insert) 1e-8)
       (equal 1.0 (vla-get-YScaleFactor insert) 1e-8)
       (equal 1.0 (vla-get-ZScaleFactor insert) 1e-8)
       (equal 0.0 (vla-get-Rotation insert) 1e-8)
       (= (strcase name) (strcase (vla-get-Name record)))
       (= expected-count (vla-get-Count record)))
)

(defun c:BLKMRG ( / *error* old-error old-cmdecho doc blocks layers space
                    ss key objects object base point name reason
                    undo-open unlocked parts exploded part block copied insert
                    failed count target-layer expected-count verified rollback-result)
  (setq old-error *error*
        old-cmdecho (getvar "CMDECHO")
        doc (vla-get-ActiveDocument (vlax-get-acad-object))
        blocks (vla-get-Blocks doc)
        layers (vla-get-Layers doc)
        space (if (= 1 (getvar "CVPORT")) (vla-get-PaperSpace doc) (vla-get-ModelSpace doc))
        undo-open nil
        unlocked '())

  (defun BMG:rollback (/ ended undone)
    (if (not undo-open)
      T
      (progn
        (setq ended (vl-catch-all-apply 'command-s (list "_.UNDO" "_End")))
        (if (vl-catch-all-error-p ended)
          (strcat "could not close the undo group ("
                  (vl-catch-all-error-message ended) ")")
          (progn
            ;; The group is known closed. Do not report rollback until the
            ;; grouped edit itself has also been successfully undone.
            (setq undo-open nil
                  undone (vl-catch-all-apply 'command-s (list "_.UNDO" "1")))
            (if (vl-catch-all-error-p undone)
              (strcat "the undo group closed, but UNDO 1 failed ("
                      (vl-catch-all-error-message undone) ")")
              T)))))
  )

  (defun *error* (msg)
    (setq rollback-result (BMG:rollback))
    (setvar "CMDECHO" old-cmdecho)
    (setq *error* old-error)
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nBLKMRG: " msg)))
    (if (not (eq rollback-result T))
      (princ (strcat "\nBLKMRG: ROLLBACK NOT VERIFIED: " rollback-result
                     ". Stop and inspect the drawing before continuing.")))
    (princ)
  )

  (setq ss (ssget "_I" '((0 . "INSERT"))))
  (while (not ss)
    (initget "Copy Replace")
    (setq key (getkword
      (strcat "\nEnter to select block references, or [Copy/Replace] <select> (now "
              *BLKMRG-MODE* "): ")))
    (if key
      (setq *BLKMRG-MODE* key)
      (setq ss (ssget '((0 . "INSERT")))))
  )

  (cond
    ((< (sslength ss) 2)
     (princ "\nBLKMRG: select two or more block references."))
    (T
     (setq objects '() count 0)
     (repeat (sslength ss)
       (setq objects (cons (vlax-ename->vla-object (ssname ss count)) objects)
             count (1+ count)))

     ;; Fail before editing when the reference cannot be safely flattened.
     (foreach object objects
       (cond
         ((/= "AcDbBlockReference" (vla-get-ObjectName object))
          (setq reason "multiple-insert arrays are not supported; explode the array first."))
         ((BMG:xref-p blocks object)
          (setq reason "xref references are not supported; bind or copy the needed geometry first."))
         ((BMG:attributed-p object)
          (setq reason "attributed references are not flattened silently; use BURST first to preserve visible values."))))

     (if reason
       (princ (strcat "\nBLKMRG: " reason))
       (progn
         (setq base (BMG:point-list (vla-get-InsertionPoint (car objects))))
         (foreach object (cdr objects)
           (setq point (BMG:point-list (vla-get-InsertionPoint object)))
           (if (BMG:left-of-p point base) (setq base point)))

         ;; A useful grip matters after the references become one block. GETPOINT
         ;; reports the current UCS, while the ActiveX geometry below uses WCS.
         ;; Enter preserves the deterministic leftmost-reference default.
         (setq point (getpoint
           "\nPick the merged block base point <leftmost reference>: "))
         (if point (setq base (trans point 1 0)))

         (setq name (getstring T "\nName for the merged block: "))
         (while (and (/= name "") (tblsearch "BLOCK" name))
           (princ (strcat "\n  " name " already exists."))
           (setq name (getstring T "\nName for the merged block: ")))

         (if (= name "")
           (princ "\nBLKMRG: cancelled; no block name was entered.")
           (progn
             (setvar "CMDECHO" 0)
             (command-s "_.UNDO" "_Begin")
             (setq undo-open t parts '() failed nil)

             ;; Unlock only layers touched by the temporary merge, recording each
             ;; one so its original locked state is restored before the undo mark closes.
             (foreach object objects
               (setq key (vla-get-Layer object))
               (if (= :vlax-true (vla-get-Lock (vla-Item layers key)))
                 (progn
                   (vla-put-Lock (vla-Item layers key) :vlax-false)
                   (if (not (member key unlocked)) (setq unlocked (cons key unlocked))))))

             (foreach object objects
               (if (not failed)
                 (progn
                   (setq exploded (BMG:explode-copy object))
                   (if (or (vl-catch-all-error-p exploded) (not exploded))
                     (setq failed "one selected reference could not be exploded.")
                     (foreach part exploded
                       (setq key (vla-get-Layer part))
                       (if (= :vlax-true (vla-get-Lock (vla-Item layers key)))
                         (progn
                           (vla-put-Lock (vla-Item layers key) :vlax-false)
                           (if (not (member key unlocked)) (setq unlocked (cons key unlocked)))))
                       (vla-Move part (vlax-3d-point base) (vlax-3d-point '(0.0 0.0 0.0)))
                       (setq parts (cons part parts)))))))

             (if (not failed)
               (progn
                 (setq block (vla-Add blocks (vlax-3d-point '(0.0 0.0 0.0)) name)
                       copied (vl-catch-all-apply 'vla-CopyObjects
                                (list doc (BMG:object-array parts) block)))
                 (if (vl-catch-all-error-p copied)
                   (setq failed "the flattened geometry could not be copied into a new definition."))))

             (if (not failed)
               (progn
                 (setq target-layer (getvar "CLAYER")
                       expected-count (length parts))
                 (setq insert (vl-catch-all-apply 'vla-InsertBlock
                                (list space (vlax-3d-point base) name 1.0 1.0 1.0 0.0)))
                 (if (vl-catch-all-error-p insert)
                   (setq failed "the new block could not be inserted.")
                   (progn
                     (setq verified (vl-catch-all-apply 'vla-put-Layer
                                      (list insert target-layer)))
                     (if (vl-catch-all-error-p verified)
                       (setq failed "the new block layer could not be set and verified.")
                       (progn
                         (setq verified (vl-catch-all-apply 'BMG:insert-readback-p
                                          (list blocks insert name base target-layer expected-count)))
                         (if (or (vl-catch-all-error-p verified) (not verified))
                           (setq failed "the inserted reference or target definition failed read-back verification."))))))))

             (if (not failed)
               (progn
                 (foreach part parts (if (not (vlax-erased-p part)) (vla-Delete part)))
                 (if (= *BLKMRG-MODE* "Replace")
                   (foreach object objects (vla-Delete object)))
                 (foreach key unlocked (vla-put-Lock (vla-Item layers key) :vlax-true))
                 (command-s "_.UNDO" "_End")
                 (setq undo-open nil)
                 (princ
                   (strcat "\nBLKMRG: block " name " made from " (itoa (length objects))
                           " references and inserted in place"
                           (if (= *BLKMRG-MODE* "Copy")
                             ". The originals are kept."
                             ". The originals were replaced."))))
               (progn
                 (setq rollback-result (BMG:rollback))
                 (if (eq rollback-result T)
                   (princ (strcat "\nBLKMRG: " failed " The entire merge was rolled back."))
                   (princ (strcat "\nBLKMRG: " failed
                                  " ROLLBACK NOT VERIFIED: " rollback-result
                                  ". Stop and inspect the drawing before continuing.")))))))))))

  (setvar "CMDECHO" old-cmdecho)
  (setq *error* old-error)
  (princ)
)

(defun c:BLOCKCAPS ( / blocks n up done skip)
  (vl-load-com)
  (setq blocks (vla-get-Blocks (vla-get-ActiveDocument (vlax-get-acad-object))) done 0 skip 0)
  (vlax-for b blocks
    (setq n (vla-get-Name b) up (strcase n))
    (if (and (/= (substr n 1 1) "*")
             (= :vlax-false (vla-get-IsXRef b))
             (= :vlax-false (vla-get-IsLayout b))
             (/= n up))
      (if (vl-catch-all-error-p (vl-catch-all-apply 'vla-put-Name (list b up)))
        (progn (setq skip (1+ skip)) (princ (strcat "\n  Skipped " n " (a block named " up " already exists).")))
        (setq done (1+ done)))))
  (princ (strcat "\nBLOCKCAPS: " (itoa done) " block name(s) changed to capitals"
                 (if (> skip 0) (strcat ", " (itoa skip) " skipped.") ".")))
  (princ)
)

(defun EE:guard (fn / *error* saved)
  (setq saved (mapcar (function (lambda (v) (cons v (getvar v)))) '("CMDECHO" "EXPERT" "OSMODE")))
  (defun *error* (msg)
    (foreach p saved (setvar (car p) (cdr p)))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )
  (apply fn nil)
  (foreach p saved (setvar (car p) (cdr p)))
  (princ)
)

(defun c:BRKA () (c:BRKALL))
(defun c:BREAKALL () (c:BRKALL))
(defun c:BRKSPN () (c:BRKSPINE))
(defun c:BRKANG () (c:BRKATANGLES))
(defun c:BREAKATANGLES () (c:BRKATANGLES))
(defun c:CRVBRK () (c:CURVEBREAK))
(defun c:SUPBRK () (c:SUPERBREAK))
(defun c:JRA () (c:JOINRIGHTANGLES))
(defun c:SHCRN () (c:SHARPCORNERS))
(defun c:CR2S () (c:CURVETOSTRAIGHT))
(defun c:PDIV () (c:PLDIVIDE))
(defun c:MDPC () (c:MIDPOINTCONNECT))
(defun c:CAP () (c:RNDCAP))
(defun c:TWOFF () (c:TWINOFFSET))
(defun c:CIP () (c:COPYINPLACE))
(defun c:PLO () (c:PLOUTLINE))
(defun c:B0 () (c:BLKZERO))
(defun c:EZBZ () (c:EZBLKZERO))
(defun c:DRB () (c:DYNROTBLOCK))
(defun c:BBB () (c:COLBBB))
(defun c:BMRG () (c:BLKMRG))
(defun c:BCAPS () (c:BLOCKCAPS))

(defun c:EASYEDIT ( / cmds aliases kw n hit)
  (setq cmds '("BRKALL" "BRKSPINE" "BAC" "BRKATANGLES" "CURVEBREAK" "SUPERBREAK" "PLSPLIT" "PLNSPLIT" "MPJ" "MPJC" "JOINRIGHTANGLES" "MPM" "SHARPCORNERS" "CURVETOSTRAIGHT" "NEWLENGTH" "PLDIVIDE" "CHORD" "MIDPOINTCONNECT" "RNDCAP" "TWINOFFSET" "BOXBOUND" "BOXBOUNDCFG" "VP2PL" "COPYINPLACE" "PLOUTLINE" "PLOUTLINECFG" "BLKZERO" "EZBLKZERO" "BN0" "DYNROTBLOCK" "COLBBB" "CB" "RB" "BLKXP" "BLKMRG" "BLOCKCAPS"))
  (setq aliases '(("BRKA" . "BRKALL") ("BREAKALL" . "BRKALL") ("BRKSPN" . "BRKSPINE") ("BRKANG" . "BRKATANGLES") ("BREAKATANGLES" . "BRKATANGLES") ("CRVBRK" . "CURVEBREAK") ("SUPBRK" . "SUPERBREAK") ("JRA" . "JOINRIGHTANGLES") ("SHCRN" . "SHARPCORNERS") ("CR2S" . "CURVETOSTRAIGHT") ("PDIV" . "PLDIVIDE") ("MDPC" . "MIDPOINTCONNECT") ("CAP" . "RNDCAP") ("TWOFF" . "TWINOFFSET") ("CIP" . "COPYINPLACE") ("PLO" . "PLOUTLINE") ("B0" . "BLKZERO") ("EZBZ" . "EZBLKZERO") ("DRB" . "DYNROTBLOCK") ("BBB" . "COLBBB") ("BMRG" . "BLKMRG") ("BCAPS" . "BLOCKCAPS")))
  (princ "\n==================================================================")
  (princ "\n EASYEDIT  |  GEOMETRY EDITING")
  (princ "\n==================================================================")
  (princ "\n BREAK")
  (princ "\n    1  BRKALL ........... Break at intersections")
  (princ "\n    2  BRKSPINE ......... Break at intersections, keep longest")
  (princ "\n    3  BAC .............. Break polylines at tight corners")
  (princ "\n    4  BRKATANGLES ...... Break at corners, set angle")
  (princ "\n    5  CURVEBREAK ....... Break at straight-curve changes")
  (princ "\n    6  SUPERBREAK ....... Corner break, then intersection break")
  (princ "\n    7  PLSPLIT .......... Split polyline at every vertex")
  (princ "\n    8  PLNSPLIT ......... Split at isolated vertices")
  (princ "\n JOIN AND RESHAPE")
  (princ "\n    9  MPJ .............. Join by touching endpoints")
  (princ "\n   10  MPJC ............. Join, keep sharp corners")
  (princ "\n   11  JOINRIGHTANGLES .. Join at right-angle corners")
  (princ "\n   12  MPM .............. Lines and arcs to polylines")
  (princ "\n   13  SHARPCORNERS ..... Remove small fillets")
  (princ "\n   14  CURVETOSTRAIGHT .. Straighten one curved segment")
  (princ "\n   15  NEWLENGTH ........ Resize straight polylines")
  (princ "\n   16  PLDIVIDE ......... Divide a polyline into equal parts")
  (princ "\n   17  CHORD ............ Replace polylines with chords")
  (princ "\n   18  MIDPOINTCONNECT .. Polyline through midpoints")
  (princ "\n   19  RNDCAP ........... Round cap between two ends")
  (princ "\n OFFSET AND OUTLINE")
  (princ "\n   20  TWINOFFSET ....... Parallel lines along a baseline")
  (princ "\n   21  BOXBOUND ......... Offset box around a selection")
  (princ "\n   22  BOXBOUNDCFG ...... BOXBOUND settings")
  (princ "\n   23  VP2PL ............ Viewport boundary to polyline")
  (princ "\n   24  COPYINPLACE ...... Copy in place to current layer")
  (princ "\n   25  PLOUTLINE ........ Outline wide polylines")
  (princ "\n   26  PLOUTLINECFG ..... PLOUTLINE settings")
  (princ "\n BLOCKS")
  (princ "\n   27  BLKZERO .......... Block on layer 0, ByBlock color")
  (princ "\n   28  EZBLKZERO ........ BLKZERO with an automatic base point")
  (princ "\n   29  BN0 .............. Block on layer 0, keep colors")
  (princ "\n   30  DYNROTBLOCK ...... Block with a rotation grip")
  (princ "\n   31  COLBBB ........... Block contents to ByBlock color")
  (princ "\n   32  CB ............... Copy a block as a new definition")
  (princ "\n   33  RB ............... Rename one block reference")
  (princ "\n   34  BLKXP ............ Explode blocks to fills and lines")
  (princ "\n   35  BLKMRG ........... Merge block references into one block")
  (princ "\n   36  BLOCKCAPS ........ Block names in capitals")
  (princ "\n------------------------------------------------------------------")
  (setq kw (strcase (vl-string-trim " " (getstring "\nNumber or command name <exit>: "))))
  (cond
    ((= kw "") (setq hit nil))
    ((and (= kw (itoa (setq n (atoi kw)))) (> n 0) (<= n (length cmds)))
     (setq hit (nth (1- n) cmds)))
    ((member kw cmds) (setq hit kw))
    ((assoc kw aliases) (setq hit (cdr (assoc kw aliases))))
    (T (princ (strcat "\n" kw " is not on the EASYEDIT menu.")))
  )
  (if hit
    (progn
      (princ (strcat "\n" hit))
      (eval (list (read (strcat "C:" hit))))
    )
  )
  (princ)
)

(defun c:EASYED () (c:EASYEDIT))

(princ "\nEASYEDIT loaded. Type EASYEDIT for the menu.")
(princ)
