;;; CURVETOSTRAIGHT.lsp
;;;
;;; Straightens the curved segment of a polyline nearest the point you
;;; pick.
;;;
;;; Use it: Remove an accidental arc segment from a polyline.
;;;
;;; Command: CURVETOSTRAIGHT   Aliases: CR2S
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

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

(defun shcrn:radius-of (ptA ptB b / c)
  (setq c (distance (list (car ptA) (cdr ptA)) (list (car ptB) (cdr ptB))))
  (/ (* c (+ 1.0 (* b b))) (* 4.0 (abs b)))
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

(defun c:CR2S () (c:CURVETOSTRAIGHT))

(princ "\nCURVETOSTRAIGHT loaded. Type CURVETOSTRAIGHT to run it.")
(princ)
