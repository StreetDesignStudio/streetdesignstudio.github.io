; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R065
; Command : C:SDSSTOPBAR
; Title   : Draw wide-polyline stop bar across approach lanes
; Usage   : Run SDSSTOPBAR, pick start and end edge points, and enter bar width.
(vl-load-com)

(defun sds:stopbar-layer-locked-p (lay / tbl flg)
  (and lay
       (= (type lay) 'STR)
       (setq tbl (tblsearch "LAYER" lay))
       (setq flg (cdr (assoc 70 tbl)))
       (= 4 (logand 4 flg))
  )
)

(defun sds:stopbar-make-lwpoly (pts closed lay width / hdr verts)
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

(defun c:SDSSTOPBAR (/ *error* old-cmdecho old-dimzin undo-flag
                       p1u p2u p1w p2w x1 y1 x2 y2 dx dy span barW lay sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-dimzin (setvar "DIMZIN" old-dimzin))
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
        old-dimzin  (getvar "DIMZIN")
        undo-flag   nil)
  (setvar "CMDECHO" 0)
  (setvar "DIMZIN" 0)

  (setq p1u (getpoint "\nSelect stop bar start point: "))
  (if (null p1u)
    (princ "\nNo start point selected.")
    (progn
      (setq p2u (getpoint p1u "\nSelect stop bar end point: "))
      (if (null p2u)
        (princ "\nNo end point selected.")
        (progn
          (setq barW (getreal "\nStop bar width <1.5>: "))
          (if (null barW) (setq barW 1.5))

          (setq p1w (trans p1u 1 0)
                p2w (trans p2u 1 0)
                x1 (float (car p1w))
                y1 (float (cadr p1w))
                x2 (float (car p2w))
                y2 (float (cadr p2w))
                dx (- x2 x1)
                dy (- y2 y1)
                span (sqrt (+ (* dx dx) (* dy dy)))
                lay (getvar "CLAYER"))

          (cond
            ((<= span 1e-6)
             (princ "\nStart and end points are coincident.")
            )
            ((<= barW 0.0)
             (princ "\nStop bar width must be greater than 0.")
            )
            ((sds:stopbar-layer-locked-p lay)
             (princ (strcat "\nCurrent layer \"" lay "\" is locked. Unlock or switch layers first."))
            )
            (T
             (vla-StartUndoMark sds-undo-doc)
             (setq undo-flag T)
             (sds:stopbar-make-lwpoly
               (list (list x1 y1) (list x2 y2))
               nil
               lay
               (float barW)
             )
             (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
             (setq undo-flag nil)
             (princ (strcat "\nDrew stop bar: length " (rtos span 2 2)
                            ", width " (rtos (float barW) 2 2) "."))
            )
          )
        )
      )
    )
  )

  (if old-dimzin (setvar "DIMZIN" old-dimzin))
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
