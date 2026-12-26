;;; SDSQUADLP.lsp — Draw quadrupole detector loop in lane
;;; Reference: Caltrans Standard Plan ES-5B (Electrical Systems — Detectors)
;;; Note: Verify winding, saw-cut, and lead-in details on the governing agency plan sheet.
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:quadlp-pt2d (p)
  (list (float (car p)) (float (cadr p)))
)

(defun sds:quadlp-uv (org u v x y)
  (list (+ (car org) (* (car u) x) (* (car v) y))
        (+ (cadr org) (* (cadr u) x) (* (cadr v) y))
  )
)

(defun sds:quadlp-make-closed-pline (pts / dxf p)
  (setq dxf (list (cons 0 "LWPOLYLINE")
                  (cons 100 "AcDbEntity")
                  (cons 100 "AcDbPolyline")
                  (cons 90 (length pts))
                  (cons 70 1)
            )
  )
  (foreach p pts
    (setq dxf (append dxf (list (list 10 (car p) (cadr p)))))
  )
  (entmakex dxf)
)

(defun sds:quadlp-make-line (p1 p2)
  (entmakex
    (list (cons 0 "LINE")
          (cons 100 "AcDbEntity")
          (cons 100 "AcDbLine")
          (list 10 (car p1) (cadr p1) 0.0)
          (list 11 (car p2) (cadr p2) 0.0)
    )
  )
)

(defun C:SDSQUADLP (/ *error* old-cmdecho undo-open pCu pDirU pC pDir dx dy dlen u v
                      loopType wid len ch hW hL pts sds-undo-doc)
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

  ;; Prompts 1-2: Center and lane direction (immediately converted from UCS to WCS)
  (setq pCu (getpoint "\nSpecify quadrupole loop center point: "))
  (if pCu
    (progn
      (setq pC (trans pCu 1 0)
            pDirU (getpoint pCu "\nSpecify lane direction point: ")
      )
      (if pDirU (setq pDir (trans pDirU 1 0)))
    )
  )

  (if (and pC pDir)
    (progn
      (setq pC (sds:quadlp-pt2d pC)
            pDir (sds:quadlp-pt2d pDir)
            dx (- (car pDir) (car pC))
            dy (- (cadr pDir) (cadr pC))
            dlen (sqrt (+ (* dx dx) (* dy dy)))
      )
      (if (<= dlen 1e-6)
        (princ "\nLoop center and direction points must not coincide.")
        (progn
          (setq u (list (/ dx dlen) (/ dy dlen))
                v (list (- (cadr u)) (car u))
          )
          ;; Prompt 3: Loop type per Caltrans ES-5B
          (initget "TypeQ TypeD Custom")
          (setq loopType (getkword "\nLoop type per Caltrans ES-5B [TypeQ (3x6 bike)/TypeD (6x6)/Custom] <TypeQ>: "))
          (if (null loopType) (setq loopType "TypeQ"))

          (cond
            ((= loopType "TypeQ")
             (setq wid 3.0
                   len 6.0
                   ch  0.75
             )
            )
            ((= loopType "TypeD")
             (setq wid 6.0
                   len 6.0
                   ch  1.0
             )
            )
            (T
             ;; Prompts 4-6 (Custom only): width, length, chamfer
             (setq wid (getreal "\nLoop width in ft <6.0>: "))
             (if (null wid) (setq wid 6.0))
             (setq len (getreal "\nLoop length in ft <20.0>: "))
             (if (null len) (setq len 20.0))
             (setq ch (getreal "\nCorner chamfer size in ft <1.5>: "))
             (if (null ch) (setq ch 1.5))
            )
          )

          (cond
            ((or (<= wid 0.0) (<= len 0.0))
             (princ "\nLoop width and length must be positive.")
            )
            ((< ch 0.0)
             (princ "\nCorner chamfer cannot be negative.")
            )
            ((>= ch (min (* 0.5 wid) (* 0.5 len)))
             (princ "\nCorner chamfer must be smaller than half the loop width and length.")
            )
            (T
             (setq hW (* 0.5 wid)
                   hL (* 0.5 len)
                   pts (if (> ch 1e-6)
                         (list
                           (sds:quadlp-uv pC u v (+ (- hL) ch) (- hW))
                           (sds:quadlp-uv pC u v (- hL ch) (- hW))
                           (sds:quadlp-uv pC u v hL (+ (- hW) ch))
                           (sds:quadlp-uv pC u v hL (- hW ch))
                           (sds:quadlp-uv pC u v (- hL ch) hW)
                           (sds:quadlp-uv pC u v (+ (- hL) ch) hW)
                           (sds:quadlp-uv pC u v (- hL) (- hW ch))
                           (sds:quadlp-uv pC u v (- hL) (+ (- hW) ch))
                         )
                         (list
                           (sds:quadlp-uv pC u v (- hL) (- hW))
                           (sds:quadlp-uv pC u v hL (- hW))
                           (sds:quadlp-uv pC u v hL hW)
                           (sds:quadlp-uv pC u v (- hL) hW)
                         )
                       )
             )
             (setvar "CMDECHO" 0)
             (vla-StartUndoMark sds-undo-doc)
             (setq undo-open T)
             (sds:quadlp-make-closed-pline pts)
             (sds:quadlp-make-line
               (sds:quadlp-uv pC u v (- hL) 0.0)
               (sds:quadlp-uv pC u v hL 0.0)
             )
             (if undo-open
               (progn
                 (setq undo-open nil)
                 (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
               )
             )
             (princ
               (strcat
                 "\nCreated " loopType " quadrupole detector loop ("
                 (rtos wid 2 2) " ft x " (rtos len 2 2) " ft, chamfer="
                 (rtos ch 2 2) " ft; Caltrans ES-5B - verify winding/lead-in on agency plan sheet)."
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
