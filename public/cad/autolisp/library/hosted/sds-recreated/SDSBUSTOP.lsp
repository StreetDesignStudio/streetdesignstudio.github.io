;;; SDSBUSTOP.lsp — Lay out bus stop curb zone with entry/exit tapers and boarding box
;;; Note: Default dimensions are starting values only — governing local agency / DOT standards apply.
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:bustop-uv (orig u v su sv)
  (list
    (+ (car orig) (* (car u) su) (* (car v) sv))
    (+ (cadr orig) (* (cadr u) su) (* (cadr v) sv))
  )
)

(defun sds:bustop-readable-ang (u / ang)
  (setq ang (atan (cadr u) (car u)))
  (if (< ang 0.0) (setq ang (+ ang (* 2.0 pi))))
  (if (and (> ang (* 0.5 pi)) (<= ang (* 1.5 pi)))
    (setq ang (- ang pi))
  )
  (if (< ang 0.0) (setq ang (+ ang (* 2.0 pi))))
  ang
)

(defun sds:bustop-textsize (/ ts)
  (setq ts (getvar "TEXTSIZE"))
  (if (and (numberp ts) (> ts 0.0)) (float ts) 2.0)
)

(defun sds:bustop-make-pline (pts)
  (if (>= (length pts) 2)
    (entmakex
      (append
        (list
          '(0 . "LWPOLYLINE")
          '(100 . "AcDbEntity")
          (cons 8 (getvar "CLAYER"))
          '(100 . "AcDbPolyline")
          (cons 90 (length pts))
          '(70 . 0)
        )
        (mapcar (function (lambda (p) (list 10 (car p) (cadr p)))) pts)
      )
    )
  )
)

(defun sds:bustop-make-text (pt txt hgt rot)
  (entmakex
    (list
      '(0 . "TEXT")
      '(100 . "AcDbEntity")
      (cons 8 (getvar "CLAYER"))
      '(100 . "AcDbText")
      (list 10 (car pt) (cadr pt) 0.0)
      (cons 40 hgt)
      (cons 1 txt)
      (cons 50 rot)
      '(72 . 1)
      (list 11 (car pt) (cadr pt) 0.0)
      '(100 . "AcDbText")
      '(73 . 2)
    )
  )
)

(defun C:SDSBUSTOP (/ *error* old-cmdecho undo-open p1u p2u pSideU p1 p2 pSide
                      dx dy len u v sx sy entryL boardL exitL bayW tmp
                      pts lblPt txtHgt txtRot sds-undo-doc)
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

  (setq p1u (getpoint "\nCurb start point: "))
  (if p1u
    (progn
      (setq p1 (trans p1u 1 0)
            p2u (getpoint p1u "\nCurb direction point: ")
      )
      (if p2u
        (progn
          (setq p2 (trans p2u 1 0)
                pSideU (getpoint p1u "\nOffset side point: ")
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
       (princ "\nCurb start and direction points cannot be coincident.")
       (progn
         (setq tmp (getreal "\nEntry taper length <30.0>: ")
               entryL (if tmp tmp 30.0)
               tmp (getreal "\nBoarding length <50.0>: ")
               boardL (if tmp tmp 50.0)
               tmp (getreal "\nExit taper length <20.0>: ")
               exitL (if tmp tmp 20.0)
               tmp (getreal "\nBay width <10.0>: ")
               bayW (if tmp tmp 10.0)
         )
         (if (or (<= entryL 0.0) (<= boardL 0.0) (<= exitL 0.0) (<= bayW 0.0))
           (princ "\nAll bus stop dimensions must be positive.")
           (progn
             (setq u (list (/ dx len) (/ dy len))
                   v (list (/ (- dy) len) (/ dx len))
                   sx (- (car pSide) (car p1))
                   sy (- (cadr pSide) (cadr p1))
             )
             (if (< (+ (* sx (car v)) (* sy (cadr v))) 0.0)
               (setq v (list (- (car v)) (- (cadr v))))
             )
             (setq pts
               (list
                 (sds:bustop-uv p1 u v 0.0 0.0)
                 (sds:bustop-uv p1 u v entryL bayW)
                 (sds:bustop-uv p1 u v (+ entryL boardL) bayW)
                 (sds:bustop-uv p1 u v (+ entryL boardL exitL) 0.0)
               )
             )
             (setq lblPt (sds:bustop-uv p1 u v (+ entryL (* 0.5 boardL)) (* 0.5 bayW))
                   txtHgt (sds:bustop-textsize)
                   txtRot (sds:bustop-readable-ang u)
             )

             (vla-StartUndoMark sds-undo-doc)
             (setq undo-open T)

             (sds:bustop-make-pline pts)
             (sds:bustop-make-text lblPt "BUS STOP" txtHgt txtRot)

             (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
             (setq undo-open nil)
             (princ "\nCreated bus stop curb zone with BUS STOP label (default dimensions are starting values only - governing local agency / DOT standards apply).")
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
