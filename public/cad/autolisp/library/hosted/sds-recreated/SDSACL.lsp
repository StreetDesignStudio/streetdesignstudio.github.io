;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSACL — Generate smooth centerline polyline midway between two curb curves
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:acl-curve-p (ent / ed tp)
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

(defun sds:acl-len (ent / ep res)
  (setq ep (vl-catch-all-apply 'vlax-curve-getEndParam (list ent)))
  (if (not (vl-catch-all-error-p ep))
    (progn
      (setq res (vl-catch-all-apply 'vlax-curve-getDistAtParam (list ent ep)))
      (if (not (vl-catch-all-error-p res)) res nil)
    )
    nil
  )
)

(defun sds:acl-sample (e1 e2 len1 len2 nSamples / s1 f1 s2 f2 dSame dRev rev2 i frac p1 p2 pts)
  (setq s1 (vlax-curve-getStartPoint e1)
        f1 (vlax-curve-getEndPoint e1)
        s2 (vlax-curve-getStartPoint e2)
        f2 (vlax-curve-getEndPoint e2)
        dSame (+ (distance s1 s2) (distance f1 f2))
        dRev (+ (distance s1 f2) (distance f1 s2))
        rev2 (< dRev dSame)
        i 0
        pts nil
  )
  (while (<= i nSamples)
    (setq frac (/ (float i) (float nSamples)))
    (setq p1
      (cond
        ((= i 0) s1)
        ((= i nSamples) f1)
        (T (vlax-curve-getPointAtDist e1 (* frac len1)))
      )
    )
    (setq p2
      (cond
        ((= i 0) (if rev2 f2 s2))
        ((= i nSamples) (if rev2 s2 f2))
        (T (vlax-curve-getPointAtDist e2 (if rev2 (* (- 1.0 frac) len2) (* frac len2))))
      )
    )
    (if (and p1 p2)
      (setq pts
        (cons
          (list
            (* 0.5 (+ (car p1) (car p2)))
            (* 0.5 (+ (cadr p1) (cadr p2)))
          )
          pts
        )
      )
    )
    (setq i (1+ i))
  )
  (reverse pts)
)

(defun sds:acl-make-lw (pts / vPairs p)
  (setq vPairs nil)
  (foreach p pts
    (setq vPairs (cons (cons 10 p) vPairs))
  )
  (entmakex
    (append
      (list
        '(0 . "LWPOLYLINE")
        '(100 . "AcDbEntity")
        (cons 8 (getvar "CLAYER"))
        '(100 . "AcDbPolyline")
        (cons 90 (length pts))
        '(70 . 0)
      )
      (reverse vPairs)
    )
  )
)

(defun C:SDSACL (/ *error* old-ce sds-undo-doc undo-on sel1 sel2 e1 e2 len1 len2 nSamples pts)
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

  (setq sel1 (entsel "\nSelect first edge curve: "))
  (if (and sel1 (sds:acl-curve-p (car sel1)))
    (progn
      (setq e1 (car sel1)
            len1 (sds:acl-len e1)
            sel2 (entsel "\nSelect second edge curve: ")
      )
      (if (and sel2 (sds:acl-curve-p (car sel2)))
        (progn
          (setq e2 (car sel2)
                len2 (sds:acl-len e2)
          )
          (if (and len1 (> len1 1e-9) len2 (> len2 1e-9))
            (progn
              (initget 6)
              (setq nSamples (getint "\nNumber of sample intervals (>= 2) <20>: "))
              (if (null nSamples) (setq nSamples 20))
              (if (< nSamples 2) (setq nSamples 2))
              (setq pts (sds:acl-sample e1 e2 len1 len2 nSamples))
              (if (>= (length pts) 2)
                (progn
                  (sds:acl-make-lw pts)
                  (princ (strcat "\nSDSACL: Created centerline polyline with " (itoa (length pts)) " vertices."))
                )
                (princ "\nSDSACL: Unable to compute centerline points.")
              )
            )
            (princ "\nSDSACL: Curves must have positive length.")
          )
        )
        (princ "\nSDSACL: Second selection is not a valid curve.")
      )
    )
    (princ "\nSDSACL: First selection is not a valid curve.")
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
