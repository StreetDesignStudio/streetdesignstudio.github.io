;;; SHARPCORNERS.lsp
;;;
;;; Replaces small curved corners between straight runs with a sharp
;;; corner. Type S to set the radius limits.
;;;
;;; Use it: Remove small fillets from building outlines or parcel
;;; lines.
;;;
;;; Command: SHARPCORNERS   Aliases: SHCRN
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (not (boundp '*SHCRN:MAXRAD*)) (setq *SHCRN:MAXRAD* 20.0))

(if (not (boundp '*SHCRN:BIGRAD*)) (setq *SHCRN:BIGRAD* 100.0))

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

(defun c:SHCRN () (c:SHARPCORNERS))

(princ "\nSHARPCORNERS loaded. Type SHARPCORNERS to run it.")
(princ)
