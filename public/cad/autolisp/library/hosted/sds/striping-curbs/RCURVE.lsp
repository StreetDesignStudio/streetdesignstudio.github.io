;;; RCURVE.lsp
;;;
;;; Draws a symmetrical reverse curve (S-curve) between two picked
;;; points as one polyline. The start tangent is the current UCS X
;;; axis; the radius is calculated.
;;;
;;; Use it: Draw a lane shift or S-curve between two offset tangents.
;;;
;;; Command: RCURVE
;;; From the EASYCREATE suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun c:RCURVE ( / old-error old-selcycle old-cmdecho undo-open
                    rc-sp rc-ep rc-xdir rc-tanang rc-raw-dx rc-raw-dy
                    rc-dx rc-dy rc-hx rc-hy rc-R rc-sign
                    rc-c1 rc-c2 rc-prc
                    rc-a1-s rc-a1-e rc-a2-s rc-a2-e
                    rc-ang1a rc-ang1b rc-ang2a rc-ang2b
                    rc-arc1-end rc-arc2-start rc-gap rc-joinset
                    arc1-ent arc2-ent rc-join-ok)

  (setq old-error    *error*
        old-cmdecho  (getvar "CMDECHO")
        old-selcycle (getvar "SELECTIONCYCLING")
        undo-open     nil)
  (defun *error* (msg)
    (if undo-open
      (progn
        (vl-catch-all-apply 'command-s (list "_.UNDO" "_END"))
        (setq undo-open nil)))
    (setvar "SELECTIONCYCLING" old-selcycle)
    (setvar "CMDECHO" old-cmdecho)
    (setq *error* old-error)
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nRCURVE error: " msg))
    )
    (princ)
  )

  (setq rc-sp (getpoint "\nReverse curve start point (tangent = current UCS X-axis): "))
  (if (not rc-sp)
    (progn (princ "\nCancelled.") (exit))
  )
  (setq rc-ep (getpoint rc-sp "\nReverse curve end point: "))
  (if (not rc-ep)
    (progn (princ "\nCancelled.") (exit))
  )

  (setq rc-sp (trans rc-sp 1 0)
        rc-ep (trans rc-ep 1 0)
  )

  (setq rc-xdir (trans '(1.0 0.0 0.0) 1 0 t))
  (setq rc-tanang (atan (cadr rc-xdir) (car rc-xdir)))

  (setq rc-raw-dx (- (car rc-ep) (car rc-sp))
        rc-raw-dy (- (cadr rc-ep) (cadr rc-sp))
        rc-dx ( + (* rc-raw-dx (cos (- rc-tanang))) (* (- rc-raw-dy) (sin (- rc-tanang))))
        rc-dy ( + (* rc-raw-dx (sin (- rc-tanang))) (* rc-raw-dy (cos (- rc-tanang))))
  )

  (if (equal rc-dy 0.0 1e-8)
    (progn
      (princ "\nEnd point has zero perpendicular offset from start along the UCS X-axis - not a curve (straight line). Aborted.")
      (setq *error* old-error)
      (exit)
    )
  )

  (setq rc-hx  (/ rc-dx 2.0)
        rc-hy  (/ rc-dy 2.0)
        rc-R   (abs (/ (+ (* rc-hx rc-hx) (* rc-hy rc-hy)) (* 2.0 rc-hy)))
        rc-sign (if (> rc-dy 0.0) 1.0 -1.0)
  )

  (setq rc-c1  (dc-rc:local-to-wcs 0.0 (* rc-sign rc-R) rc-sp rc-tanang)
        rc-c2  (dc-rc:local-to-wcs rc-dx (- rc-dy (* rc-sign rc-R)) rc-sp rc-tanang)
        rc-prc (dc-rc:local-to-wcs rc-hx rc-hy rc-sp rc-tanang)
  )

  (setq rc-a1-s (angle (list (car rc-c1) (cadr rc-c1)) (list (car rc-sp) (cadr rc-sp)))
        rc-a1-e (angle (list (car rc-c1) (cadr rc-c1)) (list (car rc-prc) (cadr rc-prc)))
        rc-a2-s (angle (list (car rc-c2) (cadr rc-c2)) (list (car rc-prc) (cadr rc-prc)))
        rc-a2-e (angle (list (car rc-c2) (cadr rc-c2)) (list (car rc-ep) (cadr rc-ep)))
  )

  ;; Arcs run counterclockwise from start to end angle, also across 0 degrees:
  ;; a curve to the left turns counterclockwise first, one to the right clockwise first.
  (if (> rc-sign 0.0)
    (setq rc-ang1a rc-a1-s  rc-ang1b rc-a1-e
          rc-ang2a rc-a2-e  rc-ang2b rc-a2-s)
    (setq rc-ang1a rc-a1-e  rc-ang1b rc-a1-s
          rc-ang2a rc-a2-s  rc-ang2b rc-a2-e)
  )

  (setvar "CMDECHO" 0)
  (command "_.UNDO" "_BEGIN")
  (setq undo-open t)

  (setq arc1-ent
    (entmakex
      (list
        (cons 0 "ARC")
        (cons 8 (getvar "CLAYER"))
        (cons 10 rc-c1)
        (cons 40 rc-R)
        (cons 50 rc-ang1a)
        (cons 51 rc-ang1b)
        (cons 210 '(0.0 0.0 1.0))
      )
    )
  )
  (setq arc2-ent
    (entmakex
      (list
        (cons 0 "ARC")
        (cons 8 (getvar "CLAYER"))
        (cons 10 rc-c2)
        (cons 40 rc-R)
        (cons 50 rc-ang2a)
        (cons 51 rc-ang2b)
        (cons 210 '(0.0 0.0 1.0))
      )
    )
  )

  (if (and arc1-ent arc2-ent)
    (progn

      (setq rc-arc1-end
        (list (+ (car rc-c1) (* rc-R (cos rc-a1-e)))
              (+ (cadr rc-c1) (* rc-R (sin rc-a1-e))))
        rc-arc2-start
        (list (+ (car rc-c2) (* rc-R (cos rc-a2-s)))
              (+ (cadr rc-c2) (* rc-R (sin rc-a2-s))))
        rc-gap (distance rc-arc1-end rc-arc2-start)
      )
      (if (> rc-gap 1e-6)
        (princ (strcat "\n  WARNING: arc endpoints " (rtos rc-gap 2 8)
                       " apart at the PRC - construction error, join may fail or leave a gap."))
      )
      (setq rc-joinset (ssadd))
      (ssadd arc2-ent rc-joinset)
      (setvar "SELECTIONCYCLING" 0)

      (command "_.PEDIT" arc1-ent "" "_J" rc-joinset "" "")
      (setvar "SELECTIONCYCLING" old-selcycle)

      (setq rc-join-ok
        (and (entget arc1-ent)
             (= (cdr (assoc 0 (entget arc1-ent))) "LWPOLYLINE")
             (not (entget arc2-ent))
        )
      )
      (if rc-join-ok
        (princ (strcat "\n  R = " (rtos rc-R 2 4) "   Sweep (each arc) = "
                       (rtos (* (/ (rem (+ (- rc-ang1b rc-ang1a) (* 2.0 pi)) (* 2.0 pi)) pi) 180.0) 2 2) " deg"
                       "\n  RCURVE complete - reverse curve joined into a single polyline."))
        (princ "\n  WARNING: JOIN did not produce a single polyline -- arc1/arc2 left as drawn, verify and join manually.")
      )
    )
    (princ "\nArc creation failed (degenerate geometry) - nothing drawn.")
  )

  (command "_.UNDO" "_END")
  (setq undo-open nil)

  (setvar "SELECTIONCYCLING" old-selcycle)
  (setvar "CMDECHO" old-cmdecho)
  (setq *error* old-error)
  (princ)
)

(defun dc-rc:local-to-wcs (lx ly sp tanang)
  (list (+ (car sp) (- (* lx (cos tanang)) (* ly (sin tanang))))
        (+ (cadr sp) (+ (* lx (sin tanang)) (* ly (cos tanang))))
        0.0)
)

(princ "\nRCURVE loaded. Type RCURVE to run it.")
(princ)
