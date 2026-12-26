;;; SDSRRFB.lsp — Lay out RRFB pedestrian crossing beacon assembly pair at crosswalk
;;; Reference: MUTCD 11th Ed. (2023) Ch. 4L (§4L.01–§4L.03, Rectangular Rapid-Flashing Beacons)
;;; Note: Default dimensions are starting values only — governing agency standards apply.
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:rrfb-textsize (/ ts)
  (setq ts (getvar "TEXTSIZE"))
  (if (and (numberp ts) (> ts 0.0)) (float ts) 2.0)
)

(defun sds:rrfb-pt-off (base ux uy vx vy au av)
  (list
    (+ (car base) (* au ux) (* av vx))
    (+ (cadr base) (* au uy) (* av vy))
    0.0
  )
)

(defun sds:rrfb-make-circle (pt rad)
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

(defun sds:rrfb-make-lwpoly (pts closedFlag / dxf p)
  (setq dxf
    (list
      (cons 0 "LWPOLYLINE")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbPolyline")
      (cons 90 (length pts))
      (cons 70 closedFlag)
    )
  )
  (foreach p pts
    (setq dxf (append dxf (list (cons 10 (list (car p) (cadr p))))))
  )
  (entmakex dxf)
)

(defun sds:rrfb-make-text (pt str ht rot / p3)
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

(defun sds:rrfb-draw-unit (pt rad ux uy vx vy ucsRot txtHt / pBox halfW halfH boxPts pLbl)
  (setq pBox (sds:rrfb-pt-off pt ux uy vx vy 0.0 (* 1.6 rad))
        halfW rad
        halfH (* 0.4 rad)
        boxPts (list
                 (sds:rrfb-pt-off pBox ux uy vx vy (- halfW) (- halfH))
                 (sds:rrfb-pt-off pBox ux uy vx vy    halfW  (- halfH))
                 (sds:rrfb-pt-off pBox ux uy vx vy    halfW     halfH)
                 (sds:rrfb-pt-off pBox ux uy vx vy (- halfW)    halfH)
               )
        pLbl (sds:rrfb-pt-off pt ux uy vx vy 0.0 (+ (* 2.2 rad) (* 0.6 txtHt)))
  )
  (sds:rrfb-make-circle pt rad)
  (sds:rrfb-make-lwpoly boxPts 1)
  (sds:rrfb-make-text pLbl "RRFB / W11-2 + W16-7P" txtHt ucsRot)
)

(defun C:SDSRRFB (/ *error* old-echo undo-open p1u p2u p1 p2 rad dx dy dist
                    uxVec uyVec uxLen uyLen ux uy vx vy ucsRot txtHt sds-undo-doc)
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
      (princ (strcat "\nSDSRRFB error: " msg))
    )
    (princ)
  )

  (setq p1u (getpoint "\nSpecify left curb RRFB post point: "))
  (cond
    ((null p1u)
      (princ "\nSDSRRFB cancelled.")
    )
    ((progn
       (setq p1 (trans p1u 1 0))
       (null (setq p2u (getpoint p1u "\nSpecify right curb RRFB post point: ")))
     )
      (princ "\nSDSRRFB cancelled.")
    )
    (T
      (setq p2 (trans p2u 1 0)
            dx (- (car p2) (car p1))
            dy (- (cadr p2) (cadr p1))
            dist (sqrt (+ (* dx dx) (* dy dy)))
      )
      (if (<= dist 1e-6)
        (princ "\nError: Left and right curb post points cannot be coincident.")
        (progn
          (setq rad (getreal "\nSymbol radius <1.5>: "))
          (if (null rad) (setq rad 1.5))
          (if (<= rad 0.0)
            (princ "\nError: Symbol radius must be positive.")
            (progn
              (setq uxVec (trans '(1.0 0.0 0.0) 1 0 T)
                    uyVec (trans '(0.0 1.0 0.0) 1 0 T)
                    uxLen (sqrt (+ (* (car uxVec) (car uxVec)) (* (cadr uxVec) (cadr uxVec))))
                    uyLen (sqrt (+ (* (car uyVec) (car uyVec)) (* (cadr uyVec) (cadr uyVec))))
                    ux (if (> uxLen 1e-9) (/ (car uxVec) uxLen) 1.0)
                    uy (if (> uxLen 1e-9) (/ (cadr uxVec) uxLen) 0.0)
                    vx (if (> uyLen 1e-9) (/ (car uyVec) uyLen) 0.0)
                    vy (if (> uyLen 1e-9) (/ (cadr uyVec) uyLen) 1.0)
                    ucsRot (angle '(0.0 0.0 0.0) uxVec)
                    txtHt (sds:rrfb-textsize)
              )
              (setvar "CMDECHO" 0)
              (vla-StartUndoMark sds-undo-doc)
              (setq undo-open T)

              (sds:rrfb-draw-unit p1 rad ux uy vx vy ucsRot txtHt)
              (sds:rrfb-draw-unit p2 rad ux uy vx vy ucsRot txtHt)

              (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
              (setq undo-open nil)
              (princ (strcat "\nSDSRRFB: Placed RRFB beacon assembly pair (radius = " (rtos rad 2 2) ")."))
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
