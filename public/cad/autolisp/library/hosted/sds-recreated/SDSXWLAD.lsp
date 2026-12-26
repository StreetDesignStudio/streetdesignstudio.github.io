;;; SDSXWLAD.lsp — Draw ladder or transverse two-line crosswalk with edge stripes
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:xwlad-uv (orig u v su sv)
  (list
    (+ (car orig) (* (car u) su) (* (car v) sv))
    (+ (cadr orig) (* (cadr u) su) (* (cadr v) sv))
  )
)

(defun sds:xwlad-make-pline (pts closedFlag width / hdr)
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

(defun C:SDSXWLAD (/ *error* old-cmdecho undo-open p1u p2u p1 p2 dx dy span
                     cwW tmp style barW gapW u v halfW halfRung pitch
                     cnt totalSpan startU i u0 u1 created sds-undo-doc)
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

  (setq p1u (getpoint "\nStart curb point: "))
  (if p1u
    (setq p2u (getpoint p1u "\nEnd curb point: "))
  )
  (cond
    ((or (null p1u) (null p2u))
     (princ "\nCrosswalk endpoints are required.")
    )
    (T
     (setq p1 (trans p1u 1 0)
           p2 (trans p2u 1 0)
           dx (- (car p2) (car p1))
           dy (- (cadr p2) (cadr p1))
           span (sqrt (+ (* dx dx) (* dy dy)))
     )
     (if (<= span 1e-6)
       (princ "\nStart and end curb points cannot be coincident.")
       (progn
         (setq tmp (getreal "\nCrosswalk width <10.0>: ")
               cwW (if tmp tmp 10.0)
         )
         (if (<= cwW 0.0)
           (princ "\nCrosswalk width must be positive.")
           (progn
             (initget "Ladder Transverse")
             (setq style (getkword "\nCrosswalk style [Ladder/Transverse] <Ladder>: "))
             (if (null style) (setq style "Ladder"))
             (setq barW 2.0
                   gapW 2.0
             )
             (if (= style "Ladder")
               (progn
                 (setq tmp (getreal "\nRung bar width <2.0>: ")
                       barW (if tmp tmp 2.0)
                       tmp (getreal "\nRung gap <2.0>: ")
                       gapW (if tmp tmp 2.0)
                 )
               )
             )
             (if (and (= style "Ladder") (or (<= barW 0.0) (<= gapW 0.0)))
               (princ "\nRung bar width and gap must be positive.")
               (progn
                 (setq u (list (/ dx span) (/ dy span))
                       v (list (/ (- dy) span) (/ dx span))
                       halfW (* 0.5 cwW)
                       created 0
                 )
                 (vla-StartUndoMark sds-undo-doc)
                 (setq undo-open T)

                 ;; Two parallel transverse edge stripes (width 1.0)
                 (if (sds:xwlad-make-pline
                       (list (sds:xwlad-uv p1 u v 0.0 (- halfW))
                             (sds:xwlad-uv p1 u v span (- halfW)))
                       0
                       1.0
                     )
                   (setq created (1+ created))
                 )
                 (if (sds:xwlad-make-pline
                       (list (sds:xwlad-uv p1 u v 0.0 halfW)
                             (sds:xwlad-uv p1 u v span halfW))
                       0
                       1.0
                     )
                   (setq created (1+ created))
                 )

                 ;; Symmetrically centered ladder rungs
                 (if (= style "Ladder")
                   (progn
                     (setq halfRung (- halfW 0.5)
                           pitch (+ barW gapW)
                           cnt (fix (/ (+ span gapW 1e-9) pitch))
                     )
                     (if (and (> halfRung 1e-4) (> cnt 0))
                       (progn
                         (setq totalSpan (- (* cnt pitch) gapW)
                               startU (* 0.5 (- span totalSpan))
                               i 0
                         )
                         (while (< i cnt)
                           (setq u0 (+ startU (* i pitch))
                                 u1 (+ u0 barW)
                           )
                           (if (sds:xwlad-make-pline
                                 (list
                                   (sds:xwlad-uv p1 u v u0 (- halfRung))
                                   (sds:xwlad-uv p1 u v u1 (- halfRung))
                                   (sds:xwlad-uv p1 u v u1 halfRung)
                                   (sds:xwlad-uv p1 u v u0 halfRung)
                                 )
                                 1
                                 nil
                               )
                             (setq created (1+ created))
                           )
                           (setq i (1+ i))
                         )
                       )
                     )
                   )
                 )

                 (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                 (setq undo-open nil)
                 (princ (strcat "\nCreated " style " crosswalk (" (itoa created) " polylines)."))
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
