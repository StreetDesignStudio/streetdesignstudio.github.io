;;; SDSADAPARK.lsp — Draw ADA accessible parking stall with diagonally hatched access aisle
;;; Reference: 2010 ADA Standards §§502.2, 502.3.1 (min 11 ft van stall + 5 ft aisle, or 8 ft + 8 ft)
;;; Note: Default dimensions are starting values only — governing agency standards apply.
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:adaprk-uv (orig u v su sv)
  (list
    (+ (car orig) (* (car u) su) (* (car v) sv))
    (+ (cadr orig) (* (cadr u) su) (* (cadr v) sv))
  )
)

(defun sds:adaprk-make-rect (orig u v u0 u1 v0 v1 / pts)
  (setq pts
    (list
      (sds:adaprk-uv orig u v u0 v0)
      (sds:adaprk-uv orig u v u1 v0)
      (sds:adaprk-uv orig u v u1 v1)
      (sds:adaprk-uv orig u v u0 v1)
    )
  )
  (entmakex
    (append
      (list
        '(0 . "LWPOLYLINE")
        '(100 . "AcDbEntity")
        (cons 8 (getvar "CLAYER"))
        '(100 . "AcDbPolyline")
        '(90 . 4)
        '(70 . 1)
      )
      (mapcar (function (lambda (p) (list 10 (car p) (cadr p)))) pts)
    )
  )
)

(defun sds:adaprk-make-line (pa pb)
  (entmakex
    (list
      '(0 . "LINE")
      '(100 . "AcDbEntity")
      (cons 8 (getvar "CLAYER"))
      '(100 . "AcDbLine")
      (list 10 (car pa) (cadr pa) 0.0)
      (list 11 (car pb) (cadr pb) 0.0)
    )
  )
)

(defun C:SDSADAPARK (/ *error* old-cmdecho undo-open p1u p2u pSideU p1 p2 pSide
                       dx dy len u v sx sy stallW aisleW depth tmp
                       step c x0 x1 y0 y1 pa pb hatchCount sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-open
      (progn
        (setq undo-open nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*"))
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

  (setq p1u (getpoint "\nCurb corner point: "))
  (if p1u
    (progn
      (setq p1 (trans p1u 1 0)
            p2u (getpoint p1u "\nCurb direction point: ")
      )
      (if p2u
        (progn
          (setq p2 (trans p2u 1 0)
                pSideU (getpoint p1u "\nStall/street side point: ")
          )
          (if pSideU (setq pSide (trans pSideU 1 0)))
        )
      )
    )
  )

  (cond
    ((or (null p1) (null p2) (null pSide))
     (princ "\nThree orientation points are required.")
    )
    (T
     (setq dx (- (car p2) (car p1))
           dy (- (cadr p2) (cadr p1))
           len (sqrt (+ (* dx dx) (* dy dy)))
     )
     (if (<= len 1e-6)
       (princ "\nCurb corner and direction points cannot be coincident.")
       (progn
         (setq tmp (getreal "\nStall width <11.0>: ")
               stallW (if tmp tmp 11.0)
               tmp (getreal "\nAccess aisle width <5.0>: ")
               aisleW (if tmp tmp 5.0)
               tmp (getreal "\nStall depth <18.0>: ")
               depth (if tmp tmp 18.0)
         )
         (if (or (<= stallW 0.0) (<= aisleW 0.0) (<= depth 0.0))
           (princ "\nStall width, access aisle width, and depth must all be positive.")
           (progn
             (setq u (list (/ dx len) (/ dy len))
                   v (list (/ (- dy) len) (/ dx len))
                   sx (- (car pSide) (car p1))
                   sy (- (cadr pSide) (cadr p1))
             )
             (if (< (+ (* sx (car v)) (* sy (cadr v))) 0.0)
               (setq v (list (- (car v)) (- (cadr v))))
             )

             (vla-StartUndoMark sds-undo-doc)
             (setq undo-open T)

             ;; Stall outline [0, stallW] x [0, depth]
             (sds:adaprk-make-rect p1 u v 0.0 stallW 0.0 depth)
             ;; Access aisle outline [stallW, stallW + aisleW] x [0, depth]
             (sds:adaprk-make-rect p1 u v stallW (+ stallW aisleW) 0.0 depth)

             ;; 45-degree diagonal hatching spaced at 3.0 along v, clipped analytically
             (setq step 3.0
                   c (* (- step) (float (fix (/ aisleW step))))
                   hatchCount 0
             )
             (while (< c depth)
               (setq x0 (max 0.0 (- c))
                     x1 (min aisleW (- depth c))
               )
               (if (> (- x1 x0) 1e-6)
                 (progn
                   (setq y0 (+ x0 c)
                         y1 (+ x1 c)
                         pa (sds:adaprk-uv p1 u v (+ stallW x0) y0)
                         pb (sds:adaprk-uv p1 u v (+ stallW x1) y1)
                   )
                   (if (sds:adaprk-make-line pa pb)
                     (setq hatchCount (1+ hatchCount))
                   )
                 )
               )
               (setq c (+ c step))
             )

             (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
             (setq undo-open nil)
             (princ (strcat "\nCreated ADA parking stall and hatched access aisle ("
                            (itoa hatchCount) " diagonal lines)."))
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
