;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSCURVTXT — Align street-name or note text tangentially along a curve with offset
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:crvtxt-locked-p (ent / ed lay tbl flg)
  (setq ed (entget ent)
        lay (cdr (assoc 8 ed))
        tbl (if lay (tblsearch "LAYER" lay) nil)
        flg (if tbl (cdr (assoc 70 tbl)) 0)
  )
  (/= (logand flg 4) 0)
)

(defun sds:crvtxt-curve-p (ent / ed tp)
  (if ent
    (progn
      (setq ed (entget ent)
            tp (if ed (cdr (assoc 0 ed)) nil)
      )
      (if (member tp '("LINE" "ARC" "CIRCLE" "ELLIPSE" "LWPOLYLINE" "POLYLINE" "SPLINE"))
        T
        nil
      )
    )
    nil
  )
)

(defun sds:crvtxt-readable-ang (ang / a halfPi twoPi)
  (setq a ang
        halfPi (* 0.5 pi)
        twoPi (* 2.0 pi)
  )
  (while (> a pi) (setq a (- a twoPi)))
  (while (<= a (- pi)) (setq a (+ a twoPi)))
  (if (> a halfPi) (setq a (- a pi)))
  (if (<= a (- halfPi)) (setq a (+ a pi)))
  a
)

(defun sds:crvtxt-set-dxf (ed code val)
  (if (assoc code ed)
    (subst (cons code val) (assoc code ed) ed)
    (append ed (list (cons code val)))
  )
)

(defun sds:crvtxt-align (crvEnt txtEnt offDist / ted hJust vJust isJust pRefOcs pRefW pt par drv dx dy dlen tx ty ang posW posOcs newEd)
  (setq ted (entget txtEnt)
        hJust (if (assoc 72 ted) (cdr (assoc 72 ted)) 0)
        vJust (if (assoc 73 ted) (cdr (assoc 73 ted)) 0)
        isJust (or (/= hJust 0) (/= vJust 0))
        pRefOcs (if (and isJust (assoc 11 ted)) (cdr (assoc 11 ted)) (cdr (assoc 10 ted)))
        pRefW (trans pRefOcs txtEnt 0)
        pt (vl-catch-all-apply 'vlax-curve-getClosestPointTo (list crvEnt pRefW))
  )
  (if (and (not (vl-catch-all-error-p pt)) pt)
    (progn
      (setq par (vl-catch-all-apply 'vlax-curve-getParamAtPoint (list crvEnt pt)))
      (if (not (vl-catch-all-error-p par))
        (progn
          (setq drv (vl-catch-all-apply 'vlax-curve-getFirstDeriv (list crvEnt par)))
          (if (and (not (vl-catch-all-error-p drv)) drv)
            (progn
              (setq dx (car drv)
                    dy (cadr drv)
                    dlen (sqrt (+ (* dx dx) (* dy dy)))
              )
              (if (> dlen 1e-12)
                (progn
                  (setq tx (/ dx dlen)
                        ty (/ dy dlen)
                        ang (sds:crvtxt-readable-ang (atan ty tx))
                        posW (list
                               (+ (car pt) (* (- ty) offDist))
                               (+ (cadr pt) (* tx offDist))
                               (caddr pt)
                             )
                        posOcs (trans posW 0 txtEnt)
                        newEd (sds:crvtxt-set-dxf ted 10 posOcs)
                  )
                  (if (and isJust (assoc 11 newEd))
                    (setq newEd (sds:crvtxt-set-dxf newEd 11 posOcs))
                  )
                  (setq newEd (sds:crvtxt-set-dxf newEd 50 ang))
                  (entmod newEd)
                  T
                )
                nil
              )
            )
            nil
          )
        )
        nil
      )
    )
    nil
  )
)

(defun C:SDSCURVTXT (/ *error* old-ce sds-undo-doc undo-on crvSel txtSel crvEnt txtEnt ted offDist)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )
  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vl-catch-all-apply 'vla-StartUndoMark (list sds-undo-doc))
  (setq undo-on T)

  (setq crvSel (entsel "\nSelect reference street curve: "))
  (if (and crvSel (sds:crvtxt-curve-p (car crvSel)))
    (progn
      (setq crvEnt (car crvSel)
            txtSel (entsel "\nSelect TEXT entity to align: ")
      )
      (if txtSel
        (progn
          (setq txtEnt (car txtSel)
                ted (entget txtEnt)
          )
          (cond
            ((/= (cdr (assoc 0 ted)) "TEXT")
              (princ "\nSDSCURVTXT: Selected object is not a TEXT entity.")
            )
            ((sds:crvtxt-locked-p txtEnt)
              (princ "\nSDSCURVTXT: Selected TEXT is on a locked layer.")
            )
            (T
              (setq offDist (getreal "\nSigned perpendicular offset (+Left / -Right) <3.0>: "))
              (if (null offDist) (setq offDist 3.0))
              (if (sds:crvtxt-align crvEnt txtEnt offDist)
                (princ "\nSDSCURVTXT: Aligned text tangentially along curve.")
                (princ "\nSDSCURVTXT: Failed to evaluate tangent on curve.")
              )
            )
          )
        )
        (princ "\nSDSCURVTXT: No TEXT entity selected.")
      )
    )
    (princ "\nSDSCURVTXT: Selected entity is not a valid curve.")
  )

  (if old-ce (setvar "CMDECHO" old-ce))
  (if (and undo-on sds-undo-doc)
    (progn
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-on nil)
    )
  )
  (princ)
)

(princ)
