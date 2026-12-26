;;; SDSHUMP.lsp — Draw speed hump / speed table MUTCD chevron triangle pavement markings
;;; Reference: MUTCD 11th Ed. (2023) §3B.29 (Speed Hump and Speed Table Markings)
;;; Note: Default dimensions are starting values only — governing agency standards apply.
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:hump-uv (orig u v su sv)
  (list
    (+ (car orig) (* (car u) su) (* (car v) sv))
    (+ (cadr orig) (* (cadr u) su) (* (cadr v) sv))
  )
)

(defun sds:hump-make-line (pa pb)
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

(defun sds:hump-make-tri (pa pb pc)
  (entmakex
    (list
      '(0 . "LWPOLYLINE")
      '(100 . "AcDbEntity")
      (cons 8 (getvar "CLAYER"))
      '(100 . "AcDbPolyline")
      '(90 . 3)
      '(70 . 1)
      (list 10 (car pa) (cadr pa))
      (list 10 (car pb) (cadr pb))
      (list 10 (car pc) (cadr pc))
    )
  )
)

(defun C:SDSHUMP (/ *error* old-cmdecho undo-open p1u p2u pDirU p1 p2 pDir
                    dx dy laneW u v vx vy humpL nRaw tmp nChev
                    cellW baseW halfB triH i uC pa pb pc sds-undo-doc)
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

  (setq p1u (getpoint "\nLane left edge point: "))
  (if p1u
    (progn
      (setq p1 (trans p1u 1 0)
            p2u (getpoint p1u "\nLane right edge point: ")
      )
      (if p2u
        (progn
          (setq p2 (trans p2u 1 0)
                pDirU (getpoint p1u "\nApproach direction point: ")
          )
          (if pDirU (setq pDir (trans pDirU 1 0)))
        )
      )
    )
  )

  (cond
    ((or (null p1) (null p2) (null pDir))
     (princ "\nThree orientation points are required.")
    )
    (T
     (setq dx (- (car p2) (car p1))
           dy (- (cadr p2) (cadr p1))
           laneW (sqrt (+ (* dx dx) (* dy dy)))
     )
     (if (<= laneW 1e-6)
       (princ "\nLane edge points cannot be coincident.")
       (progn
         (setq tmp (getreal "\nSpeed hump length <12.0>: ")
               humpL (if tmp tmp 12.0)
               tmp (getreal "\nChevron count <3>: ")
               nRaw (if tmp tmp 3.0)
         )
         (cond
           ((<= humpL 0.0)
            (princ "\nHump length must be positive.")
           )
           ((< nRaw 1.0)
            (princ "\nChevron count must be at least 1.")
           )
           (T
            (setq nChev (max 1 (fix (+ nRaw 1e-6)))
                  u (list (/ dx laneW) (/ dy laneW))
                  v (list (/ (- dy) laneW) (/ dx laneW))
                  vx (- (car pDir) (car p1))
                  vy (- (cadr pDir) (cadr p1))
            )
            (if (< (+ (* vx (car v)) (* vy (cadr v))) 0.0)
              (setq v (list (- (car v)) (- (cadr v))))
            )
            (setq cellW (/ laneW (float nChev))
                  baseW (/ laneW (* (float nChev) 1.5))
                  halfB (* 0.5 baseW)
                  triH (* humpL 0.5)
            )

            (vla-StartUndoMark sds-undo-doc)
            (setq undo-open T)

            ;; Front and back hump edge lines
            (sds:hump-make-line
              (sds:hump-uv p1 u v 0.0 0.0)
              (sds:hump-uv p1 u v laneW 0.0)
            )
            (sds:hump-make-line
              (sds:hump-uv p1 u v 0.0 humpL)
              (sds:hump-uv p1 u v laneW humpL)
            )

            ;; Evenly centered chevron triangles on approaching half pointing toward v = humpL
            (setq i 0)
            (while (< i nChev)
              (setq uC (* (+ (float i) 0.5) cellW)
                    pa (sds:hump-uv p1 u v (- uC halfB) 0.0)
                    pb (sds:hump-uv p1 u v (+ uC halfB) 0.0)
                    pc (sds:hump-uv p1 u v uC triH)
              )
              (sds:hump-make-tri pa pb pc)
              (setq i (1+ i))
            )

            (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
            (setq undo-open nil)
            (princ (strcat "\nCreated speed hump marking with " (itoa nChev) " chevron(s)."))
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
