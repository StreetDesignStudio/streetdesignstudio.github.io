; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R068
; Command : C:SDSBIKEBUF
; Title   : Draw buffered bike lane pair with 45-degree diagonal buffer bars
; Usage   : Run SDSBIKEBUF, pick baseline start, end, offset side point,
;           then enter inner offset, buffer width, and diagonal bar spacing.
(vl-load-com)

(defun sds:bikebuf-layer-locked-p (lay / tbl flg)
  (and lay
       (= (type lay) 'STR)
       (setq tbl (tblsearch "LAYER" lay))
       (setq flg (cdr (assoc 70 tbl)))
       (= 4 (logand 4 flg))
  )
)

(defun sds:bikebuf-make-line (p1 p2 lay)
  (entmakex
    (list
      '(0 . "LINE")
      '(100 . "AcDbEntity")
      (cons 8 lay)
      '(100 . "AcDbLine")
      (list 10 (float (car p1)) (float (cadr p1)) 0.0)
      (list 11 (float (car p2)) (float (cadr p2)) 0.0)
    )
  )
)

(defun c:SDSBIKEBUF (/ *error* old-cmdecho undo-flag
                       p1u p2u pSideU p1w p2w pSideW
                       x1 y1 x2 y2 sx sy dx dy span
                       innerOff bufW barSpc outerOff ux uy vx vy sideDot
                       pIn1 pIn2 pOut1 pOut2 k xPos xUse b1 b2 maxX cnt lay sds-undo-doc)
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

  (setq p1u (getpoint "\nSelect baseline start point: "))
  (if (null p1u)
    (princ "\nNo start point selected.")
    (progn
      (setq p2u (getpoint p1u "\nSelect baseline end point: "))
      (if (null p2u)
        (princ "\nNo end point selected.")
        (progn
          (setq pSideU (getpoint "\nPick point on buffer offset side: "))
          (if (null pSideU)
            (princ "\nNo offset side point selected.")
            (progn
              (setq innerOff (getreal "\nInner buffer offset >= 0 <5.0>: "))
              (if (null innerOff) (setq innerOff 5.0))
              (setq bufW (getreal "\nBuffer width > 0 <3.0>: "))
              (if (null bufW) (setq bufW 3.0))
              (setq barSpc (getreal "\nDiagonal bar spacing > 0 <10.0>: "))
              (if (null barSpc) (setq barSpc 10.0))

              (setq p1w (trans p1u 1 0)
                    p2w (trans p2u 1 0)
                    pSideW (trans pSideU 1 0)
                    x1 (float (car p1w))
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
                 (princ "\nBaseline start and end points are coincident.")
                )
                ((< innerOff 0.0)
                 (princ "\nInner offset must be >= 0.")
                )
                ((<= bufW 0.0)
                 (princ "\nBuffer width must be greater than 0.")
                )
                ((<= barSpc 0.0)
                 (princ "\nBar spacing must be greater than 0.")
                )
                ((<= span (+ (float bufW) 1e-6))
                 (princ "\nBaseline length must exceed buffer width.")
                )
                ((sds:bikebuf-layer-locked-p lay)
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
                 (setq innerOff (float innerOff)
                       bufW (float bufW)
                       barSpc (float barSpc)
                       outerOff (+ innerOff bufW)
                       maxX (- span bufW)
                       pIn1 (list (+ x1 (* innerOff vx))
                                  (+ y1 (* innerOff vy))
                                  0.0)
                       pIn2 (list (+ x1 (* span ux) (* innerOff vx))
                                  (+ y1 (* span uy) (* innerOff vy))
                                  0.0)
                       pOut1 (list (+ x1 (* outerOff vx))
                                   (+ y1 (* outerOff vy))
                                   0.0)
                       pOut2 (list (+ x1 (* span ux) (* outerOff vx))
                                   (+ y1 (* span uy) (* outerOff vy))
                                   0.0))

                 (vla-StartUndoMark sds-undo-doc)
                 (setq undo-flag T)
                 (sds:bikebuf-make-line pIn1 pIn2 lay)
                 (sds:bikebuf-make-line pOut1 pOut2 lay)

                 (setq k 0
                       cnt 0)
                 (while (<= (setq xPos (* (float k) barSpc)) (+ maxX 1e-6))
                   (setq xUse (if (> xPos maxX) maxX xPos)
                         b1 (list (+ x1 (* xUse ux) (* innerOff vx))
                                  (+ y1 (* xUse uy) (* innerOff vy))
                                  0.0)
                         b2 (list (+ x1 (* (+ xUse bufW) ux) (* outerOff vx))
                                  (+ y1 (* (+ xUse bufW) uy) (* outerOff vy))
                                  0.0))
                   (sds:bikebuf-make-line b1 b2 lay)
                   (setq cnt (1+ cnt)
                         k (1+ k))
                 )

                 (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                 (setq undo-flag nil)
                 (princ (strcat "\nDrew buffered bike lane pair with " (itoa cnt)
                                " diagonal 45-deg buffer bar(s)."))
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
