;;; SDSSTAMAT.lsp — Auto-place sheet match lines at fixed station lengths along corridor
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:stamat-curve-len (ent / res)
  (setq res (vl-catch-all-apply
              '(lambda ()
                 (vlax-curve-getDistAtParam ent (vlax-curve-getEndParam ent)))))
  (if (or (vl-catch-all-error-p res) (not (numberp res)))
    nil
    res
  )
)

(defun sds:stamat-readable-ang (ang / two-pi half-pi)
  (setq two-pi  (* 2.0 pi)
        half-pi (* 0.5 pi)
  )
  (while (< ang 0.0) (setq ang (+ ang two-pi)))
  (while (>= ang two-pi) (setq ang (- ang two-pi)))
  (if (and (> ang (+ half-pi 1e-6)) (<= ang (+ (* 1.5 pi) 1e-6)))
    (setq ang (- ang pi))
  )
  (if (< ang 0.0) (setq ang (+ ang two-pi)))
  ang
)

(defun sds:stamat-frame (ent dist / par dv tx ty mag)
  (setq par (vlax-curve-getParamAtDist ent dist)
        dv  (vlax-curve-getFirstDeriv ent par)
        tx  (car dv)
        ty  (cadr dv)
        mag (sqrt (+ (* tx tx) (* ty ty)))
  )
  (if (> mag 1e-9)
    (list (list (/ tx mag) (/ ty mag))
          (list (/ (- ty) mag) (/ tx mag)))
    nil
  )
)

(defun sds:stamat-make-mline (p1 p2 elev)
  (entmakex
    (list
      '(0 . "LWPOLYLINE")
      '(100 . "AcDbEntity")
      '(100 . "AcDbPolyline")
      '(90 . 2)
      '(70 . 0)
      '(43 . 0.75)
      (cons 38 elev)
      (cons 10 (list (car p1) (cadr p1)))
      (cons 10 (list (car p2) (cadr p2)))
    )
  )
)

(defun sds:stamat-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun sds:stamat-make-callout (pt txt-h rot label)
  (entmakex
    (list
      '(0 . "TEXT")
      '(100 . "AcDbEntity")
      '(100 . "AcDbText")
      (cons 10 pt)
      (cons 40 txt-h)
      (cons 1 label)
      (cons 50 rot)
      '(72 . 1)
      (cons 11 pt)
      '(100 . "AcDbText")
      '(73 . 2)
    )
  )
)

(defun C:SDSSTAMAT (/ *error* old-echo undo-open sel cl-ent total-len
                      sheet-len half-w sheet-no txt-h step-k d pt frame
                      tvec nvec tx ty nx ny pz p-right p-left rot
                      off-d pt-back pt-ahead placed sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq old-echo  (getvar "CMDECHO")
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
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSSTAMAT error: " msg))
    )
    (princ)
  )

  (setq sel (entsel "\nSelect centerline curve: "))
  (cond
    ((null sel)
     (princ "\nNo centerline selected.")
    )
    ((null (setq total-len (sds:stamat-curve-len (setq cl-ent (car sel)))))
     (princ "\nSelected object is not a valid curve.")
    )
    ((<= total-len 1e-6)
     (princ "\nSelected curve has zero length.")
    )
    (t
     (setq sheet-len (getreal "\nSheet coverage length <500.0>: "))
     (if (null sheet-len) (setq sheet-len 500.0))
     (setq half-w (getreal "\nMatch-line half-width <40.0>: "))
     (if (null half-w) (setq half-w 40.0))
     (setq sheet-no (getint "\nStarting sheet number <1>: "))
     (if (null sheet-no) (setq sheet-no 1))

     (cond
       ((or (<= sheet-len 0.0) (<= half-w 0.0))
        (princ "\nSheet coverage length and half-width must be positive.")
       )
       ((< sheet-no 1)
        (princ "\nStarting sheet number must be at least 1.")
       )
       ((<= total-len (+ sheet-len 1e-4))
        (princ (strcat "\nCurve length (" (rtos total-len 2 2)
                       ") fits within one sheet (" (rtos sheet-len 2 2)
                       "); no match lines needed."))
       )
       (t
        (setq txt-h (sds:stamat-textsize))
        (setvar "CMDECHO" 0)
        (vla-StartUndoMark sds-undo-doc)
        (setq undo-open t
              step-k    1
              placed    0
        )
        (while (< (setq d (* step-k sheet-len)) (- total-len 1e-4))
          (setq pt    (vlax-curve-getPointAtDist cl-ent d)
                frame (sds:stamat-frame cl-ent d)
          )
          (if (and pt frame)
            (progn
              (setq tvec     (car frame)
                    nvec     (cadr frame)
                    tx       (car tvec)
                    ty       (cadr tvec)
                    nx       (car nvec)
                    ny       (cadr nvec)
                    pz       (if (caddr pt) (caddr pt) 0.0)
                    p-right  (list (- (car pt) (* nx half-w))
                                   (- (cadr pt) (* ny half-w)))
                    p-left   (list (+ (car pt) (* nx half-w))
                                   (+ (cadr pt) (* ny half-w)))
                    rot      (sds:stamat-readable-ang (atan ny nx))
                    off-d    (* 1.5 txt-h)
                    pt-back  (list (- (car pt) (* tx off-d))
                                   (- (cadr pt) (* ty off-d))
                                   pz)
                    pt-ahead (list (+ (car pt) (* tx off-d))
                                   (+ (cadr pt) (* ty off-d))
                                   pz)
              )
              (sds:stamat-make-mline p-right p-left pz)
              (sds:stamat-make-callout pt-back txt-h rot
                (strcat "MATCH LINE - SHEET " (itoa sheet-no)))
              (sds:stamat-make-callout pt-ahead txt-h rot
                (strcat "MATCH LINE - SHEET " (itoa (1+ sheet-no))))
              (setq sheet-no (1+ sheet-no)
                    placed   (1+ placed)
              )
            )
          )
          (setq step-k (1+ step-k))
        )
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-open nil)
        (princ (strcat "\nPlaced " (itoa placed) " match line(s)."))
       )
     )
    )
  )

  (if old-echo (setvar "CMDECHO" old-echo))
  (princ)
)

(princ)
