;;; RADLEN.lsp
;;;
;;; Reports arc lengths in a selection without labeling, to help
;;; choose a minimum length for RADTAG.
;;;
;;; Use it: Decide the minimum arc length to label before running
;;; RADTAG.
;;;
;;; Command: RADLEN
;;; From the EASYANNO suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *RTG-MIN-RADIUS* 3.0)

(setq *RTG-MAX-RADIUS* nil)

(setq *RADCFG-TABLE*
  (list
    '(*RTG-MIN-RADIUS*        3.0   "Min radius (skip <)")
    '(*RTG-MIN-LENGTH*        0.1   "Min arc segment length")
    '(*RTG-OFFSET-DIST*       0.5   "Offset distance (used when Offset-style)")
    '(*RTG-AUTO-LEN-THRESH*  20.0   "Auto: offset if segment length <")
    '(*RTG-AUTO-RAD-THRESH*  30.0   "Auto: offset if radius <")
    '(*RTG-LARGE-R-THRESH*  200.0   "Large-radius flip threshold (offset toward center above)")
  )
)

(setq *RTG-MIN-LENGTH* 0.1)

(setq *RTG-OFFSET-DIST* 0.5)

(setq *RTG-AUTO-LEN-THRESH* 20.0)

(setq *RTG-AUTO-RAD-THRESH* 30.0)

(setq *RTG-LARGE-R-THRESH* 200.0)

(defun _RTG:arc_info (x0 y0 x1 y1 bulge / dx dy d theta r cx cy sa ma tang)
  (setq dx    (- x1 x0)
        dy    (- y1 y0)
        d     (sqrt (+ (* dx dx) (* dy dy)))
        theta (* 2.0 (atan (abs bulge)))
        r     (/ d (* 2.0 (sin theta)))
        cx    (+ (* 0.5 (+ x0 x1)) (* r (cos theta) (if (> bulge 0) (/ (- dy) d) (/ dy d))))
        cy    (+ (* 0.5 (+ y0 y1)) (* r (cos theta) (if (> bulge 0) (/ dx d) (/ (- dx) d))))
        sa    (atan (- y0 cy) (- x0 cx))
        ma    (if (> bulge 0) (+ sa theta) (- sa theta))
        tang  (if (> bulge 0) (+ ma (* 0.5 pi)) (- ma (* 0.5 pi))))
  (while (>  tang    pi) (setq tang (- tang (* 2.0 pi))))
  (while (< tang (- pi)) (setq tang (+ tang (* 2.0 pi))))
  (list (list (+ cx (* r (cos ma))) (+ cy (* r (sin ma))) 0.0) tang r cx cy)
)

(defun _RTG:verts (ed / vlist x y)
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

(defun c:RADLEN ( / ss n i ent ed etype r sa ea b0
                    vlist numV closed segs idx pt0 pt1 x0 y0 x1 y1 info
                    lens cnt srt i25 i50 i75)
  (setq ss (ssget '((0 . "ARC,LWPOLYLINE"))))
  (if (null ss)
    (princ "\nRADLEN: Nothing selected.")
    (progn
      (setq n (sslength ss) i 0 lens '())
      (while (< i n)
        (setq ent   (ssname ss i)
              ed    (entget ent)
              etype (cdr (assoc 0 ed)))
        (cond
          ((= etype "ARC")
           (setq r  (cdr (assoc 40 ed))
                 sa (cdr (assoc 50 ed))
                 ea (cdr (assoc 51 ed)))
           (if (< ea sa) (setq ea (+ ea (* 2.0 pi))))
           (if (and (>= r *RTG-MIN-RADIUS*)
                    (or (null *RTG-MAX-RADIUS*) (<= r *RTG-MAX-RADIUS*)))
             (setq lens (cons (* r (- ea sa)) lens))))
          ((= etype "LWPOLYLINE")
           (setq vlist  (_RTG:verts ed)
                 numV   (length vlist)
                 closed (= (logand (cdr (assoc 70 ed)) 1) 1)
                 segs   '() idx 0)
           (while (< idx (1- numV))
             (setq segs (append segs (list (list (nth idx vlist) (nth (1+ idx) vlist))))
                   idx  (1+ idx)))
           (if closed
             (setq segs (append segs (list (list (last vlist) (nth 0 vlist))))))
           (foreach seg segs
             (setq pt0 (car seg) pt1 (cadr seg)
                   x0 (car pt0) y0 (cadr pt0) b0 (caddr pt0)
                   x1 (car pt1) y1 (cadr pt1))
             (if (/= (fix (* b0 1e6)) 0)
               (progn
                 (setq info (_RTG:arc_info x0 y0 x1 y1 b0)
                       r    (nth 2 info))
                 (if (and (>= r *RTG-MIN-RADIUS*)
                          (or (null *RTG-MAX-RADIUS*) (<= r *RTG-MAX-RADIUS*)))
                   (setq lens (cons (* r 4.0 (atan (abs b0))) lens)))))))
        )
        (setq i (1+ i)))
      (setq cnt (length lens))
      (if (= cnt 0)
        (princ "\nRADLEN: No qualifying arc segments found.")
        (progn
          (setq srt (mapcar '(lambda (k) (nth k lens)) (vl-sort-i lens '<))
                i25 (fix (* 0.25 (1- cnt)))
                i50 (fix (* 0.50 (1- cnt)))
                i75 (fix (* 0.75 (1- cnt))))
          (princ (strcat "\nRADLEN: " (itoa cnt) " arc(s), sorted length (ft):"))
          (foreach L srt (princ (strcat "\n  " (rtos L 2 2))))
          (princ (strcat "\n  ---"
                         "\n  min  " (rtos (car srt) 2 2)
                         "\n  p25  " (rtos (nth i25 srt) 2 2)
                         "\n  p50  " (rtos (nth i50 srt) 2 2)
                         "\n  p75  " (rtos (nth i75 srt) 2 2)
                         "\n  max  " (rtos (last srt) 2 2)))
        )
      )
    )
  )
  (princ)
)

(princ "\nRADLEN loaded. Type RADLEN to run it.")
(princ)
