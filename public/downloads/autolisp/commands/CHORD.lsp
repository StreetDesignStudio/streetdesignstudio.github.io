;;; CHORD.lsp
;;;
;;; Replaces each selected open polyline with a straight polyline from
;;; its start to its end.
;;;
;;; Use it: Replace curved or wandering polylines with straight
;;; chords.
;;;
;;; Command: CHORD
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun C:CHORD ( / ss n i ent obj stpt endpt elev made skipped)
  (setq made 0 skipped 0)
  (prompt "\nSelect polylines to chord (endpoint-to-endpoint): ")
  (setq ss (ssget '((0 . "LWPOLYLINE"))))
  (if (not ss)
    (prompt "\nNo polylines selected.")
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (setq obj (vlax-ename->vla-object ent))
        (if (= (vlax-get obj 'Closed) :vlax-true)
          (progn
            (setq skipped (1+ skipped))
            (prompt (strcat "\nSkipped closed polyline, handle " (vla-get-Handle obj)))
          )
          (progn
            (setq stpt  (vlax-curve-getStartPoint obj))
            (setq endpt (vlax-curve-getEndPoint obj))
            (setq elev  (caddr stpt))
            (entmakex
              (list
                (cons 0 "LWPOLYLINE")
                (cons 100 "AcDbEntity")
                (cons 8 (getvar "CLAYER"))
                (cons 100 "AcDbPolyline")
                (cons 90 2)
                (cons 70 0)
                (cons 38 elev)
                (cons 10 (list (car stpt) (cadr stpt)))
                (cons 10 (list (car endpt) (cadr endpt)))
              )
            )
            (entdel ent)
            (setq made (1+ made))
          )
        )
        (setq i (1+ i))
      )
      (prompt (strcat "\nCHORD complete. Created: " (itoa made) "  Skipped (closed, not deleted): " (itoa skipped)))
    )
  )
  (princ)
)

(princ "\nCHORD loaded. Type CHORD to run it.")
(princ)
