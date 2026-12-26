; Street Design Studio — Original AutoLISP Utility
; Spec ID   : SDS-R064
; Command   : C:SDSXWALK
; Title     : Draw continental crosswalk bars centered across an approach
; Reference : MUTCD 11th Ed. (2023) Ch. 3C (Crosswalk Markings)
; Note      : Default dimensions are starting values only — governing agency standards apply.
; Usage     : Run SDSXWALK, pick start and end curb points, then enter
;             crosswalk width, bar width, and gap width.
(vl-load-com)

(defun sds:xwalk-layer-locked-p (lay / tbl flg)
  (and lay
       (= (type lay) 'STR)
       (setq tbl (tblsearch "LAYER" lay))
       (setq flg (cdr (assoc 70 tbl)))
       (= 4 (logand 4 flg))
  )
)

(defun sds:xwalk-make-lwpoly (pts closed lay width / hdr verts p)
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

(defun c:SDSXWALK (/ *error* old-cmdecho undo-flag
                     p1u p2u p1w p2w x1 y1 x2 y2 dx dy span
                     cwW barW gapW ux uy vx vy pitch n totalUsed
                     startOff halfW i s e c1 c2 c3 c4 lay sds-undo-doc)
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

  (setq p1u (getpoint "\nSelect start curb point: "))
  (if (null p1u)
    (princ "\nNo start point selected.")
    (progn
      (setq p1w (trans p1u 1 0)
            p2u (getpoint p1u "\nSelect end curb point: "))
      (if (null p2u)
        (princ "\nNo end point selected.")
        (progn
          (setq p2w (trans p2u 1 0)
                cwW (getreal "\nCrosswalk width <10.0>: "))
          (if (null cwW) (setq cwW 10.0))
          (setq barW (getreal "\nBar width <2.0>: "))
          (if (null barW) (setq barW 2.0))
          (setq gapW (getreal "\nGap width <2.0>: "))
          (if (null gapW) (setq gapW 2.0))

          (setq x1 (float (car p1w))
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
            ((<= cwW 0.0)
             (princ "\nCrosswalk width must be greater than 0.")
            )
            ((<= barW 0.0)
             (princ "\nBar width must be greater than 0.")
            )
            ((<= gapW 0.0)
             (princ "\nGap width must be greater than 0.")
            )
            ((< span (- (float barW) 1e-6))
             (princ "\nCrosswalk span is shorter than a single bar width.")
            )
            ((sds:xwalk-layer-locked-p lay)
             (princ (strcat "\nCurrent layer \"" lay "\" is locked. Unlock or switch layers first."))
            )
            (T
             (setq ux (/ dx span)
                   uy (/ dy span)
                   vx (- uy)
                   vy ux
                   pitch (+ (float barW) (float gapW))
                   n (fix (/ (+ span (float gapW) 1e-6) pitch)))
             (if (< n 1)
               (princ "\nSpan cannot fit any crosswalk bars.")
               (progn
                 (setq totalUsed (+ (* (float n) (float barW))
                                    (* (float (1- n)) (float gapW)))
                       startOff (/ (- span totalUsed) 2.0)
                       halfW (/ (float cwW) 2.0))
                 (vla-StartUndoMark sds-undo-doc)
                 (setq undo-flag T
                       i 0)
                 (while (< i n)
                   (setq s (+ startOff (* (float i) pitch))
                         e (+ s (float barW))
                         c1 (list (+ x1 (* s ux) (* (- halfW) vx))
                                  (+ y1 (* s uy) (* (- halfW) vy)))
                         c2 (list (+ x1 (* e ux) (* (- halfW) vx))
                                  (+ y1 (* e uy) (* (- halfW) vy)))
                         c3 (list (+ x1 (* e ux) (* halfW vx))
                                  (+ y1 (* e uy) (* halfW vy)))
                         c4 (list (+ x1 (* s ux) (* halfW vx))
                                  (+ y1 (* s uy) (* halfW vy))))
                   (sds:xwalk-make-lwpoly (list c1 c2 c3 c4) T lay nil)
                   (setq i (1+ i))
                 )
                 (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                 (setq undo-flag nil)
                 (princ (strcat "\nDrew " (itoa n) " continental crosswalk bar(s)."))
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
