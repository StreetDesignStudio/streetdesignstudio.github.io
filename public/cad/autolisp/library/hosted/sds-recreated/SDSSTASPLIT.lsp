;;; SDSSTASPLIT.lsp — Split a centerline polyline cleanly at an exact station value
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:stasplit-layer-locked-p (lay / rec)
  (setq rec (if (= (type lay) 'STR) (tblsearch "LAYER" lay)))
  (and rec (= 4 (logand 4 (cdr (assoc 70 rec)))))
)

(defun sds:stasplit-read-verts (ed / verts cur-p cur-b pair)
  (setq verts '()
        cur-p nil
        cur-b 0.0
  )
  (foreach pair ed
    (cond
      ((= (car pair) 10)
       (if cur-p (setq verts (cons (list cur-p cur-b) verts)))
       (setq cur-p (list (cadr pair) (caddr pair))
             cur-b 0.0
       )
      )
      ((and cur-p (= (car pair) 42))
       (setq cur-b (cdr pair))
      )
    )
  )
  (if cur-p (setq verts (cons (list cur-p cur-b) verts)))
  (reverse verts)
)

(defun sds:stasplit-sub-bulge (orig-b frac / delta sub-q)
  (if (<= (abs orig-b) 1e-9)
    0.0
    (progn
      (setq delta (* 4.0 (atan orig-b))
            sub-q (* 0.25 frac delta)
      )
      (/ (sin sub-q) (cos sub-q))
    )
  )
)

(defun sds:stasplit-build-dxf (src-ed verts / header tail v body)
  (setq header
        (append
          (list
            '(0 . "LWPOLYLINE")
            '(100 . "AcDbEntity")
            (assoc 8 src-ed)
          )
          (vl-remove nil
            (mapcar '(lambda (code) (assoc code src-ed)) '(6 62 48 370)))
          (list
            '(100 . "AcDbPolyline")
            (cons 90 (length verts))
            '(70 . 0)
          )
          (vl-remove nil
            (mapcar '(lambda (code) (assoc code src-ed)) '(43 38)))
        )
        body '()
  )
  (foreach v verts
    (setq body (cons (cons 10 (car v)) body)
          body (cons (cons 42 (cadr v)) body)
    )
  )
  (setq tail (if (assoc 210 src-ed) (list (assoc 210 src-ed)) '()))
  (append header (reverse body) tail)
)

(defun sds:stasplit-slice-verts (verts p-val split-pt2d / n near-idx seg-i frac
                                                          part-a part-b k v
                                                          b-orig b-a b-b)
  (setq n        (length verts)
        near-idx (fix (+ p-val 0.5))
        part-a   '()
        part-b   '()
  )
  (if (and (> near-idx 0) (< near-idx (1- n)) (< (abs (- p-val near-idx)) 1e-7))
    (progn
      (setq k 0)
      (while (< k near-idx)
        (setq part-a (cons (nth k verts) part-a)
              k      (1+ k)
        )
      )
      (setq part-a (cons (list (car (nth near-idx verts)) 0.0) part-a))
      (setq k near-idx)
      (while (< k n)
        (setq v (nth k verts))
        (if (= k (1- n))
          (setq part-b (cons (list (car v) 0.0) part-b))
          (setq part-b (cons v part-b))
        )
        (setq k (1+ k))
      )
    )
    (progn
      (setq seg-i  (min (- n 2) (max 0 (fix p-val)))
            frac   (- p-val seg-i)
            b-orig (cadr (nth seg-i verts))
            b-a    (sds:stasplit-sub-bulge b-orig frac)
            b-b    (sds:stasplit-sub-bulge b-orig (- 1.0 frac))
            k      0
      )
      (while (< k seg-i)
        (setq part-a (cons (nth k verts) part-a)
              k      (1+ k)
        )
      )
      (setq part-a (cons (list (car (nth seg-i verts)) b-a) part-a)
            part-a (cons (list split-pt2d 0.0) part-a)
            part-b (cons (list split-pt2d b-b) part-b)
            k      (1+ seg-i)
      )
      (while (< k n)
        (setq v (nth k verts))
        (if (= k (1- n))
          (setq part-b (cons (list (car v) 0.0) part-b))
          (setq part-b (cons v part-b))
        )
        (setq k (1+ k))
      )
    )
  )
  (cons (reverse part-a) (reverse part-b))
)

(defun C:SDSSTASPLIT (/ *error* old-echo undo-open sel pl-ent ed lay
                        total-len start-sta split-sta d-split p-wcs p-ocs
                        p-split2d p-val verts split-pair ent-a ent-b sds-undo-doc)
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
      (princ (strcat "\nSDSSTASPLIT error: " msg))
    )
    (princ)
  )

  (setq sel (entsel "\nSelect open centerline LWPOLYLINE: "))
  (cond
    ((null sel)
     (princ "\nNo polyline selected.")
    )
    ((/= "LWPOLYLINE" (cdr (assoc 0 (setq ed (entget (setq pl-ent (car sel)))))))
     (princ "\nSelected object must be an LWPOLYLINE.")
    )
    ((= 1 (logand 1 (if (cdr (assoc 70 ed)) (cdr (assoc 70 ed)) 0)))
     (princ "\nSelected polyline is closed; an open centerline LWPOLYLINE is required.")
    )
    ((sds:stasplit-layer-locked-p (setq lay (cdr (assoc 8 ed))))
     (princ (strcat "\nLayer \"" lay "\" is locked; unlock it before splitting."))
    )
    (t
     (setq total-len (vlax-curve-getDistAtParam
                       pl-ent (vlax-curve-getEndParam pl-ent)))
     (if (<= total-len 1e-6)
       (princ "\nSelected polyline has zero length.")
       (progn
         (setq start-sta (getreal "\nStarting station <0.0>: "))
         (if (null start-sta) (setq start-sta 0.0))
         (setq split-sta (getreal "\nSplit station: "))
         (if (null split-sta)
           (princ "\nSplit station is required.")
           (progn
             (setq d-split (- split-sta start-sta))
             (if (or (<= d-split 1e-6) (>= d-split (- total-len 1e-6)))
               (princ (strcat "\nSplit station must lie strictly between "
                              (rtos start-sta 2 2) " and "
                              (rtos (+ start-sta total-len) 2 2) "."))
               (progn
                 (setq p-wcs      (vlax-curve-getPointAtDist pl-ent d-split)
                       p-ocs      (trans p-wcs 0 pl-ent)
                       p-split2d  (list (car p-ocs) (cadr p-ocs))
                       p-val      (vlax-curve-getParamAtDist pl-ent d-split)
                       verts      (sds:stasplit-read-verts ed)
                       split-pair (sds:stasplit-slice-verts verts p-val p-split2d)
                 )
                 (setvar "CMDECHO" 0)
                 (vla-StartUndoMark sds-undo-doc)
                 (setq undo-open t
                       ent-a     (entmakex (sds:stasplit-build-dxf ed (car split-pair)))
                       ent-b     (entmakex (sds:stasplit-build-dxf ed (cdr split-pair)))
                 )
                 (if (and ent-a ent-b)
                   (progn
                     (entdel pl-ent)
                     (princ (strcat "\nSplit polyline at station "
                                    (rtos split-sta 2 2)
                                    " (Part A: " (rtos d-split 2 2)
                                    ", Part B: " (rtos (- total-len d-split) 2 2) ")."))
                   )
                   (progn
                     (if ent-a (entdel ent-a))
                     (if ent-b (entdel ent-b))
                     (princ "\nFailed to create split polyline segments; original preserved.")
                   )
                 )
                 (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                 (setq undo-open nil)
               )
             )
           )
         )
       )
     )
    )
  )

  (if old-echo (setvar "CMDECHO" old-echo))
  (princ)
)

(princ)
