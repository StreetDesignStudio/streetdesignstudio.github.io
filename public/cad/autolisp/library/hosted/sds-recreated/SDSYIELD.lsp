; Street Design Studio — Original AutoLISP Utility
; Spec ID   : SDS-R066
; Command   : C:SDSYIELD
; Title     : Draw MUTCD yield line ('shark's teeth' isosceles triangles)
; Reference : MUTCD 11th Ed. (2023) §3B.19 (Yield Lines)
; Note      : Default dimensions are starting values only — governing agency standards apply.
; Usage     : Run SDSYIELD, pick start point, end point, approach side point,
;             and enter triangle base width and height.
(vl-load-com)

(defun sds:yield-layer-locked-p (lay / tbl flg)
  (and lay
       (= (type lay) 'STR)
       (setq tbl (tblsearch "LAYER" lay))
       (setq flg (cdr (assoc 70 tbl)))
       (= 4 (logand 4 flg))
  )
)

(defun sds:yield-make-lwpoly (pts closed lay width / hdr verts p)
  (setq hdr
    (list
      '(0 . "LWPOLYLINE")
      '(100 . "AcDbEntity")
      (cons 8 lay)
      '(100 . "AcDbPolyline")
      (cons 90 (length pts))
      (cons 70 (if closed 1 0))
    )
  )
  (if (and width (> width 0.0))
    (setq hdr (append hdr (list (cons 43 (float width)))))
  )
  (setq verts nil)
  (foreach p pts
    (setq verts (cons (list 10 (float (car p)) (float (cadr p))) verts))
    (if (and width (> width 0.0))
      (setq verts
        (cons (cons 41 (float width))
          (cons (cons 40 (float width)) verts)
        )
      )
    )
  )
  (entmakex (append hdr (reverse verts)))
)

(defun c:SDSYIELD (/ *error* old-cmdecho undo-flag
                     p1u p2u pSideU p1w p2w pSideW
                     x1 y1 x2 y2 sx sy dx dy span
                     baseW triH ux uy vx vy sideDot
                     gap pitch n totalUsed startOff i s b1 b2 apex lay sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and msg
             (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        undo-flag   nil)
  (setvar "CMDECHO" 0)

  (setq p1u (getpoint "\nSelect yield line start point: "))
  (if (null p1u)
    (princ "\nNo start point selected.")
    (progn
      (setq p1w (trans p1u 1 0)
            p2u (getpoint p1u "\nSelect yield line end point: "))
      (if (null p2u)
        (princ "\nNo end point selected.")
        (progn
          (setq p2w (trans p2u 1 0)
                pSideU (getpoint "\nPick point on approach side (direction tips point): "))
          (if (null pSideU)
            (princ "\nNo approach side point selected.")
            (progn
              (setq pSideW (trans pSideU 1 0)
                    baseW (getreal "\nTriangle base width <2.0>: "))
              (if (null baseW) (setq baseW 2.0))
              (setq triH (getreal "\nTriangle height <3.0>: "))
              (if (null triH) (setq triH 3.0))

              (setq x1 (float (car p1w))
                    y1 (float (cadr p1w))
                    x2 (float (car p2w))
                    y2 (float (cadr p2w))
                    sx (float (car pSideW))
                    sy (float (cadr pSideW))
                    dx (- x2 x1)
                    dy (- y2 y1)
                    span (sqrt (+ (* dx dx) (* dy dy)))
                    lay (getvar "CLAYER"))

              (cond
                ((<= span 1e-6)
                 (princ "\nStart and end points are coincident.")
                )
                ((<= baseW 0.0)
                 (princ "\nTriangle base width must be greater than 0.")
                )
                ((<= triH 0.0)
                 (princ "\nTriangle height must be greater than 0.")
                )
                ((< span (- (float baseW) 1e-6))
                 (princ "\nYield line span is shorter than a single triangle base.")
                )
                ((sds:yield-layer-locked-p lay)
                 (princ (strcat "\nCurrent layer \"" lay "\" is locked. Unlock or switch layers first."))
                )
                (T
                 (setq ux (/ dx span)
                       uy (/ dy span)
                       vx (- uy)
                       vy ux
                       sideDot (+ (* (- sx x1) vx) (* (- sy y1) vy)))
                 (if (< sideDot 0.0)
                   (setq vx (- vx)
                         vy (- vy))
                 )
                 (setq gap (/ (float baseW) 2.0)
                       pitch (+ (float baseW) gap)
                       n (fix (/ (+ span gap 1e-6) pitch)))
                 (if (< n 1)
                   (princ "\nSpan cannot fit any yield triangles.")
                   (progn
                     (setq totalUsed (+ (* (float n) (float baseW))
                                        (* (float (1- n)) gap))
                           startOff (/ (- span totalUsed) 2.0))
                     (vla-StartUndoMark sds-undo-doc)
                     (setq undo-flag T
                           i 0)
                     (while (< i n)
                       (setq s (+ startOff (* (float i) pitch))
                             b1 (list (+ x1 (* s ux))
                                      (+ y1 (* s uy)))
                             b2 (list (+ x1 (* (+ s (float baseW)) ux))
                                      (+ y1 (* (+ s (float baseW)) uy)))
                             apex (list (+ x1 (* (+ s (/ (float baseW) 2.0)) ux) (* (float triH) vx))
                                        (+ y1 (* (+ s (/ (float baseW) 2.0)) uy) (* (float triH) vy))))
                       (sds:yield-make-lwpoly (list b1 b2 apex) T lay nil)
                       (setq i (1+ i))
                     )
                     (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                     (setq undo-flag nil)
                     (princ (strcat "\nDrew " (itoa n) " MUTCD yield triangle(s)."))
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

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
