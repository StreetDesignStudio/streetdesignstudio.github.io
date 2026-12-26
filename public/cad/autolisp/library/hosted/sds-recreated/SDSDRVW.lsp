;;; SDSDRVW.lsp — Draw flared driveway apron geometry along a curb and sidewalk
;;; Note: Default dimensions are starting values only — governing local agency / DOT standards apply.
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:drvw-pt2d (p)
  (list (float (car p)) (float (cadr p)))
)

(defun sds:drvw-uv (org u v x y)
  (list (+ (car org) (* (car u) x) (* (car v) y))
        (+ (cadr org) (* (cadr u) x) (* (cadr v) y))
  )
)

(defun sds:drvw-make-closed-pline (pts / dxf p)
  (setq dxf (list (cons 0 "LWPOLYLINE")
                  (cons 100 "AcDbEntity")
                  (cons 100 "AcDbPolyline")
                  (cons 90 (length pts))
                  (cons 70 1)
            )
  )
  (foreach p pts
    (setq dxf (append dxf (list (list 10 (car p) (cadr p)))))
  )
  (entmakex dxf)
)

(defun sds:drvw-make-line (p1 p2)
  (entmakex
    (list (cons 0 "LINE")
          (cons 100 "AcDbEntity")
          (cons 100 "AcDbLine")
          (list 10 (car p1) (cadr p1) 0.0)
          (list 11 (car p2) (cadr p2) 0.0)
    )
  )
)

(defun C:SDSDRVW (/ *error* old-cmdecho undo-open pCu pDirU pSideU pC pDir pSide
                    dx dy dlen u v dot-side throatW flareW depth
                    hw ow p1 p2 p3 p4 sds-undo-doc)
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

  (setq pCu (getpoint "\nSpecify curb throat center point: "))
  (if pCu
    (progn
      (setq pC (trans pCu 1 0)
            pDirU (getpoint pCu "\nSpecify curb direction point: ")
      )
      (if pDirU
        (progn
          (setq pDir (trans pDirU 1 0)
                pSideU (getpoint pCu "\nPick point on sidewalk side: ")
          )
          (if pSideU (setq pSide (trans pSideU 1 0)))
        )
      )
    )
  )

  (if (and pC pDir pSide)
    (progn
      (setq pC (sds:drvw-pt2d pC)
            pDir (sds:drvw-pt2d pDir)
            pSide (sds:drvw-pt2d pSide)
            dx (- (car pDir) (car pC))
            dy (- (cadr pDir) (cadr pC))
            dlen (sqrt (+ (* dx dx) (* dy dy)))
      )
      (if (<= dlen 1e-6)
        (princ "\nCurb center and direction points must not coincide.")
        (progn
          (setq u (list (/ dx dlen) (/ dy dlen))
                v (list (- (cadr u)) (car u))
                dot-side (+ (* (- (car pSide) (car pC)) (car v))
                            (* (- (cadr pSide) (cadr pC)) (cadr v))
                         )
          )
          (if (<= (abs dot-side) 1e-6)
            (princ "\nSidewalk side point cannot lie on the curb line.")
            (progn
              (if (< dot-side 0.0)
                (setq v (list (- (car v)) (- (cadr v))))
              )
              (setq throatW (getreal "\nDriveway throat width <12.0>: "))
              (if (null throatW) (setq throatW 12.0))
              (setq flareW (getreal "\nFlare width each side <3.0>: "))
              (if (null flareW) (setq flareW 3.0))
              (setq depth (getreal "\nApron depth <6.0>: "))
              (if (null depth) (setq depth 6.0))
              (if (or (<= throatW 0.0) (<= flareW 0.0) (<= depth 0.0))
                (princ "\nThroat width, flare width, and depth must all be positive.")
                (progn
                  (setq hw (* 0.5 throatW)
                        ow (+ hw flareW)
                        p1 (sds:drvw-uv pC u v (- ow) 0.0)
                        p2 (sds:drvw-uv pC u v ow 0.0)
                        p3 (sds:drvw-uv pC u v hw depth)
                        p4 (sds:drvw-uv pC u v (- hw) depth)
                  )
                  (setvar "CMDECHO" 0)
                  (vla-StartUndoMark sds-undo-doc)
                  (setq undo-open T)
                  (sds:drvw-make-closed-pline (list p1 p2 p3 p4))
                  (sds:drvw-make-line (sds:drvw-uv pC u v (- hw) 0.0) p4)
                  (sds:drvw-make-line (sds:drvw-uv pC u v hw 0.0) p3)
                  (if undo-open
                    (progn
                      (setq undo-open nil)
                      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                    )
                  )
                  (princ "\nCreated flared driveway apron geometry (default dimensions are starting values only - governing local agency / DOT standards apply).")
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
