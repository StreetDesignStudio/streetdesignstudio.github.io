<code id="lispCodeBlock">;;; ==========================================================================
;;; TOTLEN.LSP — Cumulative Length Calculator Grouped by Layer
;;; Command : TOTLEN
;;; Author  : Binod Bhatt (imtechboss.com/autocad-lisp/total-length-lisp/)
;;; ==========================================================================
(vl-load-com)

(defun c:TOTLEN ( / *error* oldCmd ss i ent obj len lay pair layerTotals grandTotal insPt noteStr th)
  (defun *error* (msg)
    (if oldCmd (setvar "CMDECHO" oldCmd))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*")))
      (princ (strcat "\nTOTLEN Error: " msg))
    )
    (princ)
  )

  (setq oldCmd (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (princ "\nSelect lines, polylines, arcs, circles, ellipses, or splines: ")
  (setq ss (ssget '((0 . "LINE,LWPOLYLINE,POLYLINE,ARC,CIRCLE,ELLIPSE,SPLINE"))))

  (if ss
    (progn
      (setq layerTotals nil grandTotal 0.0 i 0)
      (while (< i (sslength ss))
        (setq ent (ssname ss i)
              obj (vlax-ename->vla-object ent)
              len (vlax-curve-getDistAtParam obj (vlax-curve-getEndParam obj))
              lay (cdr (assoc 8 (entget ent)))
              grandTotal (+ grandTotal len)
              pair (assoc lay layerTotals))
        (if pair
          (setq layerTotals (subst (list lay (1+ (cadr pair)) (+ (caddr pair) len)) pair layerTotals))
          (setq layerTotals (cons (list lay 1 len) layerTotals))
        )
        (setq i (1+ i))
      )

      (setq layerTotals (vl-sort layerTotals '(lambda (a b) (< (car a) (car b)))))
      (princ "\n--- TOTLEN SUMMARY BY LAYER ---")
      (setq noteStr "LENGTH SUMMARY")
      (foreach item layerTotals
        (princ (strcat "\n  Layer: " (car item) " | Objects: " (itoa (cadr item)) " | Length: " (rtos (caddr item) 2 3)))
        (setq noteStr (strcat noteStr "\\P" (car item) " (" (itoa (cadr item)) "): " (rtos (caddr item) 2 3)))
      )
      (princ (strcat "\nTOTAL OBJECTS: " (itoa (sslength ss)) " | GRAND TOTAL LENGTH: " (rtos grandTotal 2 3) " (" (rtos (/ grandTotal 1000.0) 2 4) " km)"))
      (setq noteStr (strcat noteStr "\\PTOTAL: " (rtos grandTotal 2 3) " (" (rtos (/ grandTotal 1000.0) 2 4) " km)"))

      (setq insPt (getpoint "\nPick point to place MTEXT summary [Enter to skip]: "))
      (if insPt
        (progn
          (setq th (getvar "TEXTSIZE"))
          (entmakex
            (list
              (cons 0 "MTEXT")
              (cons 100 "AcDbEntity")
              (cons 100 "AcDbMText")
              (cons 10 (trans insPt 1 0))
              (cons 40 th)
              (cons 1 noteStr)
            )
          )
        )
      )
    )
    (princ "\nNo measurable curve entities selected.")
  )

  (setvar "CMDECHO" oldCmd)
  (princ)
)</code>
