;;; SDSPC_PT.lsp — Label PC, PT, and horizontal curve data (R, Delta, L, T) along centerline
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:pcpt-pad2 (n)
  (if (< n 10)
    (strcat "0" (itoa n))
    (itoa n)
  )
)

(defun sds:pcpt-fmt2 (val / neg aval whole cents)
  (setq neg   (< val 0.0)
        aval  (abs val)
        whole (fix aval)
        cents (fix (+ (* (- aval whole) 100.0) 0.5))
  )
  (if (>= cents 100)
    (setq whole (1+ whole)
          cents (- cents 100)
    )
  )
  (strcat (if neg "-" "") (itoa whole) "." (sds:pcpt-pad2 cents))
)

(defun sds:pcpt-fmt-sta (val / neg aval hund remv cents whole frac)
  (setq neg   (< val 0.0)
        aval  (abs val)
        hund  (fix (/ aval 100.0))
        remv  (- aval (* 100.0 hund))
        cents (fix (+ (* remv 100.0) 0.5))
  )
  (if (>= cents 10000)
    (setq hund  (1+ hund)
          cents (- cents 10000)
    )
  )
  (setq whole (/ cents 100)
        frac  (rem cents 100)
  )
  (strcat (if neg "-" "")
          (itoa hund) "+"
          (sds:pcpt-pad2 whole) "."
          (sds:pcpt-pad2 frac))
)

(defun sds:pcpt-readable-ang (ang / two-pi half-pi)
  (setq two-pi  (* 2.0 pi)
        half-pi (* 0.5 pi)
  )
  (while (< ang 0.0) (setq ang (+ ang two-pi)))
  (while (>= ang two-pi) (setq ang (- ang two-pi)))
  (if (and (> ang (+ half-pi 1e-6)) (<= ang (+ (* 1.5 pi) 1e-6)))
    (setq ang (- ang pi))
  )
  (if (< ang 0.0) (setq ang (+ ang two-pi)))
  ang
)

(defun sds:pcpt-extract-segs (ent ed / elev closed verts cur-p cur-b pair
                                      segs n i v1 v2)
  (setq elev   (if (cdr (assoc 38 ed)) (cdr (assoc 38 ed)) 0.0)
        closed (= 1 (logand 1 (if (cdr (assoc 70 ed)) (cdr (assoc 70 ed)) 0)))
        verts  '()
        cur-p  nil
        cur-b  0.0
  )
  (foreach pair ed
    (cond
      ((= (car pair) 10)
       (if cur-p (setq verts (cons (list cur-p cur-b) verts)))
       (setq cur-p (trans (list (cadr pair) (caddr pair) elev) ent 0)
             cur-b 0.0
       )
      )
      ((and cur-p (= (car pair) 42))
       (setq cur-b (cdr pair))
      )
    )
  )
  (if cur-p (setq verts (cons (list cur-p cur-b) verts)))
  (setq verts (reverse verts)
        n     (length verts)
        segs  '()
        i     0
  )
  (while (< i (1- n))
    (setq v1   (nth i verts)
          v2   (nth (1+ i) verts)
          segs (cons (list (car v1) (car v2) (cadr v1)) segs)
          i    (1+ i)
    )
  )
  (if (and closed (>= n 2))
    (setq v1   (nth (1- n) verts)
          v2   (car verts)
          segs (cons (list (car v1) (car v2) (cadr v1)) segs)
    )
  )
  (reverse segs)
)

(defun sds:pcpt-draw-line (p1 p2)
  (entmakex
    (list
      '(0 . "LINE")
      '(100 . "AcDbEntity")
      '(100 . "AcDbLine")
      (cons 10 p1)
      (cons 11 p2)
    )
  )
)

(defun sds:pcpt-draw-text (pt h rot label)
  (entmakex
    (list
      '(0 . "TEXT")
      '(100 . "AcDbEntity")
      '(100 . "AcDbText")
      (cons 10 pt)
      (cons 40 h)
      (cons 1 label)
      (cons 50 rot)
      '(72 . 1)
      (cons 11 pt)
      '(100 . "AcDbText")
      '(73 . 2)
    )
  )
)

(defun sds:pcpt-place-tick (pt tang-ang txt-h label / n-ang half-t p1 p2
                                                      t-pt rot)
  (setq n-ang  (+ tang-ang (* 0.5 pi))
        half-t (* 1.0 txt-h)
        p1     (list (- (car pt) (* half-t (cos n-ang)))
                     (- (cadr pt) (* half-t (sin n-ang)))
                     (caddr pt))
        p2     (list (+ (car pt) (* half-t (cos n-ang)))
                     (+ (cadr pt) (* half-t (sin n-ang)))
                     (caddr pt))
        t-pt   (list (+ (car pt) (* 1.8 txt-h (cos n-ang)))
                     (+ (cadr pt) (* 1.8 txt-h (sin n-ang)))
                     (caddr pt))
        rot    (sds:pcpt-readable-ang n-ang)
  )
  (sds:pcpt-draw-line p1 p2)
  (sds:pcpt-draw-text t-pt txt-h rot label)
)

(defun sds:pcpt-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun C:SDSPC_PT (/ *error* old-echo undo-open sel cl-ent ed start-sta def-h txt-h
                     segs total-len has-arc cur-dist cur-sta seg p1 p2 b chord
                     delta half-d rad arc-len tang-val tang-str deg-val
                     ca tang-pc tang-pt mid-d mid-pt mid-n-ang data-pt
                     data-str curves sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq old-echo  (getvar "CMDECHO")
        undo-open nil
  )

  (defun *error* (msg)
    (if old-echo (setvar "CMDECHO" old-echo))
    (if undo-open
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-open nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSPC_PT error: " msg))
    )
    (princ)
  )

  (setq sel (entsel "\nSelect centerline LWPOLYLINE: "))
  (cond
    ((null sel)
     (princ "\nNo polyline selected.")
    )
    ((/= "LWPOLYLINE" (cdr (assoc 0 (setq ed (entget (setq cl-ent (car sel)))))))
     (princ "\nSelected object must be an LWPOLYLINE.")
    )
    (t
     (setq start-sta (getreal "\nStarting station <0.0>: "))
     (if (null start-sta) (setq start-sta 0.0))
     (setq def-h (sds:pcpt-textsize))
     (setq txt-h (getreal (strcat "\nText height <" (rtos def-h 2 2) ">: ")))
     (if (null txt-h) (setq txt-h def-h))

     (if (<= txt-h 0.0)
       (princ "\nText height must be greater than zero.")
       (progn
         (setq segs    (sds:pcpt-extract-segs cl-ent ed)
               has-arc nil
         )
         (foreach seg segs
           (if (and (> (distance (car seg) (cadr seg)) 1e-6)
                    (> (abs (caddr seg)) 1e-6))
             (setq has-arc t)
           )
         )
         (if (not has-arc)
           (princ "\nSelected polyline contains no curved (bulged) segments.")
           (progn
             (setq total-len (vlax-curve-getDistAtParam
                               cl-ent (vlax-curve-getEndParam cl-ent)))
             (setvar "CMDECHO" 0)
             (vla-StartUndoMark sds-undo-doc)
             (setq undo-open t
                   cur-dist  0.0
                   cur-sta   start-sta
                   curves    0
             )
             (foreach seg segs
               (setq p1    (car seg)
                     p2    (cadr seg)
                     b     (caddr seg)
                     chord (distance p1 p2)
               )
               (if (> chord 1e-6)
                 (if (<= (abs b) 1e-6)
                   (setq cur-dist (+ cur-dist chord)
                         cur-sta  (+ cur-sta chord)
                   )
                   (progn
                     (setq delta    (* 4.0 (atan (abs b)))
                           half-d   (* 0.5 delta)
                           rad      (/ chord (* 2.0 (sin half-d)))
                           arc-len  (* rad delta)
                           tang-str (if (< (abs (cos half-d)) 1e-9)
                                      "INF"
                                      (sds:pcpt-fmt2
                                        (* rad (/ (sin half-d) (cos half-d))))
                                    )
                           deg-val  (* (/ 180.0 pi) delta)
                           ca       (angle p1 p2)
                           tang-pc  (- ca (* 2.0 (atan b)))
                           tang-pt  (+ ca (* 2.0 (atan b)))
                           mid-d    (min total-len (+ cur-dist (* 0.5 arc-len)))
                           mid-pt   (vlax-curve-getPointAtDist cl-ent mid-d)
                           mid-n-ang (+ ca (if (> b 0.0) (- (* 0.5 pi)) (* 0.5 pi)))
                           data-pt  (list (+ (car mid-pt) (* 1.6 txt-h (cos mid-n-ang)))
                                          (+ (cadr mid-pt) (* 1.6 txt-h (sin mid-n-ang)))
                                          (if (caddr mid-pt) (caddr mid-pt) 0.0))
                           data-str (strcat "R=" (sds:pcpt-fmt2 rad)
                                            " L=" (sds:pcpt-fmt2 arc-len)
                                            " D=" (sds:pcpt-fmt2 deg-val) "d"
                                            " T=" tang-str)
                     )
                     (sds:pcpt-place-tick p1 tang-pc txt-h
                       (strcat "PC " (sds:pcpt-fmt-sta cur-sta)))
                     (sds:pcpt-place-tick p2 tang-pt txt-h
                       (strcat "PT " (sds:pcpt-fmt-sta (+ cur-sta arc-len))))
                     (sds:pcpt-draw-text data-pt txt-h
                       (sds:pcpt-readable-ang ca) data-str)
                     (setq cur-dist (+ cur-dist arc-len)
                           cur-sta  (+ cur-sta arc-len)
                           curves   (1+ curves)
                     )
                   )
                 )
               )
             )
             (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
             (setq undo-open nil)
             (princ (strcat "\nLabeled " (itoa curves) " horizontal curve(s) (PC/PT and data)."))
           )
         )
       )
     )
    )
  )

  (if old-echo (setvar "CMDECHO" old-echo))
  (princ)
)

(princ)
