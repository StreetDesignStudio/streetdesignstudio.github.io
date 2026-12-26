;;; SDSCABPAD.lsp — Draw traffic signal controller cabinet pad and work-clearance zone
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:cabp-norm-ang (a / two-pi)
  (setq two-pi (* 2.0 pi))
  (while (< a 0.0) (setq a (+ a two-pi)))
  (while (>= a two-pi) (setq a (- a two-pi)))
  a
)

(defun sds:cabp-readable-ang (a)
  (setq a (sds:cabp-norm-ang a))
  (if (and (> a (+ (* 0.5 pi) 1e-6)) (<= a (+ (* 1.5 pi) 1e-6)))
    (setq a (sds:cabp-norm-ang (- a pi)))
  )
  a
)

(defun sds:cabp-pt-off (base ux uy vx vy au av)
  (list
    (+ (car base) (* au ux) (* av vx))
    (+ (cadr base) (* au uy) (* av vy))
    0.0
  )
)

(defun sds:cabp-make-lwpoly (pts closedFlag / dxf p)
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

(defun sds:cabp-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun sds:cabp-make-text (pt str ht rot / p3)
  (setq p3 (list (car pt) (cadr pt) 0.0))
  (entmakex
    (list
      (cons 0 "TEXT")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbText")
      (cons 10 p3)
      (cons 40 (float ht))
      (cons 1 str)
      (cons 50 (float rot))
      (cons 72 1)
      (cons 11 p3)
      (cons 100 "AcDbText")
      (cons 73 2)
    )
  )
)

(defun C:SDSCABPAD (/ *error* old-echo undo-open p1 pDir padW padD clrD dx dy dist ux uy vx vy txtAng padPts clrPts pCtr ts txtHt sds-undo-doc)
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
      (princ (strcat "\nSDSCABPAD error: " msg))
    )
    (princ)
  )

  (setq p1 (getpoint "\nSpecify cabinet pad corner point: "))
  (cond
    ((null p1)
      (princ "\nSDSCABPAD cancelled.")
    )
    ((null (setq pDir (getpoint p1 "\nSpecify pad orientation direction point: ")))
      (princ "\nSDSCABPAD cancelled.")
    )
    (T
      (setq p1 (trans p1 1 0)
            pDir (trans pDir 1 0)
            dx (- (car pDir) (car p1))
            dy (- (cadr pDir) (cadr p1))
            dist (sqrt (+ (* dx dx) (* dy dy)))
      )
      (if (<= dist 1e-6)
        (princ "\nError: Pad corner and orientation point cannot be coincident.")
        (progn
          (setq padW (getreal "\nPad width <4.0>: "))
          (if (null padW) (setq padW 4.0))
          (setq padD (getreal "\nPad depth <3.0>: "))
          (if (null padD) (setq padD 3.0))
          (setq clrD (getreal "\nFront clearance depth <3.0>: "))
          (if (null clrD) (setq clrD 3.0))
          (if (or (<= padW 0.0) (<= padD 0.0) (<= clrD 0.0))
            (princ "\nError: Pad width, pad depth, and front clearance must all be positive.")
            (progn
              (setq ux (/ dx dist)
                    uy (/ dy dist)
                    vx (- uy)
                    vy ux
                    txtAng (sds:cabp-readable-ang (atan uy ux))
                    padPts (list
                             (sds:cabp-pt-off p1 ux uy vx vy 0.0 0.0)
                             (sds:cabp-pt-off p1 ux uy vx vy padW 0.0)
                             (sds:cabp-pt-off p1 ux uy vx vy padW padD)
                             (sds:cabp-pt-off p1 ux uy vx vy 0.0 padD)
                           )
                    clrPts (list
                             (sds:cabp-pt-off p1 ux uy vx vy 0.0 (- clrD))
                             (sds:cabp-pt-off p1 ux uy vx vy padW (- clrD))
                             (sds:cabp-pt-off p1 ux uy vx vy padW 0.0)
                             (sds:cabp-pt-off p1 ux uy vx vy 0.0 0.0)
                           )
                    pCtr (sds:cabp-pt-off p1 ux uy vx vy (* 0.5 padW) (* 0.5 padD))
                    ts (sds:cabp-textsize)
                    txtHt (min ts (max 0.15 (min (/ padW 18.0) (* 0.35 padD))))
              )
              (setvar "CMDECHO" 0)
              (vla-StartUndoMark sds-undo-doc)
              (setq undo-open T)

              (sds:cabp-make-lwpoly padPts 1)
              (sds:cabp-make-lwpoly clrPts 1)
              (sds:cabp-make-text pCtr "CONTROLLER CABINET" txtHt txtAng)

              (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
              (setq undo-open nil)
              (princ
                (strcat
                  "\nSDSCABPAD: Placed " (rtos padW 2 2) " x " (rtos padD 2 2)
                  " cabinet pad with " (rtos clrD 2 2) " clearance zone."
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
