;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSPLCPATH — Place sign, bollard, or delineator blocks uniformly along a curve
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:plcp-trim (str)
  (if (= (type str) 'STR)
    (vl-string-trim " \t\r\n" str)
    ""
  )
)

(defun sds:plcp-curve-length (ent / endP len)
  (setq endP (vl-catch-all-apply 'vlax-curve-getEndParam (list ent)))
  (if (or (vl-catch-all-error-p endP) (null endP))
    nil
    (progn
      (setq len (vl-catch-all-apply 'vlax-curve-getDistAtParam (list ent endP)))
      (if (or (vl-catch-all-error-p len) (null len))
        nil
        len
      )
    )
  )
)

(defun sds:plcp-insert-at (ent d totalLen blkName offset / dEval pt prm drv dx dy mag tx ty ang insPt)
  (setq dEval (if (> d totalLen) totalLen d)
        pt    (vl-catch-all-apply 'vlax-curve-getPointAtDist (list ent dEval))
        prm   (vl-catch-all-apply 'vlax-curve-getParamAtDist (list ent dEval))
  )
  (if (and (not (vl-catch-all-error-p pt))
           pt
           (not (vl-catch-all-error-p prm))
           prm
      )
    (progn
      (setq drv (vl-catch-all-apply 'vlax-curve-getFirstDeriv (list ent prm)))
      (if (and (not (vl-catch-all-error-p drv)) drv)
        (progn
          (setq dx  (car drv)
                dy  (cadr drv)
                mag (sqrt (+ (* dx dx) (* dy dy)))
          )
          (if (> mag 1e-12)
            (progn
              (setq tx    (/ dx mag)
                    ty    (/ dy mag)
                    ang   (atan ty tx)
                    insPt (list
                            (+ (car pt) (* (- ty) offset))
                            (+ (cadr pt) (* tx offset))
                            (if (caddr pt) (caddr pt) 0.0)
                          )
              )
              (entmakex
                (list
                  (cons 0 "INSERT")
                  (cons 2 blkName)
                  (cons 10 insPt)
                  (cons 41 1.0)
                  (cons 42 1.0)
                  (cons 43 1.0)
                  (cons 50 ang)
                  (cons 210 '(0.0 0.0 1.0))
                )
              )
            )
          )
        )
      )
    )
  )
)

(defun C:SDSPLCPATH ( / *error* old-ce sds-undo-doc undo-on pick ent totalLen
                        rawName blkName spacing offset idx dist placed)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*"))
        )
      (princ (strcat "\nSDSPLCPATH error: " msg))
    )
    (princ)
  )

  (setq old-ce       (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on      nil
  )
  (setvar "CMDECHO" 0)

  (setq pick (entsel "\nSelect guide curve: "))
  (cond
    ((null pick)
     (princ "\nSDSPLCPATH: No curve selected.")
    )
    ((null (setq totalLen (sds:plcp-curve-length (setq ent (car pick)))))
     (princ "\nSDSPLCPATH: Selected object is not a valid curve.")
    )
    ((<= totalLen 1e-9)
     (princ "\nSDSPLCPATH: Guide curve has zero length.")
    )
    (T
     (setq rawName (getstring T "\nEnter block name to place: ")
           blkName (sds:plcp-trim rawName)
     )
     (cond
       ((= blkName "")
        (princ "\nSDSPLCPATH: Blank block name.")
       )
       ((null (tblsearch "BLOCK" blkName))
        (princ (strcat "\nSDSPLCPATH: Block '" blkName "' is not defined in drawing."))
       )
       (T
        (setq spacing (getreal "\nEnter spacing along curve <25.0>: "))
        (if (null spacing) (setq spacing 25.0))
        (if (<= spacing 0.0)
          (princ "\nSDSPLCPATH: Spacing must be greater than zero.")
          (progn
            (setq offset (getreal "\nEnter lateral offset (+Left / -Right) <0.0>: "))
            (if (null offset) (setq offset 0.0))
            (vla-StartUndoMark sds-undo-doc)
            (setq undo-on T
                  idx     0
                  dist    0.0
                  placed  0
            )
            (while (<= dist (+ totalLen 1e-6))
              (if (sds:plcp-insert-at ent dist totalLen blkName offset)
                (setq placed (1+ placed))
              )
              (setq idx  (1+ idx)
                    dist (* idx spacing)
              )
            )
            (princ
              (strcat
                "\nSDSPLCPATH: Placed "
                (itoa placed)
                " instance(s) of '"
                blkName
                "' along curve."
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
