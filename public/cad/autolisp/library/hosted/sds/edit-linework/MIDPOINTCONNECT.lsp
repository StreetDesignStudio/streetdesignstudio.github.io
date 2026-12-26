;;; MIDPOINTCONNECT.lsp
;;;
;;; Draws one polyline through the midpoints of selected two-point
;;; polylines, ordered left to right.
;;;
;;; Use it: Draw a centerline through the midpoints of a row of short
;;; segments, such as stall lines.
;;;
;;; Command: MIDPOINTCONNECT   Aliases: MDPC
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun bac:filter-lwpolylines (ss / i cnt ent skipped kept)
  (setq kept '() skipped 0)
  (if ss
    (progn
      (setq cnt (sslength ss) i 0)
      (while (< i cnt)
        (setq ent (ssname ss i))
        (if (= (cdr (assoc 0 (entget ent))) "LWPOLYLINE")
          (setq kept (append kept (list ent)))
          (setq skipped (1+ skipped))
        )
        (setq i (1+ i))
      )
    )
  )
  (cons kept skipped)
)

(defun mdpc:midpoint (ent / obj totallen)
  (setq obj (vlax-ename->vla-object ent))
  (setq totallen (vlax-curve-getDistAtParam obj (vlax-curve-getEndParam obj)))
  (vlax-curve-getPointAtDist obj (/ totallen 2.0))
)

(defun mdpc:build (wcspts / normal ocspts elev dxf pt)
  (setq normal (trans '(0.0 0.0 1.0) 1 0 T))
  (setq ocspts nil)
  (foreach pt wcspts
    (setq ocspts (append ocspts (list (trans pt 0 normal))))
  )
  (setq elev (caddr (car ocspts)))
  (setq dxf
    (list
      (cons 0 "LWPOLYLINE")
      (cons 100 "AcDbEntity")
      (cons 8 (getvar "CLAYER"))
      (cons 100 "AcDbPolyline")
      (cons 90 (length ocspts))
      (cons 70 0)
      (cons 38 elev)
      (cons 210 normal)
    )
  )
  (foreach pt ocspts
    (setq dxf (append dxf (list (cons 10 (list (car pt) (cadr pt))))))
  )
  (entmakex dxf)
)

(defun c:MIDPOINTCONNECT ( / ss filtered ents skipped-nonpoly ent edata
                              skipped-vcount skipped-closed pairs p keyed sorted newent)
  (setq ss (ssget "_I"))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect single-segment polylines to connect by midpoint, then Enter: ")
      (setq ss (ssget))
    )
  )
  (if (or (not ss) (= (sslength ss) 0))
    (princ "\nMIDPOINTCONNECT: nothing selected.")
    (progn
      (setq filtered (bac:filter-lwpolylines ss))
      (setq ents (car filtered))
      (setq skipped-nonpoly (cdr filtered))
      (setq pairs nil skipped-vcount 0 skipped-closed 0)
      (foreach ent ents
        (setq edata (entget ent))
        (cond
          ((/= (cdr (assoc 90 edata)) 2)
            (setq skipped-vcount (1+ skipped-vcount))
            (princ (strcat "\n  [skip] handle " (cdr (assoc 5 edata)) ": not single-segment (2 vertices)."))
          )
          ((= 1 (logand 1 (cdr (assoc 70 edata))))
            (setq skipped-closed (1+ skipped-closed))
            (princ (strcat "\n  [skip] handle " (cdr (assoc 5 edata)) ": closed polyline."))
          )
          (T
            (setq pairs (cons (cons (mdpc:midpoint ent) ent) pairs))
          )
        )
      )
      (setq pairs (reverse pairs))
      (cond
        ((< (length pairs) 2)
          (princ (strcat "\nMIDPOINTCONNECT: need at least 2 qualifying single-segment polylines; found "
                         (itoa (length pairs)) "."))
        )
        (T
          (setq keyed nil)
          (foreach p pairs
            (setq keyed (cons (cons (car (trans (car p) 0 1)) p) keyed))
          )
          (setq keyed (mapcar '(lambda (k) (nth k keyed)) (vl-sort-i keyed '(lambda (a b) (< (car a) (car b))))))
          (setq sorted (mapcar 'cdr keyed))
          (setq newent (mdpc:build (mapcar 'car sorted)))
          (if newent
            (princ (strcat "\nMIDPOINTCONNECT: polyline created through " (itoa (length sorted))
                           " midpoint(s), left to right (current UCS X)."))
            (princ "\nMIDPOINTCONNECT: entmakex failed. Nothing created.")
          )
        )
      )
      (if (> skipped-nonpoly 0)
        (princ (strcat "\n  " (itoa skipped-nonpoly) " non-LWPOLYLINE entit"
                       (if (= skipped-nonpoly 1) "y" "ies") " in selection ignored."))
      )
      (if (> skipped-vcount 0)
        (princ (strcat "\n  " (itoa skipped-vcount) " polyline(s) skipped (not single-segment)."))
      )
      (if (> skipped-closed 0)
        (princ (strcat "\n  " (itoa skipped-closed) " closed polyline(s) skipped."))
      )
    )
  )
  (princ)
)

(defun c:MDPC () (c:MIDPOINTCONNECT))

(princ "\nMIDPOINTCONNECT loaded. Type MIDPOINTCONNECT to run it.")
(princ)
