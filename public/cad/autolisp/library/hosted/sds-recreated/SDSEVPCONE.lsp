;;; SDSEVPCONE.lsp — Draw emergency vehicle preemption (EVP) optical detector cone
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:evpc-norm-ang (a / two-pi)
  (setq two-pi (* 2.0 pi))
  (while (< a 0.0) (setq a (+ a two-pi)))
  (while (>= a two-pi) (setq a (- a two-pi)))
  a
)

(defun sds:evpc-readable-ang (a)
  (setq a (sds:evpc-norm-ang a))
  (if (and (> a (+ (* 0.5 pi) 1e-6)) (<= a (+ (* 1.5 pi) 1e-6)))
    (setq a (sds:evpc-norm-ang (- a pi)))
  )
  a
)

(defun sds:evpc-make-line (p1 p2)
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

(defun sds:evpc-make-arc (pt rad aStart aEnd)
  (entmakex
    (list
      (cons 0 "ARC")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbCircle")
      (cons 10 (list (car pt) (cadr pt) 0.0))
      (cons 40 rad)
      (cons 100 "AcDbArc")
      (cons 50 aStart)
      (cons 51 aEnd)
    )
  )
)

(defun sds:evpc-make-lwpoly (pts closedFlag / dxf p)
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

(defun sds:evpc-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun sds:evpc-make-text (pt str ht rot / p3)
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

(defun C:SDSEVPCONE (/ *error* old-echo undo-open pC pDir coneRange halfDeg dx dy dist ang rad aStart aEnd ux uy vx vy pC0 triPts pRay1 pRay2 pLbl txtAng txtHt sds-undo-doc)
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
      (princ (strcat "\nSDSEVPCONE error: " msg))
    )
    (princ)
  )

  (setq pC (getpoint "\nSpecify EVP detector mount point: "))
  (cond
    ((null pC)
      (princ "\nSDSEVPCONE cancelled.")
    )
    ((null (setq pDir (getpoint pC "\nSpecify approach direction point: ")))
      (princ "\nSDSEVPCONE cancelled.")
    )
    (T
      (setq pC (trans pC 1 0)
            pDir (trans pDir 1 0)
            dx (- (car pDir) (car pC))
            dy (- (cadr pDir) (cadr pC))
            dist (sqrt (+ (* dx dx) (* dy dy)))
      )
      (if (<= dist 1e-6)
        (princ "\nError: Detector mount point and approach direction point cannot be coincident.")
        (progn
          (setq coneRange (getreal "\nOptical cone range <80.0>: "))
          (if (null coneRange) (setq coneRange 80.0))
          (setq halfDeg (getreal "\nCone half-angle in degrees (2..45) <10.0>: "))
          (if (null halfDeg) (setq halfDeg 10.0))
          (cond
            ((<= coneRange 0.0)
              (princ "\nError: Cone range must be positive.")
            )
            ((or (< halfDeg 2.0) (> halfDeg 45.0))
              (princ "\nError: Cone half-angle must be between 2 and 45 degrees.")
            )
            (T
              (setq pC0 (list (car pC) (cadr pC) 0.0)
                    ux (/ dx dist)
                    uy (/ dy dist)
                    vx (- uy)
                    vy ux
                    ang (atan uy ux)
                    rad (* halfDeg (/ pi 180.0))
                    aStart (sds:evpc-norm-ang (- ang rad))
                    aEnd (sds:evpc-norm-ang (+ ang rad))
                    txtAng (sds:evpc-readable-ang ang)
                    triPts (list
                             (list (+ (car pC0) (* 2.0 ux)) (+ (cadr pC0) (* 2.0 uy)) 0.0)
                             (list (+ (car pC0) (* 1.0 vx)) (+ (cadr pC0) (* 1.0 vy)) 0.0)
                             (list (- (car pC0) (* 1.0 vx)) (- (cadr pC0) (* 1.0 vy)) 0.0)
                           )
                    pRay1 (polar pC0 aStart coneRange)
                    pRay2 (polar pC0 aEnd coneRange)
                    pLbl (polar pC0 ang (* 0.5 coneRange))
                    txtHt (sds:evpc-textsize)
              )
              (setvar "CMDECHO" 0)
              (vla-StartUndoMark sds-undo-doc)
              (setq undo-open T)

              (sds:evpc-make-lwpoly triPts 1)
              (sds:evpc-make-line pC0 pRay1)
              (sds:evpc-make-line pC0 pRay2)
              (sds:evpc-make-arc pC0 coneRange aStart aEnd)
              (sds:evpc-make-text pLbl "EVP" txtHt txtAng)

              (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
              (setq undo-open nil)
              (princ
                (strcat
                  "\nSDSEVPCONE: Placed EVP detector cone (range = " (rtos coneRange 2 1)
                  ", +/-" (rtos halfDeg 2 1) " deg)."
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
