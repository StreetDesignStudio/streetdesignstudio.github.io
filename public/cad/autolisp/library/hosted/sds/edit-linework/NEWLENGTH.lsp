;;; NEWLENGTH.lsp
;;;
;;; Changes the length of straight two-point polylines, keeping their
;;; midpoint.
;;;
;;; Use it: Set many straight segments to one standard length about
;;; their midpoints. Native LENGTHEN changes one end at a time.
;;;
;;; Command: NEWLENGTH
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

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

(princ "\nNEWLENGTH loaded. Type NEWLENGTH to run it.")
(princ)
