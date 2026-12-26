; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R018
; Command : C:SDSALCURV
; Title   : Align object rotation to curve tangent
; Usage   : Run SDSALCURV, select a target curve, then select an unlocked
;           TEXT, MTEXT, or INSERT to move and rotate onto the curve tangent.

(vl-load-com)

(defun sds:alcurv-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun sds:alcurv-curve-p (edata / etype)
  (setq etype (cdr (assoc 0 edata)))
  (if (member etype '("LINE" "LWPOLYLINE" "POLYLINE" "ARC" "CIRCLE" "ELLIPSE" "SPLINE"))
    T
    nil
  )
)

(defun sds:alcurv-readable-angle (ang / two-pi half-pi)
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

(defun C:SDSALCURV ( / *error* old-cmdecho undo-flag curve-sel curve-ent curve-data
                       obj-sel obj-ent obj-data obj-type obj-lay pos cpt param deriv
                       dx dy ang new-pt new-data g72 g73 sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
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
      (princ (strcat "\nSDSALCURV error: " msg))
    )
    (princ)
  )

  (vl-load-com)
  (setq old-cmdecho (getvar "CMDECHO"))
  (if old-cmdecho (setvar "CMDECHO" 0))
  (setq undo-flag nil)

  (setq curve-sel (entsel "\nSelect target curve: "))
  (cond
    ((null curve-sel)
      (princ "\nNo curve selected.")
    )
    ((progn
       (setq curve-ent  (car curve-sel)
             curve-data (entget curve-ent)
       )
       (not (sds:alcurv-curve-p curve-data))
     )
      (princ "\nSelected entity is not a supported curve.")
    )
    ((null (setq obj-sel (entsel "\nSelect TEXT, MTEXT, or INSERT to align: ")))
      (princ "\nCancelled.")
    )
    ((progn
       (setq obj-ent  (car obj-sel)
             obj-data (entget obj-ent)
             obj-type (cdr (assoc 0 obj-data))
             obj-lay  (cdr (assoc 8 obj-data))
       )
       (not (member obj-type '("TEXT" "MTEXT" "INSERT")))
     )
      (princ "\nSelected object must be TEXT, MTEXT, or INSERT.")
    )
    ((sds:alcurv-layer-locked-p obj-lay)
      (princ (strcat "\nLayer \"" obj-lay "\" is locked; object not modified."))
    )
    (T
      (setq pos (cdr (assoc 10 obj-data))
            cpt (if pos (vlax-curve-getClosestPointTo curve-ent pos) nil)
      )
      (if cpt
        (setq param (vlax-curve-getParamAtPoint curve-ent cpt))
        (setq param nil)
      )
      (if param
        (setq deriv (vlax-curve-getFirstDeriv curve-ent param))
        (setq deriv nil)
      )
      (if (or (null cpt) (null deriv))
        (princ "\nCould not evaluate curve tangent at closest point.")
        (progn
          (setq dx (float (car deriv))
                dy (float (cadr deriv))
          )
          (if (and (< (abs dx) 1e-12) (< (abs dy) 1e-12))
            (setq ang 0.0)
            (setq ang (sds:alcurv-readable-angle (atan dy dx)))
          )
          (setq new-pt (list (float (car cpt))
                             (float (cadr cpt))
                             (if (caddr cpt) (float (caddr cpt)) 0.0))
                new-data (subst (cons 10 new-pt) (assoc 10 obj-data) obj-data)
          )
          (if (assoc 50 new-data)
            (setq new-data (subst (cons 50 ang) (assoc 50 new-data) new-data))
            (setq new-data (append new-data (list (cons 50 ang))))
          )
          (cond
            ((and (= obj-type "MTEXT") (assoc 11 new-data))
              (setq new-data (subst (list 11 (cos ang) (sin ang) 0.0)
                                    (assoc 11 new-data)
                                    new-data))
            )
            ((and (= obj-type "TEXT") (assoc 11 new-data))
              (setq g72 (if (assoc 72 new-data) (cdr (assoc 72 new-data)) 0)
                    g73 (if (assoc 73 new-data) (cdr (assoc 73 new-data)) 0)
              )
              (if (or (/= g72 0) (/= g73 0))
                (setq new-data (subst (cons 11 new-pt) (assoc 11 new-data) new-data))
              )
            )
          )
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-flag T)
          (entmod new-data)
          (setq undo-flag nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (princ "\nAligned object onto curve tangent.")
        )
      )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
