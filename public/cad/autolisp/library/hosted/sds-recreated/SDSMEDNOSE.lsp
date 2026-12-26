;;; SDSMEDNOSE.lsp — Draw rounded raised or painted median nose between two parallel edges
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:mdnose-uv (orig u v su sv)
  (list
    (+ (car orig) (* (car u) su) (* (car v) sv))
    (+ (cadr orig) (* (cadr u) su) (* (cadr v) sv))
  )
)

(defun sds:mdnose-make-bullnose (pt0 pt1 pt2 pt3 bulge)
  (entmakex
    (list
      '(0 . "LWPOLYLINE")
      '(100 . "AcDbEntity")
      (cons 8 (getvar "CLAYER"))
      '(100 . "AcDbPolyline")
      '(90 . 4)
      '(70 . 1)
      (list 10 (car pt0) (cadr pt0))
      '(42 . 0.0)
      (list 10 (car pt1) (cadr pt1))
      (cons 42 bulge)
      (list 10 (car pt2) (cadr pt2))
      '(42 . 0.0)
      (list 10 (car pt3) (cadr pt3))
      '(42 . 0.0)
    )
  )
)

(defun C:SDSMEDNOSE (/ *error* old-cmdecho undo-open p1u p2u p1 p2 dx dy len
                       width tmp wAbs rad u vLeft bulge pt0 pt1 pt2 pt3 sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-open
      (progn
        (setq undo-open nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and msg
             (not (wcmatch (strcase msg) "*BREAK,*CANCEL*,*EXIT*"))
             (not (= msg "Function cancelled"))
             (not (= msg "quit / exit abort")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        undo-open nil
  )
  (setvar "CMDECHO" 0)

  (setq p1u (getpoint "\nEdge 1 start point: "))
  (if p1u (setq p2u (getpoint p1u "\nEdge 1 nose-end point: ")))

  (cond
    ((or (null p1u) (null p2u))
     (princ "\nEdge start and nose-end points are required.")
    )
    (T
     (setq p1 (trans p1u 1 0)
           p2 (trans p2u 1 0)
           dx (- (car p2) (car p1))
           dy (- (cadr p2) (cadr p1))
           len (sqrt (+ (* dx dx) (* dy dy)))
           tmp (getreal "\nSigned median width (+Left/-Right) <6.0>: ")
           width (if tmp tmp 6.0)
           wAbs (abs width)
           rad (* 0.5 wAbs)
     )
     (cond
       ((<= wAbs 1e-9)
        (princ "\nMedian width must be non-zero.")
       )
       ((<= len (+ rad 1e-6))
        (princ "\nMedian length must be strictly greater than half the median width.")
       )
       (T
        (setq u (list (/ dx len) (/ dy len))
              vLeft (list (/ (- dy) len) (/ dx len))
              bulge (if (> width 0.0) 1.0 -1.0)
              pt0 (sds:mdnose-uv p1 u vLeft 0.0 0.0)
              pt1 (sds:mdnose-uv p1 u vLeft (- len rad) 0.0)
              pt2 (sds:mdnose-uv p1 u vLeft (- len rad) width)
              pt3 (sds:mdnose-uv p1 u vLeft 0.0 width)
        )
        (vla-StartUndoMark sds-undo-doc)
        (setq undo-open T)

        (sds:mdnose-make-bullnose pt0 pt1 pt2 pt3 bulge)

        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-open nil)
        (princ (strcat "\nCreated rounded median nose (width " (rtos wAbs 2 2)
                       ", radius " (rtos rad 2 2) ")."))
       )
     )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
