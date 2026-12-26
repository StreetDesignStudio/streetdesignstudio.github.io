<code id="lispCodeBlock">;;; ==========================================================================
;;; BDLBL.LSP — Segment Bearing & Distance Annotator along Lines & Polylines
;;; Command : BDLBL
;;; Author  : Binod Bhatt (imtechboss.com/autocad-lisp/bearing-distance-label-lisp/)
;;; ==========================================================================
(vl-load-com)

(defun _bd-wcb-dms (p1 p2 / dx dy rad deg d rm m s)
  (setq dx (- (car p2) (car p1))
        dy (- (cadr p2) (cadr p1))
        rad (atan dx dy)
        deg (* (/ rad pi) 180.0))
  (if (< deg 0.0) (setq deg (+ deg 360.0)))
  (setq d (fix deg)
        rm (* (- deg d) 60.0)
        m (fix rm)
        s (* (- rm m) 60.0))
  (if (>= s 59.995) (setq s 0.0 m (1+ m)))
  (if (>= m 60) (setq m (- m 60) d (rem (1+ d) 360)))
  (strcat (itoa d) "%%d" (if (< m 10) (strcat "0" (itoa m)) (itoa m)) "'" (rtos s 2 0) "\"")
)

(defun _bd-place-seg (p1 p2 th / dist brgStr ang mid dx dy offDist insPt lbl)
  (setq dist (distance (list (car p1) (cadr p1) 0.0) (list (car p2) (cadr p2) 0.0)))
  (if (> dist 1e-6)
    (progn
      (setq brgStr (_bd-wcb-dms p1 p2)
            ang (angle p1 p2))
      ;; Flip reading angle if upside-down (between pi/2 and 3*pi/2)
      (if (and (> ang (* 0.5 pi)) (<= ang (* 1.5 pi)))
        (setq ang (+ ang pi))
      )
      (setq mid (list (* 0.5 (+ (car p1) (car p2))) (* 0.5 (+ (cadr p1) (cadr p2))) 0.0)
            lbl (strcat (rtos dist 2 2) " m\\P" brgStr))
      (entmakex
        (list
          (cons 0 "MTEXT")
          (cons 100 "AcDbEntity")
          (cons 100 "AcDbMText")
          (cons 10 mid)
          (cons 40 th)
          (cons 50 ang)
          (cons 71 5) ; Middle-Center aligned on segment midpoint
          (cons 1 lbl)
        )
      )
      T
    )
    nil
  )
)

(defun c:BDLBL ( / *error* doc oldCmd th ss i ent etype ed pts k okCount)
  (defun *error* (msg)
    (if oldCmd (setvar "CMDECHO" oldCmd))
    (if doc (vla-EndUndoMark doc))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*")))
      (princ (strcat "\nBDLBL Error: " msg))
    )
    (princ)
  )

  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vla-StartUndoMark doc)
  (setq oldCmd (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (initget 6)
  (setq th (getreal (strcat "\nLabel text height <" (rtos (getvar "TEXTSIZE") 2 2) ">: ")))
  (if (null th) (setq th (getvar "TEXTSIZE")))

  (princ "\nSelect LINE or LWPOLYLINE parcel boundaries: ")
  (setq ss (ssget '((0 . "LINE,LWPOLYLINE"))))

  (if ss
    (progn
      (setq i 0 okCount 0)
      (while (< i (sslength ss))
        (setq ent (ssname ss i)
              ed (entget ent)
              etype (cdr (assoc 0 ed)))
        (cond
          ((= etype "LINE")
            (if (_bd-place-seg (cdr (assoc 10 ed)) (cdr (assoc 11 ed)) th)
              (setq okCount (1+ okCount))
            )
          )
          ((= etype "LWPOLYLINE")
            (setq pts (mapcar 'cdr (vl-remove-if-not '(lambda (x) (= (car x) 10)) ed)))
            (setq k 0)
            (while (< k (1- (length pts)))
              (if (_bd-place-seg (nth k pts) (nth (1+ k) pts) th)
                (setq okCount (1+ okCount))
              )
              (setq k (1+ k))
            )
            (if (= 1 (logand 1 (cdr (assoc 70 ed))))
              (if (_bd-place-seg (last pts) (car pts) th)
                (setq okCount (1+ okCount))
              )
            )
          )
        )
        (setq i (1+ i))
      )
      (princ (strcat "\nBDLBL complete: annotated " (itoa okCount) " boundary segment(s)."))
    )
    (princ "\nNo LINE or LWPOLYLINE objects selected.")
  )

  (setvar "CMDECHO" oldCmd)
  (vla-EndUndoMark doc)
  (princ)
)</code>
