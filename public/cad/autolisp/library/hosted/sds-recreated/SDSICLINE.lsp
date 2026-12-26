;;; SDSICLINE.lsp — Draw signal interconnect fiber/conduit trench run with aligned callout
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:icln-norm-ang (a / two-pi)
  (setq two-pi (* 2.0 pi))
  (while (< a 0.0) (setq a (+ a two-pi)))
  (while (>= a two-pi) (setq a (- a two-pi)))
  a
)

(defun sds:icln-readable-ang (a)
  (setq a (sds:icln-norm-ang a))
  (if (and (> a (+ (* 0.5 pi) 1e-6)) (<= a (+ (* 1.5 pi) 1e-6)))
    (setq a (sds:icln-norm-ang (- a pi)))
  )
  a
)

(defun sds:icln-make-lwpoly (pts closedFlag / dxf p)
  (setq dxf
    (list
      (cons 0 "LWPOLYLINE")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbPolyline")
      (cons 90 (length pts))
      (cons 70 closedFlag)
    )
  )
  (foreach p pts
    (setq dxf (append dxf (list (cons 10 (list (car p) (cadr p))))))
  )
  (entmakex dxf)
)

(defun sds:icln-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun sds:icln-make-text (pt str ht rot / p3)
  (setq p3 (list (car pt) (cadr pt) 0.0))
  (entmakex
    (list
      (cons 0 "TEXT")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbText")
      (cons 10 p3)
      (cons 40 (float ht))
      (cons 1 str)
      (cons 50 (float rot))
      (cons 72 1)
      (cons 11 p3)
      (cons 100 "AcDbText")
      (cons 73 2)
    )
  )
)

(defun C:SDSICLINE (/ *error* old-echo undo-open spec p1 p1W pNext pNextW pts prevPt prevW plEnt endPar totLen pMid parMid deriv ang txtAng txtHt normAng pTxt lblStr sds-undo-doc)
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
      (princ (strcat "\nSDSICLINE error: " msg))
    )
    (princ)
  )

  (setq spec (getstring T "\nInterconnect spec <72-SMFO IN 2\" HDPE>: "))
  (if (or (not (= (type spec) 'STR))
          (= (vl-string-trim " \t\r\n" spec) ""))
    (setq spec "72-SMFO IN 2\" HDPE")
    (setq spec (vl-string-trim " \t\r\n" spec))
  )

  (setq p1 (getpoint "\nSpecify trench start point: "))
  (if (null p1)
    (princ "\nSDSICLINE: Fewer than 2 points picked; no geometry created.")
    (progn
      (setq p1W (trans p1 1 0)
            pts (list (list (float (car p1W)) (float (cadr p1W)) 0.0))
            prevPt p1
            prevW p1W
      )
      (while (setq pNext (getpoint prevPt "\nSpecify next trench vertex <Enter to finish>: "))
        (setq pNextW (trans pNext 1 0))
        (if (> (distance (list (float (car prevW)) (float (cadr prevW)))
                         (list (float (car pNextW)) (float (cadr pNextW))))
               1e-6)
          (progn
            (setq pts (append pts (list (list (float (car pNextW)) (float (cadr pNextW)) 0.0)))
                  prevPt pNext
                  prevW pNextW
            )
          )
        )
      )
      (if (< (length pts) 2)
        (princ "\nSDSICLINE: Fewer than 2 distinct points picked; no geometry created.")
        (progn
          (setvar "CMDECHO" 0)
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-open T)

          (setq plEnt (sds:icln-make-lwpoly pts 0))
          (if plEnt
            (progn
              (setq endPar (vlax-curve-getEndParam plEnt)
                    totLen (vlax-curve-getDistAtParam plEnt endPar)
                    pMid (vlax-curve-getPointAtDist plEnt (* 0.5 totLen))
                    parMid (vlax-curve-getParamAtDist plEnt (* 0.5 totLen))
                    deriv (vlax-curve-getFirstDeriv plEnt parMid)
              )
              (if (and deriv (> (+ (* (car deriv) (car deriv)) (* (cadr deriv) (cadr deriv))) 1e-12))
                (setq ang (atan (cadr deriv) (car deriv)))
                (setq ang (angle (car pts) (cadr pts)))
              )
              (setq txtHt (sds:icln-textsize)
                    txtAng (sds:icln-readable-ang ang)
                    normAng (+ txtAng (* 0.5 pi))
                    pTxt (list
                           (+ (car pMid) (* txtHt (cos normAng)))
                           (+ (cadr pMid) (* txtHt (sin normAng)))
                           0.0
                         )
                    lblStr (strcat spec " (" (rtos totLen 2 1) " FT)")
              )
              (sds:icln-make-text pTxt lblStr txtHt txtAng)
            )
          )

          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (setq undo-open nil)
          (if totLen
            (princ (strcat "\nSDSICLINE: Drew trench run (" (rtos totLen 2 1) " FT) — " spec "."))
          )
        )
      )
    )
  )
  (setvar "CMDECHO" old-echo)
  (princ)
)

(princ)
