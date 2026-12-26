;;; SDSSHLDR.lsp — Draw flush paved shoulder edge line with diagonal crosshatch bars
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:shldr-pt2d (p)
  (list (float (car p)) (float (cadr p)))
)

(defun sds:shldr-uv (org u v x y)
  (list (+ (car org) (* (car u) x) (* (car v) y))
        (+ (cadr org) (* (cadr u) x) (* (cadr v) y))
  )
)

(defun sds:shldr-make-line (p1 p2)
  (entmakex
    (list (cons 0 "LINE")
          (cons 100 "AcDbEntity")
          (cons 100 "AcDbLine")
          (list 10 (car p1) (cadr p1) 0.0)
          (list 11 (car p2) (cadr p2) 0.0)
    )
  )
)

(defun C:SDSSHLDR (/ *error* old-cmdecho undo-open p1 p2 pSide
                     dx dy span u v dot-side shldrW barSpc x count sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq old-cmdecho (getvar "CMDECHO")
        undo-open nil
  )
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-open
      (progn
        (setq undo-open nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*,*BREAK*"))
        )
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq p1 (getpoint "\nSpecify shoulder edge start point: "))
  (if p1 (setq p2 (getpoint p1 "\nSpecify shoulder edge end point: ")))
  (if p2 (setq pSide (getpoint p1 "\nPick point on shoulder side: ")))

  (if (and p1 p2 pSide)
    (progn
      (setq p1 (sds:shldr-pt2d (trans p1 1 0))
            p2 (sds:shldr-pt2d (trans p2 1 0))
            pSide (sds:shldr-pt2d (trans pSide 1 0))
            dx (- (car p2) (car p1))
            dy (- (cadr p2) (cadr p1))
            span (sqrt (+ (* dx dx) (* dy dy)))
      )
      (if (<= span 1e-6)
        (princ "\nStart and end points must not coincide.")
        (progn
          (setq u (list (/ dx span) (/ dy span))
                v (list (- (cadr u)) (car u))
                dot-side (+ (* (- (car pSide) (car p1)) (car v))
                            (* (- (cadr pSide) (cadr p1)) (cadr v))
                         )
          )
          (if (<= (abs dot-side) 1e-6)
            (princ "\nShoulder side point cannot lie on the edge line.")
            (progn
              (if (< dot-side 0.0)
                (setq v (list (- (car v)) (- (cadr v))))
              )
              (setq shldrW (getreal "\nShoulder width <6.0>: "))
              (if (null shldrW) (setq shldrW 6.0))
              (cond
                ((<= shldrW 0.0)
                 (princ "\nShoulder width must be positive.")
                )
                ((<= span shldrW)
                 (princ "\nEdge span must exceed shoulder width.")
                )
                (T
                 (setq barSpc (getreal "\nDiagonal bar spacing <15.0>: "))
                 (if (null barSpc) (setq barSpc 15.0))
                 (if (<= barSpc 0.0)
                   (princ "\nDiagonal bar spacing must be positive.")
                   (progn
                     (setvar "CMDECHO" 0)
                     (vla-StartUndoMark sds-undo-doc)
                     (setq undo-open T
                           count 0
                     )
                     (sds:shldr-make-line
                       (sds:shldr-uv p1 u v 0.0 shldrW)
                       (sds:shldr-uv p1 u v span shldrW)
                     )
                     (setq x 0.0)
                     (while (<= x (+ (- span shldrW) 1e-6))
                       (sds:shldr-make-line
                         (sds:shldr-uv p1 u v x 0.0)
                         (sds:shldr-uv p1 u v (+ x shldrW) shldrW)
                       )
                       (setq count (1+ count)
                             x (+ x barSpc)
                       )
                     )
                     (if undo-open
                       (progn
                         (setq undo-open nil)
                         (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                       )
                     )
                     (princ (strcat "\nCreated shoulder edge line and "
                                    (itoa count)
                                    " diagonal bar(s)."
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
    )
    (princ "\nPoints incomplete; command cancelled.")
  )
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
