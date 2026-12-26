;;; ============================================================
;;; XTRIM.lsp  -  trim everything on one side of a boundary
;;; Command:  EXTRIM2   (also EXTRIM, if this PC has no Express Tools)
;;;
;;; Boundary: LINE, ARC, CIRCLE, ELLIPSE, SPLINE, LWPOLYLINE, POLYLINE
;;; Trimmed : the same types plus XLINE and RAY
;;; Skipped : locked / off / frozen layers, blocks, text, hatches, dims
;;;
;;; Independent implementation, no Express Tools files needed.
;;; File is pure ASCII (\U+xxxx = Chinese text) so it loads correctly
;;; in any language version of AutoCAD.
;;; ============================================================

(vl-load-com)

;; ---- 2D helpers ----
(defun xt:2d (p) (list (car p) (cadr p)))

(defun xt:unit (v / l)
  (if v
    (progn
      (setq l (distance '(0.0 0.0) (xt:2d v)))
      (if (> l 1e-12) (list (/ (car v) l) (/ (cadr v) l)))
    )
  )
)

;; ---- boundary: unit tangent near parameter par, dir = -1 before / +1 after ----
;; Steps past zero-length polyline segments (duplicate vertices).
(defun xt:tan (par dir / k u pr)
  (setq k 0)
  (while (and (not u) (< k 4))
    (setq pr (+ par (* dir (+ k xt:eps))))
    (if xt:closed
      (cond
        ((< pr xt:p0) (setq pr (+ pr (- xt:p1 xt:p0))))
        ((> pr xt:p1) (setq pr (- pr (- xt:p1 xt:p0))))
      )
      (setq pr (max xt:p0 (min xt:p1 pr)))
    )
    (setq u (vl-catch-all-apply 'vlax-curve-getFirstDeriv (list xt:bnd pr)))
    (setq u (if (vl-catch-all-error-p u) nil (xt:unit u))
          k (1+ k)
    )
  )
  u
)

;; ---- signed position of a point against the boundary ----
;; returns (distance side)   side: 1 = left, -1 = right, 0 = on it
(defun xt:side (p / q par a b c d)
  (setq p   (list (car p) (cadr p) xt:z)
        q   (vlax-curve-getClosestPointTo xt:bnd p)
        d   (distance (xt:2d p) (xt:2d q))
        par (vlax-curve-getParamAtPoint xt:bnd q)
  )
  (if (or (not par) (< d xt:zero))
    (list d 0)
    (progn
      (setq a (xt:tan par -1)
            b (xt:tan par 1)
            a (cond (a) (b) ('(0.0 0.0)))
            b (cond (b) (a))
            c (- (* (+ (car a) (car b)) (- (cadr p) (cadr q)))
                 (* (+ (cadr a) (cadr b)) (- (car p) (car q)))
              )
      )
      (list d (cond ((> c 0.0) 1) ((< c 0.0) -1) (0)))
    )
  )
)

;; ---- object being trimmed: point at distance s along it ----
(defun xt:at (s)
  (cond
    (xt:ray (mapcar '(lambda (b d) (+ b (* s d))) (car xt:ray) (cadr xt:ray)))
    (T
     (if xt:oclosed
       (cond ((< s xt:lo) (setq s (+ s xt:hi)))
             ((> s xt:hi) (setq s (- s xt:hi)))
       )
     )
     (cond
       ((<= s xt:lo) (vlax-curve-getStartPoint xt:obj))
       ((>= s xt:hi) (vlax-curve-getEndPoint xt:obj))
       ((vlax-curve-getPointAtDist xt:obj s))
       ((vlax-curve-getEndPoint xt:obj))
     )
    )
  )
)

(defun xt:f (s) (xt:side (xt:at s)))

;; ---- refine a side change to an exact crossing, then verify it ----
(defun xt:root (a fa b / m fm n sb sa)
  (setq n 0)
  (while (< n 30)
    (setq m  (* 0.5 (+ a b))
          fm (xt:f m)
          n  (1+ n)
    )
    (cond
      ((= 0 (cadr fm)) (setq a m b m n 30))
      ((= (cadr fm) (cadr fa)) (setq a m))
      (T (setq b m))
    )
  )
  (setq m (* 0.5 (+ a b)))
  (if (<= (car (xt:f m)) (* 0.1 xt:min))
    (progn
      ;; at the very end of an open object there is nothing to trim
      (if (or xt:oclosed
              (and (> (- m xt:min) xt:lo) (< (+ m xt:min) xt:hi))
          )
        (progn
          (setq sb (cadr (xt:f (- m xt:min)))
                sa (cadr (xt:f (+ m xt:min)))
          )
          (if (= -1 (* sb sa)) (xt:add m sb sa))
        )
      )
    )
  )
)

(defun xt:add (s sb sa)
  (if (and xt:oclosed (>= s (- xt:hi (* 0.5 xt:min)))) (setq s (- s xt:hi)))
  (if (not (vl-some '(lambda (c) (< (abs (- (car c) s)) xt:min)) xt:hits))
    (setq xt:hits (cons (list s sb sa) xt:hits))
  )
)

;; ---- find every crossing between a and b ----
;; Distance to the boundary cannot change faster than we move along the
;; object, so if da + db > length there is no crossing and we can stop.
(defun xt:scan (a fa b fb / l m fm)
  (setq l (- b a))
  (cond
    ((> (+ (car fa) (car fb)) (+ l xt:zero)))
    ((<= l xt:min)
     (if (/= (cadr fa) (cadr fb))
       (if (= 0 (cadr fa))
         (xt:root b fb a)
         (xt:root a fa b)
       )
     )
    )
    (T
     (setq m  (* 0.5 (+ a b))
           fm (xt:f m)
     )
     ;; lying on top of the boundary: nothing to trim there
     (if (not (and (= 0 (cadr fa)) (= 0 (cadr fm)) (= 0 (cadr fb))))
       (progn (xt:scan a fa m fm) (xt:scan m fm b fb))
     )
    )
  )
)

;; ---- a pick point on a piece that must go, or nil ----
(defun xt:pick (e side / ed typ len c r xt:obj xt:ray xt:lo xt:hi xt:min
                         xt:oclosed xt:hits h prev s)
  (setq xt:obj e
        ed     (entget e)
        typ    (cdr (assoc 0 ed))
  )
  (if (member typ '("XLINE" "RAY"))
    (setq xt:ray (list (cdr (assoc 10 ed)) (cdr (assoc 11 ed)))
          c      (apply '+ (mapcar '(lambda (p b d) (* (- p b) d))
                                   xt:start (car xt:ray) (cadr xt:ray)))
          r      (distance '(0.0 0.0) (xt:2d (cadr xt:ray)))
          r      (* 1.1 (/ xt:blen (max r 0.01)))
          xt:lo  (if (= typ "RAY") (max 0.0 (- c r)) (- c r))
          xt:hi  (+ c r)
    )
    (setq len        (vl-catch-all-apply
                       '(lambda () (vlax-curve-getDistAtParam e (vlax-curve-getEndParam e))))
          xt:lo      0.0
          xt:hi      (if (numberp len) len 0.0)
          xt:oclosed (or (vlax-curve-isClosed e)
                         (equal (vlax-curve-getStartPoint e)
                                (vlax-curve-getEndPoint e) 1e-9))
    )
  )
  (if (> (- xt:hi xt:lo) xt:zero)
    (progn
      (setq xt:min (max (* 1e-5 (min xt:blen (- xt:hi xt:lo))) (* 20.0 xt:zero)))
      (xt:scan xt:lo (xt:f xt:lo) xt:hi (xt:f xt:hi))
      (setq h (vl-sort xt:hits '(lambda (a b) (< (car a) (car b)))))
      (cond
        ((null h) nil)
        (xt:oclosed
         (if (cdr h)
           (progn
             ;; the piece running through the start point comes first
             (setq prev (last h)
                   prev (list (- (car prev) xt:hi) (cadr prev) (caddr prev))
             )
             (foreach x h
               (if (and (not s) (or (= side (caddr prev)) (= side (cadr x))))
                 (setq s (* 0.5 (+ (car prev) (car x))))
               )
               (setq prev x)
             )
           )
         )
        )
        (T
         (setq prev (list xt:lo nil nil))
         (foreach x (append h (list (list xt:hi nil nil)))
           (if (and (not s) (or (= side (caddr prev)) (= side (cadr x))))
             (setq s (* 0.5 (+ (car prev) (car x))))
           )
           (setq prev x)
         )
        )
      )
    )
  )
  (if s (xt:at s))
)

;; ---- may this object be edited? ----
(defun xt:layer-ok (name / a r)
  (if (setq a (assoc name xt:layers))
    (cdr a)
    (progn
      (setq a (tblsearch "LAYER" name)
            r (and a
                   (= 0 (logand 5 (cdr (assoc 70 a))))
                   (>= (cdr (assoc 62 a)) 0)
              )
            xt:layers (cons (cons name r) xt:layers)
      )
      r
    )
  )
)

;; ---- main routine: returns (pieces-removed failures) ----
(defun xt:run (xt:bnd pt / xt:p0 xt:p1 xt:eps xt:closed xt:z xt:blen xt:start
                           xt:zero xt:layers side types ss i e q p mark new old
                           done fail)
  (setq types '("LINE" "ARC" "CIRCLE" "ELLIPSE" "SPLINE" "LWPOLYLINE"
                "POLYLINE" "XLINE" "RAY")
        xt:p0     (vlax-curve-getStartParam xt:bnd)
        xt:p1     (vlax-curve-getEndParam xt:bnd)
        xt:eps    (* 1e-6 (- xt:p1 xt:p0))
        xt:start  (vlax-curve-getStartPoint xt:bnd)
        xt:closed (or (vlax-curve-isClosed xt:bnd)
                      (equal xt:start (vlax-curve-getEndPoint xt:bnd) 1e-9))
        xt:z      (caddr xt:start)
        xt:blen   (vlax-curve-getDistAtParam xt:bnd xt:p1)
        ;; "zero" grows with coordinate size (survey coordinates)
        xt:zero   (max (* 1e-9 xt:blen)
                       (* 1e-14 (+ (abs (car xt:start)) (abs (cadr xt:start))))
                  )
        side      (cadr (xt:side pt))
        done 0
        fail 0
  )
  (if (and (/= side 0)
           (setq ss (ssget "_X"
                      (list
                        '(0 . "LINE,ARC,CIRCLE,ELLIPSE,SPLINE,LWPOLYLINE,POLYLINE,XLINE,RAY")
                        (cons 410 (if (= 1 (getvar "CVPORT")) (getvar "CTAB") "Model"))
                      )))
      )
    (progn
      (setq i (sslength ss))
      (while (>= (setq i (1- i)) 0)
        (setq e (ssname ss i)
              q (entget e)
        )
        (if (or (eq e xt:bnd)
                (= 1 (cdr (assoc 60 q)))
                (not (xt:layer-ok (cdr (assoc 8 q))))
                ;; polygon meshes are POLYLINE too, but not curves
                (and (= "POLYLINE" (cdr (assoc 0 q)))
                     (/= 0 (logand 80 (cdr (assoc 70 q)))))
            )
          (setq q nil)
          (setq q (list e))
        )
        (while q
          (setq e (car q)
                q (cdr q)
          )
          (if (setq p (xt:pick e side))
            (progn
              (setq mark (entlast)
                    old  (entget e)
                    new  nil
              )
              (command "_.TRIM" xt:bnd "" (list e (trans p 0 1)) "")
              (while (setq mark (entnext mark))
                (if (member (cdr (assoc 0 (entget mark))) types)
                  (setq new (cons mark new))
                )
              )
              (if (or new (not (equal old (entget e))))
                (setq done (1+ done)
                      q    (append (if (entget e) (list e)) new q)
                )
                (setq fail (1+ fail))
              )
            )
          )
        )
      )
    )
  )
  (list done fail (/= side 0))
)

;; ---- is the boundary flat and parallel to the WCS XY plane? ----
(defun xt:flat (e / a b n z ok)
  (setq a (vlax-curve-getStartParam e)
        b (vlax-curve-getEndParam e)
        z (caddr (vlax-curve-getStartPoint e))
        n 0
        ok T
  )
  (while (and ok (<= n 32))
    (setq ok (equal z (caddr (vlax-curve-getPointAtParam e (+ a (* (/ n 32.0) (- b a))))) 1e-6)
          n  (1+ n)
    )
  )
  ok
)

;; ---- settings used while running ----
(defun xt:setvars ()
  (mapcar
    '(lambda (x / v)
       (if (setq v (getvar (car x)))
         (progn (setvar (car x) (cdr x)) (cons (car x) v))
       )
     )
    ;; TRIMEXTENDMODE (2021+) 0 = classic prompts
    '(("OSMODE" . 0) ("EDGEMODE" . 0) ("PROJMODE" . 1)
      ("TRIMEXTENDMODE" . 0))
  )
)

(defun c:EXTRIM2 (/ *error* vars sel bnd pt r undo ucs echo)

  (defun *error* (msg)
    (if bnd (redraw bnd 4))
    ;; cancel a half-finished command; bounded, and bit 1 only, because
    ;; CMDACTIVE also stays non-zero while a script is running
    (repeat 3
      (if (= 1 (logand 1 (getvar "CMDACTIVE")))
        (if command-s (command-s) (command))
      )
    )
    (if ucs (if command-s (command-s "_.UCS" "_P") (command "_.UCS" "_P")))
    (foreach x vars (if x (setvar (car x) (cdr x))))
    (if undo (if command-s (command-s "_.UNDO" "_E") (command "_.UNDO" "_E")))
    (if echo (setvar "CMDECHO" echo))
    (if (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*"))
      (princ (strcat "\n" msg))
    )
    (princ)
  )

  (setvar "ERRNO" 0)
  (while (and (not bnd) (/= 52 (getvar "ERRNO")))
    (setvar "ERRNO" 0)
    (setq sel (entsel "\n\\U+9078\\U+53D6\\U+908A\\U+754C (\\U+7DDA/\\U+5F27/\\U+5713/\\U+6A62\\U+5713/\\U+96F2\\U+5F62\\U+7DDA/\\U+805A\\U+5408\\U+7DDA): "))
    (cond
      ((null sel)
       (if (= 7 (getvar "ERRNO")) (princ "\n\\U+6C92\\U+6709\\U+9078\\U+5230\\U+7269\\U+4EF6\\U+FF0C\\U+8ACB\\U+518D\\U+9078\\U+4E00\\U+6B21\\U+3002"))
      )
      ((not (wcmatch (cdr (assoc 0 (entget (car sel))))
                     "LINE,ARC,CIRCLE,ELLIPSE,SPLINE,LWPOLYLINE,POLYLINE"))
       (princ "\n\\U+9019\\U+7A2E\\U+7269\\U+4EF6\\U+4E0D\\U+80FD\\U+7576\\U+908A\\U+754C\\U+FF0C\\U+8ACB\\U+518D\\U+9078\\U+4E00\\U+6B21\\U+3002")
      )
      ((not (xt:flat (car sel)))
       (princ "\n\\U+908A\\U+754C\\U+5FC5\\U+9808\\U+662F\\U+5E73\\U+9762\\U+7684 (Z \\U+503C\\U+4E00\\U+81F4)\\U+FF0C\\U+8ACB\\U+518D\\U+9078\\U+4E00\\U+6B21\\U+3002")
      )
      (T (setq bnd (car sel)))
    )
  )
  (if bnd
    (progn
      (redraw bnd 3)
      (setq pt (getpoint "\n\\U+9EDE\\U+9078\\U+8981\\U+526A\\U+6389\\U+7684\\U+90A3\\U+4E00\\U+5074: "))
      (redraw bnd 4)
      (if pt
        (progn
          (setq pt   (trans pt 1 0)
                echo (getvar "CMDECHO")
          )
          (setvar "CMDECHO" 0)
          (command "_.UNDO" "_BE")
          (setq undo T)
          ;; Change AND restore settings inside the undo group. Otherwise a
          ;; later U would bring back the temporary values.
          (setq vars (xt:setvars))
          (if (= 0 (getvar "WORLDUCS"))
            (progn (command "_.UCS" "_W") (setq ucs T))
          )
          (setq r (xt:run bnd pt))
          (if ucs (progn (command "_.UCS" "_P") (setq ucs nil)))
          (foreach x vars (if x (setvar (car x) (cdr x))))
          (setq vars nil)
          (command "_.UNDO" "_E")
          (setq undo nil)
          (setvar "CMDECHO" echo)
          (cond
            ((not (caddr r)) (princ "\n\\U+9EDE\\U+7684\\U+4F4D\\U+7F6E\\U+525B\\U+597D\\U+5728\\U+908A\\U+754C\\U+4E0A\\U+FF0C\\U+8ACB\\U+91CD\\U+65B0\\U+57F7\\U+884C\\U+3002"))
            (T
             (princ (strcat "\n\\U+5B8C\\U+6210\\U+FF0C\\U+526A\\U+6389 " (itoa (car r)) " \\U+6BB5\\U+3002"))
             (if (> (cadr r) 0)
               (princ (strcat " \\U+6709 " (itoa (cadr r)) " \\U+500B\\U+7269\\U+4EF6\\U+7121\\U+6CD5\\U+4FEE\\U+526A\\U+3002"))
             )
            )
          )
        )
      )
    )
  )
  (princ)
)

;; Give the original name too, but never replace the Express Tools version.
(if (not c:EXTRIM) (defun c:EXTRIM () (c:EXTRIM2)))

(princ "\nXTRIM \\U+5DF2\\U+8F09\\U+5165\\U+3002\\U+8F38\\U+5165 EXTRIM2 \\U+57F7\\U+884C\\U+3002")
(princ)
