;;; PLDIVIDE.lsp
;;;
;;; Divides a straight two-point polyline into a number of equal
;;; pieces.
;;;
;;; Use it: Divide a run into equal pieces as real geometry. Native
;;; DIVIDE only places points.
;;;
;;; Command: PLDIVIDE   Aliases: PDIV
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun bac:get-vertices (edata / g code val pt bulge verts)
  (setq verts '())
  (setq pt nil bulge 0.0)
  (foreach g edata
    (setq code (car g) val (cdr g))
    (cond
      ((= code 10)
        (if pt
          (setq verts (append verts (list (cons pt bulge))))
        )
        (setq pt (cons (car val) (cadr val)))
        (setq bulge 0.0)
      )
      ((= code 42)
        (setq bulge val)
      )
    )
  )
  (if pt
    (setq verts (append verts (list (cons pt bulge))))
  )
  verts
)

(defun pdv:make-segment (edata p0 p1 / newlist code result)
  (setq newlist '())
  (foreach hdr edata
    (setq code (car hdr))
    (if (not (member code '(5 90 10 20 40 41 42 91 330 360 -1)))
      (setq newlist (append newlist (list hdr)))
    )
  )
  (setq newlist (append newlist (list (cons 90 2))))
  (setq newlist (append newlist (list (cons 10 (list (car p0) (cdr p0))))))
  (setq newlist (append newlist (list (cons 10 (list (car p1) (cdr p1))))))
  (setq result (vl-catch-all-apply 'entmakex (list newlist)))
  (if (vl-catch-all-error-p result) nil result)
)

(defun pdv:run (ent nparts / ed handle closed verts p0 p1 bulge dx dy len0
                    ux uy seglen k pt-a pt-b newent pieces)
  (setq ed (entget ent))
  (setq handle (cdr (assoc 5 ed)))
  (setq closed (= (logand (cdr (assoc 70 ed)) 1) 1))
  (setq verts (bac:get-vertices ed))
  (cond
    ((/= (length verts) 2)
      (list 'skip (strcat "more than 2 vertices (handle " handle ")"))
    )
    (closed
      (list 'skip (strcat "closed polyline, not a valid straight segment (handle " handle ")"))
    )
    (T
      (setq p0 (car (nth 0 verts)) p1 (car (nth 1 verts)) bulge (cdr (nth 0 verts)))
      (cond
        ((> (abs bulge) 1e-9)
          (list 'skip (strcat "bulged (arc) segment, not straight (handle " handle ")"))
        )
        (T
          (setq dx (- (car p1) (car p0)) dy (- (cdr p1) (cdr p0)))
          (setq len0 (sqrt (+ (* dx dx) (* dy dy))))
          (if (< len0 1e-9)
            (list 'skip (strcat "zero-length segment (handle " handle ")"))
            (progn
              (setq ux (/ dx len0) uy (/ dy len0))
              (setq seglen (/ len0 (float nparts)))
              (setq pieces '() k 0)
              (while (< k nparts)
                (setq pt-a (cons (+ (car p0) (* ux (* seglen k))) (+ (cdr p0) (* uy (* seglen k)))))
                (setq pt-b (cons (+ (car p0) (* ux (* seglen (1+ k)))) (+ (cdr p0) (* uy (* seglen (1+ k))))))
                (setq newent (pdv:make-segment ed pt-a pt-b))
                (if newent (setq pieces (append pieces (list newent))))
                (setq k (1+ k))
              )
              (if (> (length pieces) 0)
                (progn
                  (entdel ent)
                  (list 'split (length pieces) seglen handle)
                )
                (list 'err (strcat "piece creation failed (handle " handle ")"))
              )
            )
          )
        )
      )
    )
  )
)

(defun c:PLDIVIDE ( / ss n i ent nparts result total-div total-pieces total-skip total-err)
  (setq ss (ssget "_I" '((0 . "LWPOLYLINE"))))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect straight 2-vertex LWPOLYLINE(s) to divide: ")
      (setq ss (ssget '((0 . "LWPOLYLINE"))))
    )
  )
  (if (or (null ss) (= (sslength ss) 0))
    (princ "\nPLDIVIDE: nothing selected.")
    (progn
      (initget 6)
      (setq nparts (getint "\nNumber of equal parts: "))
      (cond
        ((null nparts) (princ "\nPLDIVIDE: cancelled."))
        ((< nparts 2) (princ "\nPLDIVIDE: number of parts must be 2 or more."))
        (T
          (setq total-div 0 total-pieces 0 total-skip 0 total-err 0)
          (setq n (sslength ss) i 0)
          (while (< i n)
            (setq ent (ssname ss i))
            (setq result (vl-catch-all-apply 'pdv:run (list ent nparts)))
            (cond
              ((vl-catch-all-error-p result)
                (setq total-err (1+ total-err))
                (princ (strcat "\nPLDIVIDE error on entity " (itoa i) ": "
                  (vl-catch-all-error-message result)))
              )
              ((eq (car result) 'split)
                (setq total-div (1+ total-div))
                (setq total-pieces (+ total-pieces (cadr result)))
                (princ (strcat "\n  " (nth 3 result) ": " (itoa (cadr result))
                  " parts of " (rtos (caddr result) 2 4) "' each"))
                (if (/= (cadr result) nparts)
                  (princ (strcat "  [WARNING: " (itoa nparts) " requested, only "
                    (itoa (cadr result)) " piece(s) built -- one or more entmakex calls failed]"))
                )
              )
              ((eq (car result) 'skip)
                (setq total-skip (1+ total-skip))
                (princ (strcat "\n  Skipped -- " (cadr result)))
              )
              ((eq (car result) 'err)
                (setq total-err (1+ total-err))
                (princ (strcat "\n  Error -- " (cadr result)))
              )
            )
            (setq i (1+ i))
          )
          (princ (strcat "\nPLDIVIDE: " (itoa total-div) " polyline(s) divided into "
            (itoa total-pieces) " total piece(s); " (itoa total-skip)
            " skipped; " (itoa total-err) " error(s)."))
        )
      )
    )
  )
  (princ)
)

(defun c:PDIV () (c:PLDIVIDE))

(princ "\nPLDIVIDE loaded. Type PLDIVIDE to run it.")
(princ)
