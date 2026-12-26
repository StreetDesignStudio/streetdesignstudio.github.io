;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSMATCHLN — Draw bold corridor match line with opposing sheet callout labels
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:mln-default-height (/ h)
  (setq h (getvar "TEXTSIZE"))
  (if (or (null h) (<= h 0.0))
    (setq h 2.0)
  )
  h
)

(defun sds:mln-readable-angle (rad / full a)
  (setq full (* 2.0 pi))
  (setq a (rem rad full))
  (if (< a 0.0) (setq a (+ a full)))
  (if (and (> a (* 0.5 pi)) (<= a (* 1.5 pi)))
    (setq a (rem (+ a pi) full))
  )
  a
)

(defun sds:mln-str-or-default (raw fallback / clean)
  (if (and (= (type raw) 'STR)
           (> (strlen (setq clean (vl-string-trim " \t" raw))) 0))
    clean
    fallback
  )
)

(defun sds:mln-make-line (p1 p2 width / elev)
  (setq elev (if (caddr p1) (caddr p1) 0.0))
  (entmakex
    (list
      '(0 . "LWPOLYLINE")
      '(100 . "AcDbEntity")
      '(100 . "AcDbPolyline")
      '(90 . 2)
      '(70 . 0)
      (cons 38 elev)
      (cons 43 width)
      (cons 10 (list (car p1) (cadr p1)))
      (cons 10 (list (car p2) (cadr p2)))
      '(210 0.0 0.0 1.0)
    )
  )
)

(defun sds:mln-make-callout (pt label h rot)
  (entmakex
    (list
      '(0 . "TEXT")
      '(100 . "AcDbEntity")
      '(100 . "AcDbText")
      (cons 10 pt)
      (cons 40 h)
      (cons 1 label)
      (cons 50 rot)
      '(72 . 1)
      (cons 11 pt)
      '(210 0.0 0.0 1.0)
      '(100 . "AcDbText")
      '(73 . 2)
    )
  )
)

(defun C:SDSMATCHLN ( / *error* old-ce sds-undo-doc undo-on
                        p1u p2u p1 p2 dx dy segLen ux uy vx vy
                        mid ptA ptB shA shB defH txtH rawH
                        ang readAng offsetDist)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSMATCHLN error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (setq p1u (getpoint "\nSpecify match line start point: "))
  (if (null p1u)
    (princ "\nSDSMATCHLN: Cancelled - no start point specified.")
    (progn
      (setq p2u (getpoint p1u "\nSpecify match line end point: "))
      (if (null p2u)
        (princ "\nSDSMATCHLN: Cancelled - no end point specified.")
        (progn
          (setq p1 (trans p1u 1 0))
          (setq p2 (trans p2u 1 0))
          (setq dx (- (car p2) (car p1)))
          (setq dy (- (cadr p2) (cadr p1)))
          (setq segLen (sqrt (+ (* dx dx) (* dy dy))))
          (if (< segLen 1e-8)
            (princ "\nSDSMATCHLN: Start and end points are coincident.")
            (progn
              (setq shA (sds:mln-str-or-default
                          (getstring T "\nSheet A label <SHEET 1>: ")
                          "SHEET 1"))
              (setq shB (sds:mln-str-or-default
                          (getstring T "\nSheet B label <SHEET 2>: ")
                          "SHEET 2"))
              (setq defH (sds:mln-default-height))
              (setq rawH (getreal (strcat "\nText height <" (rtos defH 2 2) ">: ")))
              (setq txtH (if (null rawH) defH rawH))
              (if (<= txtH 0.0)
                (princ "\nSDSMATCHLN: Text height must be positive.")
                (progn
                  (setq ux (/ dx segLen))
                  (setq uy (/ dy segLen))
                  (setq vx (- uy))
                  (setq vy ux)
                  (setq mid (list (* 0.5 (+ (car p1) (car p2)))
                                  (* 0.5 (+ (cadr p1) (cadr p2)))
                                  (* 0.5 (+ (if (caddr p1) (caddr p1) 0.0)
                                            (if (caddr p2) (caddr p2) 0.0)))))
                  (setq ang (atan dy dx))
                  (setq readAng (sds:mln-readable-angle ang))
                  (setq offsetDist (+ 0.5 (* 0.85 txtH)))
                  (setq ptA (list (+ (car mid) (* vx offsetDist))
                                  (+ (cadr mid) (* vy offsetDist))
                                  (caddr mid)))
                  (setq ptB (list (- (car mid) (* vx offsetDist))
                                  (- (cadr mid) (* vy offsetDist))
                                  (caddr mid)))
                  (sds:mln-make-line p1 p2 0.75)
                  (sds:mln-make-callout ptA (strcat "MATCH LINE - SEE " shA) txtH readAng)
                  (sds:mln-make-callout ptB (strcat "MATCH LINE - SEE " shB) txtH readAng)
                  (princ (strcat "\nSDSMATCHLN: Created match line with callouts for "
                                 shA " and " shB "."))
                )
              )
            )
          )
        )
      )
    )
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
