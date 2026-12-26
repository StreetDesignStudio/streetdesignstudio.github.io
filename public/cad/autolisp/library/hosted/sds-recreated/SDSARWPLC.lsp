;;; SDSARWPLC.lsp — Place MUTCD pavement arrow or word legend block by offset along curve
;;; Reference: MUTCD 11th Ed. (2023) §3B.20 (Pavement Word, Symbol, and Arrow Markings)
;;; Note: Default values are starting values only — governing agency standards apply.
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:arwplc-trim (s / i j len)
  (if (not (= (type s) 'STR))
    ""
    (progn
      (setq len (strlen s)
            i 1
            j len
      )
      (while (and (<= i len)
                  (member (substr s i 1) '(" " "\t" "\r" "\n")))
        (setq i (1+ i))
      )
      (while (and (>= j i)
                  (member (substr s j 1) '(" " "\t" "\r" "\n")))
        (setq j (1- j))
      )
      (if (> i j) "" (substr s i (1+ (- j i))))
    )
  )
)

(defun sds:arwplc-curve-info (ent / ed etype obj ep len)
  (if ent
    (progn
      (setq ed (entget ent)
            etype (cdr (assoc 0 ed))
      )
      (if (member etype '("LINE" "LWPOLYLINE" "POLYLINE" "ARC" "ELLIPSE" "SPLINE"))
        (progn
          (setq obj (vlax-ename->vla-object ent)
                ep (vl-catch-all-apply 'vlax-curve-getEndParam (list obj))
          )
          (if (not (vl-catch-all-error-p ep))
            (progn
              (setq len (vl-catch-all-apply 'vlax-curve-getDistAtParam (list obj ep)))
              (if (and (not (vl-catch-all-error-p len))
                       (numberp len)
                       (> len 1e-8))
                (list obj len)
              )
            )
          )
        )
      )
    )
  )
)

(defun sds:arwplc-tangent (obj len pt / param deriv dx dy mag dist altd)
  (setq param (vlax-curve-getParamAtPoint obj pt))
  (if (null param)
    (setq param (vlax-curve-getEndParam obj))
  )
  (setq deriv (vlax-curve-getFirstDeriv obj param)
        dx (car deriv)
        dy (cadr deriv)
        mag (sqrt (+ (* dx dx) (* dy dy)))
  )
  (if (< mag 1e-12)
    (progn
      (setq dist (vlax-curve-getDistAtParam obj param)
            altd (if (and dist (< dist (* 0.5 len)))
                   (min len (+ dist 1e-4))
                   (max 0.0 (- (if dist dist len) 1e-4))
                 )
            param (vlax-curve-getParamAtDist obj altd)
      )
      (if param
        (setq deriv (vlax-curve-getFirstDeriv obj param)
              dx (car deriv)
              dy (cadr deriv)
              mag (sqrt (+ (* dx dx) (* dy dy)))
        )
      )
    )
  )
  (if (> mag 1e-12)
    (list (/ dx mag) (/ dy mag))
  )
)

(defun sds:arwplc-make-insert (blkName insPt rot)
  (entmakex
    (list
      '(0 . "INSERT")
      '(100 . "AcDbEntity")
      (cons 8 (getvar "CLAYER"))
      '(100 . "AcDbBlockReference")
      (cons 2 blkName)
      (list 10 (car insPt) (cadr insPt) 0.0)
      '(41 . 1.0)
      '(42 . 1.0)
      '(43 . 1.0)
      (cons 50 rot)
    )
  )
)

(defun C:SDSARWPLC (/ *error* old-cmdecho undo-open sel info obj len
                      rawBlk blkName off tmp pickU pickW cp tang
                      tx ty ang insPt created sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-open
      (progn
        (setq undo-open nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*"))
             (not (= msg "Function cancelled"))
             (not (= msg "quit / exit abort")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        undo-open nil
  )
  (setvar "CMDECHO" 0)

  (setq sel (entsel "\nSelect lane curve: "))
  (cond
    ((null sel)
     (princ "\nNo lane curve selected.")
    )
    ((null (setq info (sds:arwplc-curve-info (car sel))))
     (princ "\nSelected object is not a valid curve.")
    )
    (T
     (setq obj (car info)
           len (cadr info)
           rawBlk (getstring T "\nBlock name: ")
           blkName (sds:arwplc-trim rawBlk)
     )
     (cond
       ((= blkName "")
        (princ "\nBlock name cannot be empty.")
       )
       ((null (tblsearch "BLOCK" blkName))
        (princ (strcat "\nBlock \"" blkName "\" is not defined in the current drawing."))
       )
       (T
        (setq tmp (getreal "\nSigned lateral offset (+Left/-Right) <0.0>: ")
              off (if tmp tmp 0.0)
              created 0
        )
        (while (setq pickU (getpoint "\nPick station point along curve (Enter to finish): "))
          (setq pickW (trans pickU 1 0)
                cp (vlax-curve-getClosestPointTo obj pickW)
          )
          (if cp
            (progn
              (setq tang (sds:arwplc-tangent obj len cp))
              (if tang
                (progn
                  (setq tx (car tang)
                        ty (cadr tang)
                        ang (atan ty tx)
                        insPt (list (+ (car cp) (* (- ty) off))
                                    (+ (cadr cp) (* tx off)))
                  )
                  (if (not undo-open)
                    (progn
                      (vla-StartUndoMark sds-undo-doc)
                      (setq undo-open T)
                    )
                  )
                  (if (sds:arwplc-make-insert blkName insPt ang)
                    (setq created (1+ created))
                  )
                )
              )
            )
          )
        )
        (if undo-open
          (progn
            (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
            (setq undo-open nil)
          )
        )
        (princ (strcat "\nPlaced " (itoa created) " \"" blkName "\" block reference(s)."))
       )
     )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
