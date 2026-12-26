;;; SDSHEADCFG.lsp - Signal Head Lens Configuration Callout (SDS-R117)
;;; Street Design Studio — Original AutoLISP Utility
;;; Places 3Sec, 4FYA, or 5Doghouse signal head schematic and phase label.
(vl-load-com)

(defun sds:hc-catalog ()
  '(
    ("3SEC" "3Sec"
      ((0.0 2.4) (0.0 0.0) (0.0 -2.4)))
    ("4FYA" "4FYA"
      ((0.0 3.6) (0.0 1.2) (0.0 -1.2) (0.0 -3.6)))
    ("5DOGHOUSE" "5Doghouse"
      ((0.0 2.4) (-1.2 0.0) (1.2 0.0) (-1.2 -2.4) (1.2 -2.4)))
   )
)

(defun sds:hc-xy (origin ux uy sc uv / u v)
  (setq u (* (float (car uv)) (float sc))
        v (* (float (cadr uv)) (float sc)))
  (list (+ (float (car origin)) (* u (car ux)) (* v (car uy)))
        (+ (float (cadr origin)) (* u (cadr ux)) (* v (cadr uy))))
)

(defun sds:hc-xyz (origin ux uy sc uv)
  (append (sds:hc-xy origin ux uy sc uv)
          (list (if (caddr origin) (float (caddr origin)) 0.0)))
)

(defun sds:hc-poly (origin ux uy sc uvList)
  (entmakex
    (append
      (mapcar 'cons
        '(0 100 100 90 70 38)
        (list "LWPOLYLINE" "AcDbEntity" "AcDbPolyline"
              (length uvList) 1 (if (caddr origin) (float (caddr origin)) 0.0)))
      (mapcar
        '(lambda (uv) (cons 10 (sds:hc-xy origin ux uy sc uv)))
        uvList)))
)

(defun sds:hc-lens (origin ux uy sc uv)
  (entmakex
    (mapcar 'cons
      '(0 10 40)
      (list "CIRCLE" (sds:hc-xyz origin ux uy sc uv) (float sc))))
)

(defun sds:hc-caption (origin ux uy sc uv ht rot labelStr / pt)
  (setq pt (sds:hc-xyz origin ux uy sc uv))
  (entmakex
    (list
      '(0 . "TEXT")
      '(100 . "AcDbEntity")
      '(100 . "AcDbText")
      (cons 10 pt)
      (cons 40 (float ht))
      (cons 1 labelStr)
      (cons 50 (float rot))
      '(72 . 1)
      (cons 11 pt)
      '(100 . "AcDbText")
      '(73 . 2)
    )
  )
)

(defun C:SDSHEADCFG (/ *error* savedEcho undoActive pC pCw ux uy ucsRot rawKey spec
                       headName rawLbl phaseLbl rawRad lensRad offsets
                       xs ys xLo xHi yLo yHi pad corners caption uv sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (errMsg)
    (if savedEcho (setvar "CMDECHO" savedEcho))
    (if undoActive
      (progn (setq undoActive nil) (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc)))
    )
    (if (and (= (type errMsg) 'STR)
             (not (member (strcase errMsg)
                    '("FUNCTION CANCELLED" "QUIT / EXIT ABORT" "CONSOLE BREAK"))))
      (princ (strcat "\nSDSHEADCFG aborted: " errMsg))
    )
    (princ)
  )

  (setq pC (getpoint "\nSignal head center point: "))
  (if (null pC)
    (princ "\nSDSHEADCFG: No center point specified.")
    (progn
      (initget "3Sec 4FYA 5Doghouse")
      (setq rawKey (getkword "\nHead configuration [3Sec/4FYA/5Doghouse] <3Sec>: "))
      (if (null rawKey) (setq rawKey "3Sec"))
      (setq spec (assoc (strcase rawKey) (sds:hc-catalog)))

      (setq rawLbl (getstring T "\nPhase label <PH 2>: "))
      (setq phaseLbl
        (if (and (= (type rawLbl) 'STR)
                 (/= (vl-string-trim " \t" rawLbl) ""))
          (vl-string-trim " \t" rawLbl)
          "PH 2"))

      (setq rawRad (getreal "\nLens radius <1.0>: "))
      (setq lensRad (if (null rawRad) 1.0 rawRad))

      (cond
        ((null spec)
          (princ "\nSDSHEADCFG: Unsupported head configuration."))
        ((<= lensRad 0.0)
          (princ "\nSDSHEADCFG: Lens radius must be greater than zero."))
        (T
          (setq pCw      (trans pC 1 0)
                ux       (trans '(1.0 0.0 0.0) 1 0 T)
                uy       (trans '(0.0 1.0 0.0) 1 0 T)
                ucsRot   (angle '(0.0 0.0 0.0) ux)
                headName (cadr spec)
                offsets  (caddr spec)
                xs       (mapcar 'car offsets)
                ys       (mapcar 'cadr offsets)
                pad      1.55
                xLo      (- (apply 'min xs) pad)
                xHi      (+ (apply 'max xs) pad)
                yLo      (- (apply 'min ys) pad)
                yHi      (+ (apply 'max ys) pad)
                corners  (list (list xLo yLo) (list xHi yLo)
                               (list xHi yHi) (list xLo yHi))
                caption  (strcat headName " " phaseLbl)
                savedEcho (getvar "CMDECHO"))
          (setvar "CMDECHO" 0)
          (vla-StartUndoMark sds-undo-doc)
          (setq undoActive T)

          (sds:hc-poly pCw ux uy lensRad corners)
          (foreach uv offsets
            (sds:hc-lens pCw ux uy lensRad uv)
          )
          (sds:hc-caption pCw ux uy lensRad (list 0.0 (- yLo 1.05)) (* 0.9 lensRad) ucsRot caption)

          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (setq undoActive nil)
          (setvar "CMDECHO" savedEcho)
          (setq savedEcho nil)
          (princ (strcat "\nSDSHEADCFG: Placed " caption
                         " (" (itoa (length offsets)) " lenses)."))
        )
      )
    )
  )
  (princ)
)

(princ)
