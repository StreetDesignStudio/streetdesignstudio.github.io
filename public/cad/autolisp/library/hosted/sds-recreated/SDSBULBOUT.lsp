;;; SDSBULBOUT.lsp — Draw intersection curb extension (bulb-out) with transition radii
;;; Note: Default dimensions are starting values only — governing local agency / DOT standards apply.
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:bulb-pt2d (p)
  (list (float (car p)) (float (cadr p)))
)

(defun sds:bulb-uv (org u v x y)
  (list (+ (car org) (* (car u) x) (* (car v) y))
        (+ (cadr org) (* (cadr u) x) (* (cadr v) y))
  )
)

(defun sds:bulb-make-bulged-pline (verts / dxf vtx)
  (setq dxf (list (cons 0 "LWPOLYLINE")
                  (cons 100 "AcDbEntity")
                  (cons 100 "AcDbPolyline")
                  (cons 90 (length verts))
                  (cons 70 0)
            )
  )
  (foreach vtx verts
    (setq dxf (append dxf
                      (list (list 10 (car (car vtx)) (cadr (car vtx)))
                            (cons 42 (float (cadr vtx)))
                      )
              )
    )
  )
  (entmakex dxf)
)

(defun C:SDSBULBOUT (/ *error* old-cmdecho undo-open p1u p2u pSideU p1 p2 pSide
                       dx dy dlen u v dot-side hand extW flatL taperL
                       hx hy bulge b1 b2 verts sds-undo-doc)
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

  (setq p1u (getpoint "\nSpecify curb bulb-out start point: "))
  (if p1u
    (progn
      (setq p1 (trans p1u 1 0)
            p2u (getpoint p1u "\nSpecify curb direction point: ")
      )
      (if p2u
        (progn
          (setq p2 (trans p2u 1 0)
                pSideU (getpoint p1u "\nPick point on street extension side: ")
          )
          (if pSideU (setq pSide (trans pSideU 1 0)))
        )
      )
    )
  )

  (if (and p1 p2 pSide)
    (progn
      (setq p1 (sds:bulb-pt2d p1)
            p2 (sds:bulb-pt2d p2)
            pSide (sds:bulb-pt2d pSide)
            dx (- (car p2) (car p1))
            dy (- (cadr p2) (cadr p1))
            dlen (sqrt (+ (* dx dx) (* dy dy)))
      )
      (if (<= dlen 1e-6)
        (princ "\nCurb start and direction points must not coincide.")
        (progn
          (setq u (list (/ dx dlen) (/ dy dlen))
                v (list (- (cadr u)) (car u))
                dot-side (+ (* (- (car pSide) (car p1)) (car v))
                            (* (- (cadr pSide) (cadr p1)) (cadr v))
                         )
          )
          (if (<= (abs dot-side) 1e-6)
            (princ "\nExtension side point cannot lie on the curb line.")
            (progn
              (if (< dot-side 0.0)
                (setq v (list (- (car v)) (- (cadr v)))
                      hand -1.0
                )
                (setq hand 1.0)
              )
              (setq extW (getreal "\nExtension width <7.0>: "))
              (if (null extW) (setq extW 7.0))
              (setq flatL (getreal "\nFlat face length <20.0>: "))
              (if (null flatL) (setq flatL 20.0))
              (setq taperL (getreal "\nTransition taper length <10.0>: "))
              (if (null taperL) (setq taperL 10.0))
              (if (or (<= extW 0.0) (<= flatL 0.0) (<= taperL 0.0))
                (princ "\nExtension width, flat length, and taper length must be positive.")
                (progn
                  (setq hx (* 0.5 taperL)
                        hy (* 0.5 extW)
                        bulge (/ hy (+ hx (sqrt (+ (* hx hx) (* hy hy)))))
                        b1 (* hand bulge)
                        b2 (- b1)
                        verts (list
                                (list (sds:bulb-uv p1 u v 0.0 0.0) b1)
                                (list (sds:bulb-uv p1 u v hx hy) b2)
                                (list (sds:bulb-uv p1 u v taperL extW) 0.0)
                                (list (sds:bulb-uv p1 u v (+ taperL flatL) extW) b2)
                                (list (sds:bulb-uv p1 u v (+ taperL flatL hx) hy) b1)
                                (list (sds:bulb-uv p1 u v (+ (* 2.0 taperL) flatL) 0.0) 0.0)
                              )
                  )
                  (setvar "CMDECHO" 0)
                  (vla-StartUndoMark sds-undo-doc)
                  (setq undo-open T)
                  (sds:bulb-make-bulged-pline verts)
                  (if undo-open
                    (progn
                      (setq undo-open nil)
                      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                    )
                  )
                  (princ "\nCreated curb extension (bulb-out) profile (default dimensions are starting values only - governing local agency / DOT standards apply).")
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
