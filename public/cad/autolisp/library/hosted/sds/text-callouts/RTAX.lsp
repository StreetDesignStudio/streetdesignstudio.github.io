;;; RTAX.lsp
;;;
;;; Rotates one piece of text in place to the direction of a picked
;;; line or polyline segment.
;;;
;;; Use it: Line one label up with a curb or lane line without
;;; measuring the angle.
;;;
;;; Command: RTAX
;;; From the EASYTEXT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun _RX:norm2pi (a / twopi)
  (setq twopi (* 2.0 pi))
  (while (>= a twopi) (setq a (- a twopi)))
  (while (< a 0.0) (setq a (+ a twopi)))
  a
)

(defun _RX:angdiff (a b / twopi d)
  (setq twopi (* 2.0 pi))
  (setq a (_RX:norm2pi a) b (_RX:norm2pi b))
  (setq d (abs (- a b)))
  (if (> d pi) (- twopi d) d)
)

(defun _RX:distseg (pt p1 p2 / vx vy wx wy len2 tt cx cy)
  (setq vx (- (car p2) (car p1)) vy (- (cadr p2) (cadr p1)))
  (setq wx (- (car pt) (car p1)) wy (- (cadr pt) (cadr p1)))
  (setq len2 (+ (* vx vx) (* vy vy)))
  (if (< len2 1e-9)
    (setq tt 0.0)
    (setq tt (/ (+ (* wx vx) (* wy vy)) len2))
  )
  (cond ((< tt 0.0) (setq tt 0.0)) ((> tt 1.0) (setq tt 1.0)))
  (setq cx (+ (car p1) (* tt vx)) cy (+ (cadr p1) (* tt vy)))
  (cons (distance (list cx cy) (list (car pt) (cadr pt))) (list cx cy))
)

(defun _RX:nearseg (ent ty wpt / edata ext verts closed flg n i segs
                          best bd res)
  (setq edata (entget ent))
  (cond
    ((= ty "LINE")
     (list (cdr (assoc 10 edata)) (cdr (assoc 11 edata)))
    )
    ((= ty "LWPOLYLINE")
     (setq ext (cdr (assoc 210 edata)))
     (if (not ext) (setq ext (list 0.0 0.0 1.0)))
     (setq verts nil)
     (foreach pair edata
       (if (= (car pair) 10)
         (setq verts (cons (trans (cdr pair) ext 0) verts))
       )
     )
     (setq verts (reverse verts))
     (setq n (length verts))
     (if (< n 2)
       nil
       (progn
         (setq flg (cdr (assoc 70 edata)))
         (if (not flg) (setq flg 0))
         (setq closed (= 1 (logand 1 flg)))
         (setq segs nil i 0)
         (while (< i (1- n))
           (setq segs (cons (list (nth i verts) (nth (1+ i) verts)) segs))
           (setq i (1+ i))
         )
         (if closed
           (setq segs (cons (list (nth (1- n) verts) (nth 0 verts)) segs))
         )
         (setq segs (reverse segs))
         (setq best nil bd nil)
         (foreach s segs
           (setq res (_RX:distseg wpt (car s) (cadr s)))
           (if (or (not bd) (< (car res) bd))
             (setq bd (car res) best s)
           )
         )
         best
       )
     )
    )
  )
)

(defun _RX:apply (edata ang / out pair)
  (setq out nil)
  (foreach pair edata
    (if (= (car pair) 50)
      (setq out (cons (cons 50 ang) out))
      (setq out (cons pair out))
    )
  )
  (setq out (reverse out))
  (if (not (assoc 50 out))
    (setq out (append out (list (cons 50 ang))))
  )
  out
)

(defun c:RTAX (/ oldcmdecho abort e1 edata1 ty1 sel2 e2 ty2 pt2 pt2wcs
                    seg vs1 vs2 segang ucsxdir ucsT isMtext target
                    newedata verify)

  (defun *error* (msg)
    (setvar "CMDECHO" oldcmdecho)
    (if (and msg
             (/= msg "Function cancelled")
             (/= msg "quit / exit abort"))
      (princ (strcat "\nRTAX error: " msg))
    )
    (princ)
  )

  (setq oldcmdecho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq abort nil)

  (setq ucsxdir (getvar "UCSXDIR"))
  (setq ucsT (atan (cadr ucsxdir) (car ucsxdir)))

  (setq e1 (car (entsel "\nRTAX - select TEXT or MTEXT to rotate: ")))
  (if (not e1)
    (progn (princ "\nRTAX: Cancelled.") (setq abort T))
  )

  (if (not abort)
    (progn
      (setq edata1 (entget e1))
      (setq ty1 (cdr (assoc 0 edata1)))
      (if (not (or (= ty1 "TEXT") (= ty1 "MTEXT")))
        (progn
          (princ (strcat "\nRTAX: Selected entity is " ty1
                         ", not TEXT/MTEXT."))
          (setq abort T)
        )
      )
    )
  )

  (if (not abort)
    (progn
      (setq sel2 (entsel "\nRTAX - select LINE or LWPOLYLINE (pick nearest target segment): "))
      (if (not sel2)
        (progn (princ "\nRTAX: Cancelled.") (setq abort T))
        (progn
          (setq e2 (car sel2))
          (setq pt2 (cadr sel2))
          (setq ty2 (cdr (assoc 0 (entget e2))))
          (if (not (or (= ty2 "LINE") (= ty2 "LWPOLYLINE")))
            (progn
              (princ (strcat "\nRTAX: Reference entity is " ty2
                             " -- must be LINE or LWPOLYLINE "
                             "(old-style POLYLINE not supported, explode first)."))
              (setq abort T)
            )
          )
        )
      )
    )
  )

  (if (not abort)
    (progn
      (setq pt2wcs (trans pt2 1 0))
      (setq seg (_RX:nearseg e2 ty2 pt2wcs))
      (if (not seg)
        (progn
          (princ "\nRTAX: LWPOLYLINE has fewer than 2 vertices -- cannot derive a segment.")
          (setq abort T)
        )
        (progn (setq vs1 (car seg)) (setq vs2 (cadr seg)))
      )
    )
  )

  (if (not abort)
    (progn
      (setq segang (_RX:norm2pi (angle vs1 vs2)))
      (setq isMtext (= ty1 "MTEXT"))
      (setq target
        (if isMtext
          (_RX:norm2pi (- segang ucsT))
          segang
        )
      )

      (setq newedata (_RX:apply edata1 target))
      (command "_.UNDO" "_Begin")
      (entmod newedata)
      (command "_.UNDO" "_End")

      (setq edata1 (entget e1))
      (setq verify (<= (_RX:angdiff (cdr (assoc 50 edata1)) target) 1e-6))

      (princ (strcat "\nRTAX: " ty1 " rotated to "
                     (rtos (/ (* segang 180.0) pi) 2 4)
                     " deg (segment WCS angle). Position unchanged."))
      (if (not verify)
        (princ "\nRTAX: WARNING - read-back verification failed (group 50 mismatch). Check manually.")
      )
    )
  )

  (setvar "CMDECHO" oldcmdecho)
  (princ)
)

(princ "\nRTAX loaded. Type RTAX to run it.")
(princ)
