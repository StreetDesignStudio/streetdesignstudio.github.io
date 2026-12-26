; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R071
; Command : C:SDSPULLBOX
; Title   : Place numbered traffic signal pull box footprint with ID label
; Usage   : Run SDSPULLBOX, pick box center, curb direction point, then enter
;           pull box ID, length, and width.
(vl-load-com)

(defun sds:pullbox-layer-locked-p (lay / tbl flg)
  (and lay
       (= (type lay) 'STR)
       (setq tbl (tblsearch "LAYER" lay))
       (setq flg (cdr (assoc 70 tbl)))
       (= 4 (logand 4 flg))
  )
)

(defun sds:pullbox-readable-angle (ang / two-pi half-pi)
  (setq two-pi (* 2.0 pi)
        half-pi (/ pi 2.0))
  (while (< ang 0.0) (setq ang (+ ang two-pi)))
  (while (>= ang two-pi) (setq ang (- ang two-pi)))
  (if (and (> ang (+ half-pi 1e-6)) (<= ang (+ (* 1.5 pi) 1e-6)))
    (setq ang (- ang pi))
  )
  (while (< ang 0.0) (setq ang (+ ang two-pi)))
  ang
)

(defun sds:pullbox-make-lwpoly (pts closed lay width / hdr verts)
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

(defun sds:pullbox-make-line (p1 p2 lay)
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

(defun sds:pullbox-make-text (pt txt h rot lay)
  (entmakex
    (list
      '(0 . "TEXT")
      '(100 . "AcDbEntity")
      (cons 8 lay)
      '(100 . "AcDbText")
      (list 10 (float (car pt)) (float (cadr pt)) 0.0)
      (cons 40 (float h))
      (cons 1 txt)
      (cons 50 (float rot))
      (cons 7 (getvar "TEXTSTYLE"))
      '(100 . "AcDbText")
    )
  )
)

(defun sds:pullbox-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun c:SDSPULLBOX (/ *error* old-cmdecho undo-flag
                       pCu pDirU pCw pDirW cx cy dx dy dlen
                       boxId boxLen boxWid ux uy vx vy hl hw
                       c1 c2 c3 c4 pLbl rot txtH lay sds-undo-doc)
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

  (setq pCu (getpoint "\nSelect pull box center point: "))
  (if (null pCu)
    (princ "\nNo center point selected.")
    (progn
      (setq pDirU (getpoint pCu "\nSelect curb direction point: "))
      (if (null pDirU)
        (princ "\nNo curb direction point selected.")
        (progn
          (setq boxId (getstring T "\nPull box ID <PB-1>: "))
          (if (or (null boxId) (= boxId "")) (setq boxId "PB-1"))
          (setq boxLen (getreal "\nBox length > 0 <3.0>: "))
          (if (null boxLen) (setq boxLen 3.0))
          (setq boxWid (getreal "\nBox width > 0 <2.0>: "))
          (if (null boxWid) (setq boxWid 2.0))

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
             (princ "\nBox center and curb direction points are coincident.")
            )
            ((<= boxLen 0.0)
             (princ "\nBox length must be greater than 0.")
            )
            ((<= boxWid 0.0)
             (princ "\nBox width must be greater than 0.")
            )
            ((sds:pullbox-layer-locked-p lay)
             (princ (strcat "\nCurrent layer \"" lay "\" is locked. Unlock or switch layers first."))
            )
            (T
             (setq ux (/ dx dlen)
                   uy (/ dy dlen)
                   vx (- uy)
                   vy ux
                   hl (/ (float boxLen) 2.0)
                   hw (/ (float boxWid) 2.0)
                   c1 (list (+ cx (* (- hl) ux) (* (- hw) vx))
                            (+ cy (* (- hl) uy) (* (- hw) vy)))
                   c2 (list (+ cx (* hl ux) (* (- hw) vx))
                            (+ cy (* hl uy) (* (- hw) vy)))
                   c3 (list (+ cx (* hl ux) (* hw vx))
                            (+ cy (* hl uy) (* hw vy)))
                   c4 (list (+ cx (* (- hl) ux) (* hw vx))
                            (+ cy (* (- hl) uy) (* hw vy)))
                   pLbl (list (+ cx (* (+ hw 1.0) vx))
                              (+ cy (* (+ hw 1.0) vy))
                              0.0)
                   rot (sds:pullbox-readable-angle (atan uy ux))
                   txtH (sds:pullbox-textsize))

             (vla-StartUndoMark sds-undo-doc)
             (setq undo-flag T)
             (sds:pullbox-make-lwpoly (list c1 c2 c3 c4) T lay nil)
             (sds:pullbox-make-line c1 c3 lay)
             (sds:pullbox-make-text pLbl boxId txtH rot lay)
             (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
             (setq undo-flag nil)
             (princ (strcat "\nPlaced pull box \"" boxId "\"."))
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
