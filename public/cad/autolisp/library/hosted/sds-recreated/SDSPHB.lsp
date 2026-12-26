;;; SDSPHB.lsp — Lay out Pedestrian Hybrid Beacon (HAWK) overhead bar and stop lines
;;; Reference: MUTCD 11th Ed. (2023) Ch. 4J (§4J.01–§4J.02, Pedestrian Hybrid Beacons)
;;; Note: Default dimensions are starting values only — governing agency standards apply.
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:phb-norm-ang (a / two-pi)
  (setq two-pi (* 2.0 pi))
  (while (< a 0.0) (setq a (+ a two-pi)))
  (while (>= a two-pi) (setq a (- a two-pi)))
  a
)

(defun sds:phb-readable-ang (a)
  (setq a (sds:phb-norm-ang a))
  (if (and (> a (+ (* 0.5 pi) 1e-6)) (<= a (+ (* 1.5 pi) 1e-6)))
    (setq a (sds:phb-norm-ang (- a pi)))
  )
  a
)

(defun sds:phb-textsize (/ ts)
  (setq ts (getvar "TEXTSIZE"))
  (if (and (numberp ts) (> ts 0.0)) (float ts) 2.0)
)

(defun sds:phb-pt-off (base ux uy vx vy au av)
  (list
    (+ (car base) (* au ux) (* av vx))
    (+ (cadr base) (* au uy) (* av vy))
    0.0
  )
)

(defun sds:phb-make-line (p1 p2)
  (entmakex
    (list
      (cons 0 "LINE")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbLine")
      (cons 10 (list (car p1) (cadr p1) 0.0))
      (cons 11 (list (car p2) (cadr p2) 0.0))
    )
  )
)

(defun sds:phb-make-circle (pt rad)
  (entmakex
    (list
      (cons 0 "CIRCLE")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbCircle")
      (cons 10 (list (car pt) (cadr pt) 0.0))
      (cons 40 rad)
    )
  )
)

(defun sds:phb-make-wide-lwpoly (pts closedFlag width / dxf p)
  (setq dxf
    (list
      (cons 0 "LWPOLYLINE")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbPolyline")
      (cons 90 (length pts))
      (cons 70 closedFlag)
      (cons 43 width)
    )
  )
  (foreach p pts
    (setq dxf (append dxf (list (cons 10 (list (car p) (cadr p))))))
  )
  (entmakex dxf)
)

(defun sds:phb-make-text (pt str ht rot / p3)
  (setq p3 (list (car pt) (cadr pt) 0.0))
  (entmakex
    (list
      (cons 0 "TEXT")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbText")
      (cons 10 p3)
      (cons 40 ht)
      (cons 1 str)
      (cons 50 rot)
      (cons 72 1)
      (cons 11 p3)
      (cons 100 "AcDbText")
      (cons 73 2)
    )
  )
)

(defun sds:phb-draw-cluster (pMid ux uy vx vy)
  ;; 3-lens HAWK triangle cluster (two upper lenses over one lower lens)
  (sds:phb-make-circle (sds:phb-pt-off pMid ux uy vx vy -0.9  0.8) 0.7)
  (sds:phb-make-circle (sds:phb-pt-off pMid ux uy vx vy  0.9  0.8) 0.7)
  (sds:phb-make-circle (sds:phb-pt-off pMid ux uy vx vy  0.0 -0.8) 0.7)
)

(defun C:SDSPHB (/ *error* old-echo undo-open p1u p2u pSideU p1 p2 pSide setback
                   dx dy span ux uy vx vy sideDot txtAng txtHt pC1 pC2 pS1 pS2 pLbl sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq old-echo (getvar "CMDECHO")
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
             (not (member msg '("Function cancelled" "quit / exit abort")))
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSPHB error: " msg))
    )
    (princ)
  )

  (setq p1u (getpoint "\nSpecify left PHB pole point: "))
  (cond
    ((null p1u)
      (princ "\nSDSPHB cancelled.")
    )
    ((progn
       (setq p1 (trans p1u 1 0))
       (null (setq p2u (getpoint p1u "\nSpecify right PHB pole point: ")))
     )
      (princ "\nSDSPHB cancelled.")
    )
    (T
      (setq p2 (trans p2u 1 0)
            dx (- (car p2) (car p1))
            dy (- (cadr p2) (cadr p1))
            span (sqrt (+ (* dx dx) (* dy dy)))
      )
      (if (<= span 1e-6)
        (princ "\nError: Left and right pole points cannot be coincident.")
        (progn
          (setq pSideU (getpoint "\nSpecify approach upstream side point: "))
          (if (null pSideU)
            (princ "\nSDSPHB cancelled.")
            (progn
              (setq pSide (trans pSideU 1 0)
                    setback (getreal "\nStop-line setback <40.0>: ")
              )
              (if (null setback) (setq setback 40.0))
              (if (<= setback 0.0)
                (princ "\nError: Stop-line setback must be positive.")
                (progn
                  (setq ux (/ dx span)
                        uy (/ dy span)
                        vx (- uy)
                        vy ux
                        sideDot (+ (* (- (car pSide) (car p1)) vx)
                                   (* (- (cadr pSide) (cadr p1)) vy))
                  )
                  (if (< sideDot 0.0)
                    (setq vx (- vx)
                          vy (- vy)
                    )
                  )
                  (setq txtAng (sds:phb-readable-ang (atan uy ux))
                        txtHt (sds:phb-textsize)
                        pC1 (sds:phb-pt-off p1 ux uy vx vy (* 0.33 span) 0.0)
                        pC2 (sds:phb-pt-off p1 ux uy vx vy (* 0.67 span) 0.0)
                        pS1 (sds:phb-pt-off p1 ux uy vx vy 0.0 setback)
                        pS2 (sds:phb-pt-off p2 ux uy vx vy 0.0 setback)
                        pLbl (sds:phb-pt-off p1 ux uy vx vy (* 0.5 span) (max 3.5 (* 1.2 txtHt)))
                  )
                  (setvar "CMDECHO" 0)
                  (vla-StartUndoMark sds-undo-doc)
                  (setq undo-open T)

                  (sds:phb-make-circle p1 1.5)
                  (sds:phb-make-circle p2 1.5)
                  (sds:phb-make-line p1 p2)
                  (sds:phb-draw-cluster pC1 ux uy vx vy)
                  (sds:phb-draw-cluster pC2 ux uy vx vy)
                  (sds:phb-make-wide-lwpoly (list pS1 pS2) 0 1.5)
                  (sds:phb-make-text pLbl "PHB / HAWK" txtHt txtAng)

                  (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                  (setq undo-open nil)
                  (princ
                    (strcat
                      "\nSDSPHB: Placed PHB/HAWK assembly (span = " (rtos span 2 1)
                      ", stop-line setback = " (rtos setback 2 1) ")."
                    )
                  )
                )
              )
            )
          )
        )
      )
    )
  )
  (setvar "CMDECHO" old-echo)
  (princ)
)

(princ)
