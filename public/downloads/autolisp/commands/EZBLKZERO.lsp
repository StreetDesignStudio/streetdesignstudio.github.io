;;; EZBLKZERO.lsp
;;;
;;; Same as BLKZERO with the base point chosen for you: a dominant
;;; circle center, an outer corner, or the center snapped to the
;;; geometry.
;;;
;;; Use it: Create many symbol blocks quickly when an automatic base
;;; point is good enough.
;;;
;;; Command: EZBLKZERO   Aliases: EZBZ
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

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

(defun bb-fold (pt minpt maxpt)
  (list
    (list (min (car minpt) (car pt)) (min (cadr minpt) (cadr pt)))
    (list (max (car maxpt) (car pt)) (max (cadr maxpt) (cadr pt)))
  )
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

(defun c:EZBZ () (c:EZBLKZERO))

(princ "\nEZBLKZERO loaded. Type EZBLKZERO to run it.")
(princ)
