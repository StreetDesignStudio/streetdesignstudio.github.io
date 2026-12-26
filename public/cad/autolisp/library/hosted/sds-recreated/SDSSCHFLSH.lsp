;;; SDSSCHFLSH.lsp — Place school-zone flashing beacon assembly with advance warning callout
;;; Reference: MUTCD 11th Ed. (2023) Part 7 (Ch. 7A–7C, Traffic Control for School Areas)
;;; Note: Default dimensions are starting values only — governing agency standards apply.
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:schf-textsize (/ ts)
  (setq ts (getvar "TEXTSIZE"))
  (if (and (numberp ts) (> ts 0.0)) (float ts) 2.0)
)

(defun sds:schf-pt-off (base ux uy vx vy au av)
  (list
    (+ (car base) (* au ux) (* av vx))
    (+ (cadr base) (* au uy) (* av vy))
    0.0
  )
)

(defun sds:schf-make-line (p1 p2)
  (entmakex
    (list
      (cons 0 "LINE")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbLine")
      (cons 10 (list (car p1) (cadr p1) 0.0))
      (cons 11 (list (car p2) (cadr p2) 0.0))
    )
  )
)

(defun sds:schf-make-circle (pt rad)
  (entmakex
    (list
      (cons 0 "CIRCLE")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbCircle")
      (cons 10 (list (car pt) (cadr pt) 0.0))
      (cons 40 rad)
    )
  )
)

(defun sds:schf-make-text (pt str ht rot hAlign / p3)
  (setq p3 (list (car pt) (cadr pt) 0.0))
  (entmakex
    (list
      (cons 0 "TEXT")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbText")
      (cons 10 p3)
      (cons 40 ht)
      (cons 1 str)
      (cons 50 rot)
      (cons 72 hAlign)
      (cons 11 p3)
      (cons 100 "AcDbText")
      (cons 73 2)
    )
  )
)

(defun C:SDSSCHFLSH (/ *error* old-echo undo-open pCu pLblU pC pLbl mph
                       uxVec uyVec uxLen uyLen ux uy vx vy ucsRot txtHt
                       dxLbl dyLbl lblProjX sideOff hAlign pF1 pF2 lblStr sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq old-echo (getvar "CMDECHO")
        undo-open nil
  )
  (defun *error* (msg)
    (if old-echo (setvar "CMDECHO" old-echo))
    (if undo-open
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-open nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (member msg '("Function cancelled" "quit / exit abort")))
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSSCHFLSH error: " msg))
    )
    (princ)
  )

  (setq pCu (getpoint "\nSpecify school flasher post point: "))
  (cond
    ((null pCu)
      (princ "\nSDSSCHFLSH cancelled.")
    )
    ((progn
       (setq pC (trans pCu 1 0))
       (null (setq pLblU (getpoint pCu "\nSpecify callout landing point: ")))
     )
      (princ "\nSDSSCHFLSH cancelled.")
    )
    (T
      (setq pLbl (trans pLblU 1 0)
            mph (getint "\nSchool speed limit (mph) <20>: ")
      )
      (if (null mph) (setq mph 20))
      (if (<= mph 0)
        (princ "\nError: School speed limit must be a positive integer.")
        (progn
          (setq uxVec (trans '(1.0 0.0 0.0) 1 0 T)
                uyVec (trans '(0.0 1.0 0.0) 1 0 T)
                uxLen (sqrt (+ (* (car uxVec) (car uxVec)) (* (cadr uxVec) (cadr uxVec))))
                uyLen (sqrt (+ (* (car uyVec) (car uyVec)) (* (cadr uyVec) (cadr uyVec))))
                ux (if (> uxLen 1e-9) (/ (car uxVec) uxLen) 1.0)
                uy (if (> uxLen 1e-9) (/ (cadr uxVec) uxLen) 0.0)
                vx (if (> uyLen 1e-9) (/ (car uyVec) uyLen) 0.0)
                vy (if (> uyLen 1e-9) (/ (cadr uyVec) uyLen) 1.0)
                ucsRot (angle '(0.0 0.0 0.0) uxVec)
                txtHt (sds:schf-textsize)
                dxLbl (- (car pLbl) (car pC))
                dyLbl (- (cadr pLbl) (cadr pC))
                lblProjX (+ (* dxLbl ux) (* dyLbl uy))
                sideOff (if (< lblProjX 0.0) 2.0 -2.0)
                hAlign (if (< lblProjX 0.0) 2 0)
                pF1 (sds:schf-pt-off pC ux uy vx vy sideOff  0.65)
                pF2 (sds:schf-pt-off pC ux uy vx vy sideOff -0.65)
                lblStr (strcat "S5-1 SCHOOL " (itoa mph) " MPH FLASHER")
          )
          (setvar "CMDECHO" 0)
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-open T)

          (sds:schf-make-circle pC 1.2)
          (sds:schf-make-circle pF1 0.5)
          (sds:schf-make-circle pF2 0.5)
          (sds:schf-make-line pC pLbl)
          (sds:schf-make-text pLbl lblStr txtHt ucsRot hAlign)

          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (setq undo-open nil)
          (princ (strcat "\nSDSSCHFLSH: Placed " lblStr "."))
        )
      )
    )
  )
  (setvar "CMDECHO" old-echo)
  (princ)
)

(princ)
