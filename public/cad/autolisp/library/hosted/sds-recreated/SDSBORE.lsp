;;; SDSBORE.lsp — Label directional bore vs open-cut conduit trench crossing
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:bore-norm-ang (a / two-pi)
  (setq two-pi (* 2.0 pi))
  (while (< a 0.0) (setq a (+ a two-pi)))
  (while (>= a two-pi) (setq a (- a two-pi)))
  a
)

(defun sds:bore-readable-ang (a)
  (setq a (sds:bore-norm-ang a))
  (if (and (> a (+ (* 0.5 pi) 1e-6)) (<= a (+ (* 1.5 pi) 1e-6)))
    (setq a (sds:bore-norm-ang (- a pi)))
  )
  a
)

(defun sds:bore-curve-len (ent / endp res)
  (if (and ent (= (type ent) 'ENAME))
    (progn
      (setq endp (vl-catch-all-apply 'vlax-curve-getEndParam (list ent)))
      (if (and (not (vl-catch-all-error-p endp)) (numberp endp))
        (progn
          (setq res (vl-catch-all-apply 'vlax-curve-getDistAtParam (list ent endp)))
          (if (and (not (vl-catch-all-error-p res)) (numberp res) (> res 1e-6))
            res
            nil
          )
        )
        nil
      )
    )
    nil
  )
)

(defun sds:bore-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun sds:bore-make-text (pt str ht rot / p3)
  (setq p3 (list (float (car pt)) (float (cadr pt)) 0.0))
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

(defun C:SDSBORE (/ *error* old-echo undo-open sel ent totLen method spec pMid parMid deriv ang txtAng normAng txtH pTxt prefix lblStr sds-undo-doc)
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
      (princ (strcat "\nSDSBORE error: " msg))
    )
    (princ)
  )

  (setq sel (entsel "\nSelect crossing conduit curve: "))
  (cond
    ((null sel)
      (princ "\nSDSBORE cancelled.")
    )
    ((null (setq totLen (sds:bore-curve-len (setq ent (car sel)))))
      (princ "\nError: Selected entity is not a valid curve with positive length.")
    )
    (T
      (initget "Bore Trench")
      (setq method (getkword "\nInstall method [Bore/Trench] <Bore>: "))
      (if (null method) (setq method "Bore"))

      (setq spec (getstring T "\nConduit spec <2\" HDPE>: "))
      (if (or (not (= (type spec) 'STR))
              (= (vl-string-trim " \t\r\n" spec) ""))
        (setq spec "2\" HDPE")
        (setq spec (vl-string-trim " \t\r\n" spec))
      )

      (setq pMid (vlax-curve-getPointAtDist ent (* 0.5 totLen))
            parMid (vlax-curve-getParamAtDist ent (* 0.5 totLen))
            deriv (vlax-curve-getFirstDeriv ent parMid)
            ang (if (and deriv (> (+ (* (car deriv) (car deriv)) (* (cadr deriv) (cadr deriv))) 1e-12))
                  (atan (cadr deriv) (car deriv))
                  0.0
                )
            txtAng (sds:bore-readable-ang ang)
            normAng (+ txtAng (* 0.5 pi))
            txtH (sds:bore-textsize)
            pTxt (list
                   (+ (car pMid) (* txtH (cos normAng)))
                   (+ (cadr pMid) (* txtH (sin normAng)))
                   0.0
                 )
            prefix (if (= (strcase method) "TRENCH") "OPEN TRENCH " "DIR. BORE ")
            lblStr (strcat prefix (rtos totLen 2 1) " FT OF " spec)
      )
      (setvar "CMDECHO" 0)
      (vla-StartUndoMark sds-undo-doc)
      (setq undo-open T)

      (sds:bore-make-text pTxt lblStr txtH txtAng)

      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-open nil)
      (princ (strcat "\nSDSBORE: Placed callout — " lblStr "."))
    )
  )
  (if old-echo (setvar "CMDECHO" old-echo))
  (princ)
)

(princ)
