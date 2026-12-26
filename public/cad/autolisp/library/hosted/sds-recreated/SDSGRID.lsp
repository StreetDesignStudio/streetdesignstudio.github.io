;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSGRID — Draw coordinate grid cross-ticks and perimeter Easting/Northing labels
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:grid-ceil-step (val step / q qi)
  (setq q (/ (float val) (float step))
        qi (fix q)
  )
  (* (float step)
     (cond
       ((> (- (float qi) q) (- 1.0 1e-9)) (1- qi))
       ((> (- q (float qi)) 1e-9) (1+ qi))
       (T qi)
     )
  )
)

(defun sds:grid-axis-vals (vMin vMax step maxCount / cur out)
  (setq cur (sds:grid-ceil-step vMin step)
        out nil
  )
  (while (and (<= cur (+ vMax 1e-9)) (< (length out) maxCount))
    (setq out (cons cur out)
          cur (+ cur step)
    )
  )
  (reverse out)
)

(defun sds:grid-make-tick (x y z h)
  (entmakex
    (list '(0 . "LINE")
          (list 10 (- x h) y z)
          (list 11 (+ x h) y z)
    )
  )
  (entmakex
    (list '(0 . "LINE")
          (list 10 x (- y h) z)
          (list 11 x (+ y h) z)
    )
  )
)

(defun sds:grid-make-label (pt txt h hAlign)
  (entmakex
    (list '(0 . "TEXT")
          (cons 10 pt)
          (cons 40 h)
          (cons 1 txt)
          '(50 . 0.0)
          (cons 72 hAlign)
          (cons 11 pt)
          '(73 . 0)
          '(210 0.0 0.0 1.0)
    )
  )
)

(defun C:SDSGRID (/ *error* old-ce sds-undo-doc undo-on defH p1 p2 tmp step txtH
                    minX maxX minY maxY zVal xs ys x y ticks lbls)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSGRID error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq defH (getvar "TEXTSIZE"))
  (if (or (null defH) (<= defH 0.0)) (setq defH 2.0))

  (setq p1 (getpoint "\nPick lower-left grid corner: "))
  (if (null p1)
    (princ "\nNo first corner specified.")
    (progn
      (setq p1 (trans p1 1 0))
      (setq p2 (getpoint "\nPick upper-right grid corner: "))
      (if (null p2)
        (princ "\nNo second corner specified.")
        (progn
          (setq p2 (trans p2 1 0)
                minX (min (float (car p1)) (float (car p2)))
                maxX (max (float (car p1)) (float (car p2)))
                minY (min (float (cadr p1)) (float (cadr p2)))
                maxY (max (float (cadr p1)) (float (cadr p2)))
                zVal (if (cddr p1) (float (caddr p1)) 0.0)
          )
          (if (or (<= (- maxX minX) 1e-6) (<= (- maxY minY) 1e-6))
            (princ "\nGrid extents cannot be zero width or height.")
            (progn
              (setq tmp (getreal "\nGrid interval <50.0>: "))
              (setq step (if (null tmp) 50.0 (float tmp)))
              (if (<= step 0.0)
                (princ "\nGrid interval must be greater than zero.")
                (progn
                  (setq tmp (getreal (strcat "\nLabel text height <" (rtos defH 2 2) ">: ")))
                  (setq txtH (if (null tmp) defH (float tmp)))
                  (if (<= txtH 0.0)
                    (princ "\nText height must be greater than zero.")
                    (progn
                      (setq xs (sds:grid-axis-vals minX maxX step 25)
                            ys (sds:grid-axis-vals minY maxY step 25)
                      )
                      (if (or (null xs) (null ys))
                        (princ "\nNo grid intersections fall within the specified box and interval.")
                        (progn
                          (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
                          (vla-StartUndoMark sds-undo-doc)
                          (setq undo-on T
                                ticks 0
                                lbls 0
                          )
                          (foreach x xs
                            (foreach y ys
                              (sds:grid-make-tick x y zVal txtH)
                              (setq ticks (1+ ticks))
                            )
                          )
                          (foreach x xs
                            (sds:grid-make-label
                              (list x (- minY (* 1.8 txtH)) zVal)
                              (strcat "E " (rtos x 2 2))
                              txtH
                              1
                            )
                            (setq lbls (1+ lbls))
                          )
                          (foreach y ys
                            (sds:grid-make-label
                              (list (- minX (* 1.0 txtH)) y zVal)
                              (strcat "N " (rtos y 2 2))
                              txtH
                              2
                            )
                            (setq lbls (1+ lbls))
                          )
                          (princ (strcat "\nSDSGRID: Created " (itoa ticks)
                                         " cross-tick(s) and " (itoa lbls) " label(s)."))
                        )
                      )
                    )
                  )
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
