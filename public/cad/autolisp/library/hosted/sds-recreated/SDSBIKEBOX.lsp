;;; SDSBIKEBOX.lsp — Draw intersection green bike box with setback stop bar and approach stem
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:bkbox-uv (orig u v su sv)
  (list
    (+ (car orig) (* (car u) su) (* (car v) sv))
    (+ (cadr orig) (* (cadr u) su) (* (cadr v) sv))
  )
)

(defun sds:bkbox-make-pline (pts closedFlag width / hdr)
  (if (>= (length pts) 2)
    (progn
      (setq hdr
        (list
          '(0 . "LWPOLYLINE")
          '(100 . "AcDbEntity")
          (cons 8 (getvar "CLAYER"))
          '(100 . "AcDbPolyline")
          (cons 90 (length pts))
          (cons 70 closedFlag)
        )
      )
      (if (and width (> width 0.0))
        (setq hdr (append hdr (list (cons 43 width))))
      )
      (entmakex
        (append
          hdr
          (mapcar (function (lambda (p) (list 10 (car p) (cadr p)))) pts)
        )
      )
    )
  )
)

(defun sds:bkbox-make-line (pa pb)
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

(defun C:SDSBIKEBOX (/ *error* old-cmdecho undo-open p1u p2u pBackU p1 p2 pBack
                       dx dy boxW u v bx by depth stemW tmp stopEndU sds-undo-doc)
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

  (setq p1u (getpoint "\nFront-left corner point: "))
  (if p1u (setq p2u (getpoint p1u "\nFront-right corner point: ")))
  (if p2u (setq pBackU (getpoint p1u "\nUpstream approach direction point: ")))

  (cond
    ((or (null p1u) (null p2u) (null pBackU))
     (princ "\nThree orientation points are required.")
    )
    (T
     (setq p1 (trans p1u 1 0)
           p2 (trans p2u 1 0)
           pBack (trans pBackU 1 0)
           dx (- (car p2) (car p1))
           dy (- (cadr p2) (cadr p1))
           boxW (sqrt (+ (* dx dx) (* dy dy)))
     )
     (if (<= boxW 1e-6)
       (princ "\nFront corners cannot be coincident.")
       (progn
         (setq tmp (getreal "\nBox depth <12.0>: ")
               depth (if tmp tmp 12.0)
               tmp (getreal "\nBike-lane stem width <5.0>: ")
               stemW (if tmp tmp 5.0)
         )
         (if (or (<= depth 0.0) (<= stemW 0.0))
           (princ "\nBox depth and stem width must be positive.")
           (progn
             (if (>= stemW boxW)
               (progn
                 (setq stemW (* 0.5 boxW))
                 (princ (strcat "\nNote: Stem width clamped to " (rtos stemW 2 2) " (< box width)."))
               )
             )
             (setq u (list (/ dx boxW) (/ dy boxW))
                   v (list (/ (- dy) boxW) (/ dx boxW))
                   bx (- (car pBack) (car p1))
                   by (- (cadr pBack) (cadr p1))
             )
             (if (< (+ (* bx (car v)) (* by (cadr v))) 0.0)
               (setq v (list (- (car v)) (- (cadr v))))
             )
             (setq stopEndU (- boxW stemW))

             (vla-StartUndoMark sds-undo-doc)
             (setq undo-open T)

             ;; Closed 4-vertex bike box outline
             (sds:bkbox-make-pline
               (list
                 (sds:bkbox-uv p1 u v 0.0 0.0)
                 (sds:bkbox-uv p1 u v boxW 0.0)
                 (sds:bkbox-uv p1 u v boxW depth)
                 (sds:bkbox-uv p1 u v 0.0 depth)
               )
               1
               nil
             )
             ;; Rear wide vehicle stop bar (width 1.5) leaving right bike stem open
             (sds:bkbox-make-pline
               (list
                 (sds:bkbox-uv p1 u v 0.0 (+ depth 4.0))
                 (sds:bkbox-uv p1 u v stopEndU (+ depth 4.0))
               )
               0
               1.5
             )
             ;; Two stem boundary lines spanning [depth, depth + 20.0]
             (sds:bkbox-make-line
               (sds:bkbox-uv p1 u v stopEndU depth)
               (sds:bkbox-uv p1 u v stopEndU (+ depth 20.0))
             )
             (sds:bkbox-make-line
               (sds:bkbox-uv p1 u v boxW depth)
               (sds:bkbox-uv p1 u v boxW (+ depth 20.0))
             )

             (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
             (setq undo-open nil)
             (princ "\nCreated bike box with setback stop bar and approach stem.")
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
