;;; SDSREFUGE.lsp — Draw pedestrian refuge island outline with cut-through passage and nose radii
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:refu-pt2d (p)
  (list (float (car p)) (float (cadr p)))
)

(defun sds:refu-uv (org u v x y)
  (list (+ (car org) (* (car u) x) (* (car v) y))
        (+ (cadr org) (* (cadr u) x) (* (cadr v) y))
  )
)

(defun sds:refu-make-half (verts / dxf vtx)
  (setq dxf (list (cons 0 "LWPOLYLINE")
                  (cons 100 "AcDbEntity")
                  (cons 100 "AcDbPolyline")
                  (cons 90 (length verts))
                  (cons 70 1)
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

(defun C:SDSREFUGE (/ *error* old-cmdecho undo-open pC pDir
                      dx dy dlen u v totalL wid cutW
                      hc hL r nU east-verts west-verts sds-undo-doc)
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

  (setq pC (getpoint "\nSpecify refuge island center point: "))
  (if pC (setq pDir (getpoint pC "\nSpecify street axis direction point: ")))

  (if (and pC pDir)
    (progn
      (setq pC (sds:refu-pt2d (trans pC 1 0))
            pDir (sds:refu-pt2d (trans pDir 1 0))
            dx (- (car pDir) (car pC))
            dy (- (cadr pDir) (cadr pC))
            dlen (sqrt (+ (* dx dx) (* dy dy)))
      )
      (if (<= dlen 1e-6)
        (princ "\nCenter and direction points must not coincide.")
        (progn
          (setq u (list (/ dx dlen) (/ dy dlen))
                v (list (- (cadr u)) (car u))
                totalL (getreal "\nTotal island length <36.0>: ")
          )
          (if (null totalL) (setq totalL 36.0))
          (setq wid (getreal "\nIsland width <6.0>: "))
          (if (null wid) (setq wid 6.0))
          (setq cutW (getreal "\nCut-through passage width <8.0>: "))
          (if (null cutW) (setq cutW 8.0))
          (cond
            ((or (<= totalL 0.0) (<= wid 0.0) (<= cutW 0.0))
             (princ "\nIsland length, width, and cut-through width must be positive.")
            )
            ((<= totalL (+ cutW wid 1e-6))
             (princ "\nTotal island length must exceed cut-through width plus island width.")
            )
            (T
             (setq hc (* 0.5 cutW)
                   hL (* 0.5 totalL)
                   r (* 0.5 wid)
                   nU (- hL r)
                   ;; Right-handed (u, v) CCW traversal so both +1.0 bulges arc outward:
                   ;; East nose: (nU,-r) -> (nU,+r) CCW sweeps through (+hL, 0)
                   east-verts (list
                                (list (sds:refu-uv pC u v hc (- r)) 0.0)
                                (list (sds:refu-uv pC u v nU (- r)) 1.0)
                                (list (sds:refu-uv pC u v nU r) 0.0)
                                (list (sds:refu-uv pC u v hc r) 0.0)
                              )
                   ;; West nose: (-nU,+r) -> (-nU,-r) CCW sweeps through (-hL, 0)
                   west-verts (list
                                (list (sds:refu-uv pC u v (- hc) r) 0.0)
                                (list (sds:refu-uv pC u v (- nU) r) 1.0)
                                (list (sds:refu-uv pC u v (- nU) (- r)) 0.0)
                                (list (sds:refu-uv pC u v (- hc) (- r)) 0.0)
                              )
             )
             (setvar "CMDECHO" 0)
             (vla-StartUndoMark sds-undo-doc)
             (setq undo-open T)
             (sds:refu-make-half east-verts)
             (sds:refu-make-half west-verts)
             (if undo-open
               (progn
                 (setq undo-open nil)
                 (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
               )
             )
             (princ "\nCreated pedestrian refuge island with cut-through.")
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
