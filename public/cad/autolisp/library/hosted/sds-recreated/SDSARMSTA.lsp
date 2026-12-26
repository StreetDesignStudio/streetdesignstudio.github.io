;;; SDSARMSTA.lsp — Dimension signal head and sign offsets along a mast arm from pole
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:arms-norm-ang (a / two-pi)
  (setq two-pi (* 2.0 pi))
  (while (< a 0.0) (setq a (+ a two-pi)))
  (while (>= a two-pi) (setq a (- a two-pi)))
  a
)

(defun sds:arms-readable-ang (a)
  (setq a (sds:arms-norm-ang a))
  (if (and (> a (+ (* 0.5 pi) 1e-6)) (<= a (+ (* 1.5 pi) 1e-6)))
    (setq a (sds:arms-norm-ang (- a pi)))
  )
  a
)

(defun sds:arms-pt-off (base ux uy vx vy au av)
  (list
    (+ (car base) (* au ux) (* av vx))
    (+ (cadr base) (* au uy) (* av vy))
    0.0
  )
)

(defun sds:arms-make-line (p1 p2)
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

(defun sds:arms-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun sds:arms-make-text (pt str ht rot / p3)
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

(defun C:SDSARMSTA (/ *error* old-echo undo-open p0U pEndU p0 pEnd dx dy armLen ux uy vx vy txtAng txtHt lblOff ptU pt dist dists pBase pT1 pT2 pLbl sds-undo-doc)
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
      (princ (strcat "\nSDSARMSTA error: " msg))
    )
    (princ)
  )

  (setq p0U (getpoint "\nSpecify pole base point: "))
  (cond
    ((null p0U)
      (princ "\nSDSARMSTA cancelled.")
    )
    ((null (setq pEndU (getpoint p0U "\nSpecify mast arm tip point: ")))
      (princ "\nSDSARMSTA cancelled.")
    )
    (T
      (setq p0 (trans p0U 1 0)
            pEnd (trans pEndU 1 0)
            dx (- (car pEnd) (car p0))
            dy (- (cadr pEnd) (cadr p0))
            armLen (sqrt (+ (* dx dx) (* dy dy)))
      )
      (if (<= armLen 1e-6)
        (princ "\nError: Pole base and mast arm tip cannot be coincident.")
        (progn
          (setq ux (/ dx armLen)
                uy (/ dy armLen)
                vx (- uy)
                vy ux
                txtAng (sds:arms-readable-ang (atan uy ux))
                txtHt (sds:arms-textsize)
                lblOff (max 2.2 (+ 1.0 (* 0.8 txtHt)))
                dists nil
          )
          (while (setq ptU (getpoint "\nSpecify signal head/sign location along arm <Enter to finish>: "))
            (setq pt (trans ptU 1 0)
                  dist (+ (* (- (car pt) (car p0)) ux)
                          (* (- (cadr pt) (cadr p0)) uy)))
            (if (>= dist 0.0)
              (setq dists (append dists (list dist)))
              (princ "\nWarning: Picked point projects behind pole base (dist < 0); skipped.")
            )
          )
          (if (null dists)
            (princ "\nSDSARMSTA: No valid mounting points picked; no geometry created.")
            (progn
              (setvar "CMDECHO" 0)
              (vla-StartUndoMark sds-undo-doc)
              (setq undo-open T)

              (foreach dist dists
                (setq pBase (sds:arms-pt-off p0 ux uy vx vy dist 0.0)
                      pT1 (sds:arms-pt-off pBase ux uy vx vy 0.0 -1.0)
                      pT2 (sds:arms-pt-off pBase ux uy vx vy 0.0  1.0)
                      pLbl (sds:arms-pt-off pBase ux uy vx vy 0.0  lblOff)
                )
                (sds:arms-make-line pT1 pT2)
                (sds:arms-make-text pLbl (strcat (rtos dist 2 1) " FT") txtHt txtAng)
              )

              (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
              (setq undo-open nil)
              (princ (strcat "\nSDSARMSTA: Placed " (itoa (length dists)) " mast arm station offset(s)."))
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
