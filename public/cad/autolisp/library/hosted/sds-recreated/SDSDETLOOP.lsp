; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R069
; Command : C:SDSDETLOOP
; Title   : Draw chamfered inductive traffic signal detector loop aligned to lane
; Usage   : Run SDSDETLOOP, pick loop center, lane direction point, then enter
;           loop width, loop length, and corner chamfer.
(vl-load-com)

(defun sds:detloop-layer-locked-p (lay / tbl flg)
  (and lay
       (= (type lay) 'STR)
       (setq tbl (tblsearch "LAYER" lay))
       (setq flg (cdr (assoc 70 tbl)))
       (= 4 (logand 4 flg))
  )
)

(defun sds:detloop-make-lwpoly (pts closed lay width / hdr verts)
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

(defun c:SDSDETLOOP (/ *error* old-cmdecho undo-flag
                       pCu pDirU pCw pDirW cx cy dx dy dlen
                       loopW loopLen chamf maxC ux uy vx vy
                       hl hw localPts worldPts lay sds-undo-doc)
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

  (setq pCu (getpoint "\nSelect detector loop center point: "))
  (if (null pCu)
    (princ "\nNo center point selected.")
    (progn
      (setq pDirU (getpoint pCu "\nSelect lane direction point: "))
      (if (null pDirU)
        (princ "\nNo lane direction point selected.")
        (progn
          (setq loopW (getreal "\nLoop width > 0 <6.0>: "))
          (if (null loopW) (setq loopW 6.0))
          (setq loopLen (getreal "\nLoop length > 0 <20.0>: "))
          (if (null loopLen) (setq loopLen 20.0))
          (setq chamf (getreal "\nCorner chamfer >= 0 <1.5>: "))
          (if (null chamf) (setq chamf 1.5))

          (setq pCw (trans pCu 1 0)
                pDirW (trans pDirU 1 0)
                cx (float (car pCw))
                cy (float (cadr pCw))
                dx (- (float (car pDirW)) cx)
                dy (- (float (cadr pDirW)) cy)
                dlen (sqrt (+ (* dx dx) (* dy dy)))
                lay (getvar "CLAYER"))

          (cond
            ((<= dlen 1e-6)
             (princ "\nLoop center and lane direction points are coincident.")
            )
            ((<= loopW 0.0)
             (princ "\nLoop width must be greater than 0.")
            )
            ((<= loopLen 0.0)
             (princ "\nLoop length must be greater than 0.")
            )
            ((< chamf 0.0)
             (princ "\nCorner chamfer must be >= 0.")
            )
            ((sds:detloop-layer-locked-p lay)
             (princ (strcat "\nCurrent layer \"" lay "\" is locked. Unlock or switch layers first."))
            )
            (T
             (setq ux (/ dx dlen)
                   uy (/ dy dlen)
                   vx (- uy)
                   vy ux
                   loopW (float loopW)
                   loopLen (float loopLen)
                   maxC (/ (min loopW loopLen) 3.0)
                   chamf (min (float chamf) maxC)
                   hl (/ loopLen 2.0)
                   hw (/ loopW 2.0))
             (if (<= chamf 1e-6)
               (setq localPts
                 (list
                   (list hl hw)
                   (list hl (- hw))
                   (list (- hl) (- hw))
                   (list (- hl) hw)
                 )
               )
               (setq localPts
                 (list
                   (list (- hl chamf) hw)
                   (list hl (- hw chamf))
                   (list hl (+ (- hw) chamf))
                   (list (- hl chamf) (- hw))
                   (list (+ (- hl) chamf) (- hw))
                   (list (- hl) (+ (- hw) chamf))
                   (list (- hl) (- hw chamf))
                   (list (+ (- hl) chamf) hw)
                 )
               )
             )
             (setq worldPts
               (mapcar
                 '(lambda (lp)
                    (list (+ cx (* (car lp) ux) (* (cadr lp) vx))
                          (+ cy (* (car lp) uy) (* (cadr lp) vy)))
                  )
                 localPts
               )
             )
             (vla-StartUndoMark sds-undo-doc)
             (setq undo-flag T)
             (sds:detloop-make-lwpoly worldPts T lay nil)
             (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
             (setq undo-flag nil)
             (princ (strcat "\nDrew " (itoa (length worldPts))
                            "-vertex detector loop."))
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
