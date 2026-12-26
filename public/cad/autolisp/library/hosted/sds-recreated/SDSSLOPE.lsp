; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R016
; Command : C:SDSSLOPE
; Title   : Label percent grade between two 3D points
; Usage   : Run SDSSLOPE and pick start and end 3D points to compute percent
;           slope (dZ / horizDist * 100) and place a midpoint grade TEXT label.
(vl-load-com)

(defun sds:slope-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun sds:slope-readable-angle (ang / two-pi half-pi)
  (setq two-pi  (* 2.0 pi)
        half-pi (/ pi 2.0)
  )
  (while (< ang 0.0) (setq ang (+ ang two-pi)))
  (while (>= ang two-pi) (setq ang (- ang two-pi)))
  (if (and (> ang half-pi) (<= ang (* 1.5 pi)))
    (setq ang (- ang pi))
  )
  (if (< ang 0.0) (setq ang (+ ang two-pi)))
  ang
)

(defun sds:slope-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun C:SDSSLOPE ( / *error* old-cmdecho old-dimzin undo-flag lay p1 p2
                      x1 y1 z1 x2 y2 z2 dx dy dz dh grade-pct mx my ang h lbl sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-dimzin (setvar "DIMZIN" old-dimzin))
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and msg
             (not (member (strcase msg)
                          '("FUNCTION CANCELLED" "QUIT / EXIT ABORT" "CONSOLE BREAK"))))
      (princ (strcat "\nSDSSLOPE error: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        old-dimzin  (getvar "DIMZIN")
        undo-flag   nil
  )
  (if old-cmdecho (setvar "CMDECHO" 0))
  (if old-dimzin (setvar "DIMZIN" 0))

  (setq lay (getvar "CLAYER"))
  (if (not (and lay (= (type lay) 'STR)))
    (setq lay "0")
  )

  (cond
    ((sds:slope-layer-locked-p lay)
      (princ (strcat "\nCurrent layer \"" lay "\" is locked."))
    )
    ((null (setq p1 (getpoint "\nSpecify start 3D point: ")))
      (princ "\nCancelled.")
    )
    ((null (setq p2 (getpoint p1 "\nSpecify end 3D point: ")))
      (princ "\nCancelled.")
    )
    (T
      (setq p1 (trans p1 1 0)
            p2 (trans p2 1 0)
            x1 (float (car p1))
            y1 (float (cadr p1))
            z1 (if (caddr p1) (float (caddr p1)) 0.0)
            x2 (float (car p2))
            y2 (float (cadr p2))
            z2 (if (caddr p2) (float (caddr p2)) 0.0)
            dx (- x2 x1)
            dy (- y2 y1)
            dz (- z2 z1)
            dh (sqrt (+ (* dx dx) (* dy dy)))
      )
      (if (<= dh 1e-6)
        (princ "\nHorizontal distance is zero; cannot compute percent grade.")
        (progn
          (setq grade-pct (* (/ dz dh) 100.0)
                mx        (/ (+ x1 x2) 2.0)
                my        (/ (+ y1 y2) 2.0)
                ang       (sds:slope-readable-angle (atan dy dx))
                h         (sds:slope-textsize)
          )
          (setq lbl (strcat (rtos grade-pct 2 2) "%"))
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-flag T)
          (entmakex
            (list
              '(0 . "TEXT")
              '(100 . "AcDbEntity")
              (cons 8 lay)
              '(100 . "AcDbText")
              (list 10 mx my 0.0)
              (cons 40 h)
              (cons 1 lbl)
              (cons 50 ang)
            )
          )
          (setq undo-flag nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (princ (strcat "\nPlaced slope label: " lbl))
        )
      )
    )
  )

  (if old-dimzin (setvar "DIMZIN" old-dimzin))
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
