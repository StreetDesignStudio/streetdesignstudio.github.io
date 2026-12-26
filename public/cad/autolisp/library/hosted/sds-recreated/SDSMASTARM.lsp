;;; SDSMASTARM.lsp — Draw signal pole and mast-arm schematic with mounted head ticks
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:marm-pt2d (p)
  (list (float (car p)) (float (cadr p)))
)

(defun sds:marm-uv (org u v x y)
  (list (+ (car org) (* (car u) x) (* (car v) y))
        (+ (cadr org) (* (cadr u) x) (* (cadr v) y))
  )
)

(defun sds:marm-make-line (p1 p2)
  (entmakex
    (list (cons 0 "LINE")
          (cons 100 "AcDbEntity")
          (cons 100 "AcDbLine")
          (list 10 (car p1) (cadr p1) 0.0)
          (list 11 (car p2) (cadr p2) 0.0)
    )
  )
)

(defun sds:marm-make-circle (pt rad)
  (entmakex
    (list (cons 0 "CIRCLE")
          (cons 100 "AcDbEntity")
          (cons 100 "AcDbCircle")
          (list 10 (car pt) (cadr pt) 0.0)
          (cons 40 (float rad))
    )
  )
)

(defun C:SDSMASTARM (/ *error* old-cmdecho undo-open pC pDir dx dy dlen u v
                       armLen headCnt dStart dEnd i d hp sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq old-cmdecho (getvar "CMDECHO")
        undo-open nil
  )
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-open
      (progn
        (setq undo-open nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*,*BREAK*"))
        )
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq pC (getpoint "\nSpecify signal pole base center point: "))
  (if pC (setq pDir (getpoint pC "\nSpecify mast-arm direction point: ")))

  (if (and pC pDir)
    (progn
      (setq pC (sds:marm-pt2d (trans pC 1 0))
            pDir (sds:marm-pt2d (trans pDir 1 0))
            dx (- (car pDir) (car pC))
            dy (- (cadr pDir) (cadr pC))
            dlen (sqrt (+ (* dx dx) (* dy dy)))
      )
      (if (<= dlen 1e-6)
        (princ "\nPole center and arm direction points must not coincide.")
        (progn
          (setq u (list (/ dx dlen) (/ dy dlen))
                v (list (- (cadr u)) (car u))
                armLen (getreal "\nMast-arm length <35.0>: ")
          )
          (if (null armLen) (setq armLen 35.0))
          (setq headCnt (getint "\nSignal head count <3>: "))
          (if (null headCnt) (setq headCnt 3))
          (cond
            ((<= armLen 0.0)
             (princ "\nMast-arm length must be positive.")
            )
            ((< headCnt 1)
             (princ "\nSignal head count must be at least 1.")
            )
            (T
             (setvar "CMDECHO" 0)
             (vla-StartUndoMark sds-undo-doc)
             (setq undo-open T)
             ;; 1. Pole base circle (radius 1.5)
             (sds:marm-make-circle pC 1.5)
             ;; 2. Mast-arm line
             (sds:marm-make-line pC (sds:marm-uv pC u v armLen 0.0))
             ;; 3. Signal head ticks and head circles
             (if (= headCnt 1)
               (progn
                 (setq d (* 0.85 armLen)
                       hp (sds:marm-uv pC u v d 0.0)
                 )
                 (sds:marm-make-line
                   (sds:marm-uv pC u v d -1.5)
                   (sds:marm-uv pC u v d 1.5)
                 )
                 (sds:marm-make-circle hp 0.6)
               )
               (progn
                 (setq dStart (* 0.35 armLen)
                       dEnd (* 0.95 armLen)
                       i 0
                 )
                 (while (< i headCnt)
                   (setq d (+ dStart (* (/ (float i) (float (1- headCnt))) (- dEnd dStart)))
                         hp (sds:marm-uv pC u v d 0.0)
                   )
                   (sds:marm-make-line
                     (sds:marm-uv pC u v d -1.5)
                     (sds:marm-uv pC u v d 1.5)
                   )
                   (sds:marm-make-circle hp 0.6)
                   (setq i (1+ i))
                 )
               )
             )
             (if undo-open
               (progn
                 (setq undo-open nil)
                 (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
               )
             )
             (princ (strcat "\nCreated signal pole and mast-arm with "
                            (itoa headCnt)
                            " mounted head(s)."
                    )
             )
            )
          )
        )
      )
    )
    (princ "\nPoints incomplete; command cancelled.")
  )
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
