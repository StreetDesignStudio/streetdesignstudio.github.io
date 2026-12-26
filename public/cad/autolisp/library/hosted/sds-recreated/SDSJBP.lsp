;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSJBP — Recenter block base point to bounding-box Center or BottomCenter
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:jbp-locked-p (layName / rec flg)
  (setq rec (tblsearch "LAYER" layName))
  (if rec
    (progn
      (setq flg (cdr (assoc 70 rec)))
      (and (= (type flg) 'INT) (/= (logand flg 4) 0))
    )
    nil
  )
)

(defun sds:jbp-xref-p (blkRec / flg pathPair)
  (setq flg      (if (assoc 70 blkRec) (cdr (assoc 70 blkRec)) 0)
        pathPair (assoc 1 blkRec)
  )
  (or (/= (logand flg 4) 0)
      (/= (logand flg 8) 0)
      (and pathPair (= (type (cdr pathPair)) 'STR) (/= (cdr pathPair) ""))
  )
)

(defun sds:jbp-grow-bbox (bbox x y)
  (if (null bbox)
    (list x x y y)
    (list
      (min (car bbox) x)
      (max (cadr bbox) x)
      (min (caddr bbox) y)
      (max (cadddr bbox) y)
    )
  )
)

(defun sds:jbp-arc-bbox (bbox cx cy r a1 a2 / twoPi sweep diff ang)
  (setq twoPi (* 2.0 pi)
        sweep (rem (- a2 a1) twoPi)
  )
  (if (<= sweep 0.0) (setq sweep (+ sweep twoPi)))
  (setq bbox (sds:jbp-grow-bbox bbox (+ cx (* r (cos a1))) (+ cy (* r (sin a1))))
        bbox (sds:jbp-grow-bbox bbox (+ cx (* r (cos a2))) (+ cy (* r (sin a2))))
  )
  (foreach ang (list 0.0 (* 0.5 pi) pi (* 1.5 pi))
    (setq diff (rem (- ang a1) twoPi))
    (if (< diff 0.0) (setq diff (+ diff twoPi)))
    (if (<= diff (+ sweep 1e-9))
      (setq bbox (sds:jbp-grow-bbox bbox (+ cx (* r (cos ang))) (+ cy (* r (sin ang)))))
    )
  )
  bbox
)

(defun sds:jbp-calc-bbox (blkRec / sub ed et bbox p r a1 a2 pr)
  (setq sub  (cdr (assoc -2 blkRec))
        bbox nil
  )
  (while sub
    (setq ed (entget sub))
    (if ed
      (progn
        (setq et (cdr (assoc 0 ed)))
        (cond
          ((= et "LINE")
           (setq p    (cdr (assoc 10 ed))
                 bbox (sds:jbp-grow-bbox bbox (car p) (cadr p))
                 p    (cdr (assoc 11 ed))
                 bbox (sds:jbp-grow-bbox bbox (car p) (cadr p))
           )
          )
          ((= et "CIRCLE")
           (setq p    (cdr (assoc 10 ed))
                 r    (cdr (assoc 40 ed))
                 bbox (sds:jbp-grow-bbox bbox (- (car p) r) (- (cadr p) r))
                 bbox (sds:jbp-grow-bbox bbox (+ (car p) r) (+ (cadr p) r))
           )
          )
          ((= et "ARC")
           (setq p    (cdr (assoc 10 ed))
                 r    (cdr (assoc 40 ed))
                 a1   (cdr (assoc 50 ed))
                 a2   (cdr (assoc 51 ed))
                 bbox (sds:jbp-arc-bbox bbox (car p) (cadr p) r a1 a2)
           )
          )
          ((= et "LWPOLYLINE")
           (foreach pr ed
             (if (= (car pr) 10)
               (setq bbox (sds:jbp-grow-bbox bbox (cadr pr) (caddr pr)))
             )
           )
          )
          ((= et "SPLINE")
           (foreach pr ed
             (if (member (car pr) '(10 11))
               (setq bbox (sds:jbp-grow-bbox bbox (cadr pr) (caddr pr)))
             )
           )
          )
          ((member et '("SOLID" "3DFACE" "TRACE"))
           (foreach pr ed
             (if (member (car pr) '(10 11 12 13))
               (setq bbox (sds:jbp-grow-bbox bbox (cadr pr) (caddr pr)))
             )
           )
          )
          ((member et '("POINT" "TEXT" "MTEXT" "ATTDEF" "INSERT" "ELLIPSE" "VERTEX"))
           (if (setq pr (assoc 10 ed))
             (setq bbox (sds:jbp-grow-bbox bbox (cadr pr) (caddr pr)))
           )
          )
        )
      )
    )
    (setq sub (entnext sub))
  )
  bbox
)

(defun sds:jbp-shift-pt (pt dx dy)
  (if (caddr pt)
    (list (+ (car pt) dx) (+ (cadr pt) dy) (caddr pt))
    (list (+ (car pt) dx) (+ (cadr pt) dy))
  )
)

(defun sds:jbp-shift-ent (en dx dy / ed et hJust vJust aligned newEd)
  (setq ed (entget en))
  (if ed
    (progn
      (setq et (cdr (assoc 0 ed)))
      (cond
        ((= et "LINE")
         (setq newEd
           (mapcar
             (function
               (lambda (pr)
                 (if (member (car pr) '(10 11))
                   (cons (car pr) (sds:jbp-shift-pt (cdr pr) dx dy))
                   pr
                 )
               )
             )
             ed
           )
         )
         (entmod newEd)
         T
        )
        ((= et "LWPOLYLINE")
         (setq newEd
           (mapcar
             (function
               (lambda (pr)
                 (if (= (car pr) 10)
                   (cons 10 (sds:jbp-shift-pt (cdr pr) dx dy))
                   pr
                 )
               )
             )
             ed
           )
         )
         (entmod newEd)
         T
        )
        ((= et "SPLINE")
         (setq newEd
           (mapcar
             (function
               (lambda (pr)
                 (if (member (car pr) '(10 11))
                   (cons (car pr) (sds:jbp-shift-pt (cdr pr) dx dy))
                   pr
                 )
               )
             )
             ed
           )
         )
         (entmod newEd)
         T
        )
        ((member et '("SOLID" "3DFACE" "TRACE"))
         (setq newEd
           (mapcar
             (function
               (lambda (pr)
                 (if (member (car pr) '(10 11 12 13))
                   (cons (car pr) (sds:jbp-shift-pt (cdr pr) dx dy))
                   pr
                 )
               )
             )
             ed
           )
         )
         (entmod newEd)
         T
        )
        ((member et '("TEXT" "ATTDEF"))
         (setq hJust   (if (assoc 72 ed) (cdr (assoc 72 ed)) 0)
               vJust   (if (= et "ATTDEF")
                         (if (assoc 74 ed) (cdr (assoc 74 ed)) 0)
                         (if (assoc 73 ed) (cdr (assoc 73 ed)) 0)
                       )
               aligned (or (/= hJust 0) (/= vJust 0))
               newEd
           (mapcar
             (function
               (lambda (pr)
                 (if (or (= (car pr) 10) (and aligned (= (car pr) 11)))
                   (cons (car pr) (sds:jbp-shift-pt (cdr pr) dx dy))
                   pr
                 )
               )
             )
             ed
           )
         )
         (entmod newEd)
         T
        )
        ((member et '("CIRCLE" "ARC" "MTEXT" "POINT" "INSERT" "ELLIPSE" "VERTEX" "RAY" "XLINE"))
         (setq newEd
           (mapcar
             (function
               (lambda (pr)
                 (if (= (car pr) 10)
                   (cons 10 (sds:jbp-shift-pt (cdr pr) dx dy))
                   pr
                 )
               )
             )
             ed
           )
         )
         (entmod newEd)
         T
        )
        (T nil)
      )
    )
    nil
  )
)

(defun sds:jbp-shift-def (blkRec dx dy / sub cnt)
  (setq sub (cdr (assoc -2 blkRec))
        cnt 0
  )
  (while sub
    (if (sds:jbp-shift-ent sub dx dy)
      (setq cnt (1+ cnt))
    )
    (setq sub (entnext sub))
  )
  cnt
)

(defun sds:jbp-shift-inserts (blkName dxL dyL / targetUp en ed sxi syi roti c s dIx dIy oldPt newPt cnt)
  (setq targetUp (strcase blkName)
        en       (entnext)
        cnt      0
  )
  (while en
    (setq ed (entget en))
    (if (and ed
             (= (cdr (assoc 0 ed)) "INSERT")
             (= (strcase (cdr (assoc 2 ed))) targetUp)
             (not (sds:jbp-locked-p (cdr (assoc 8 ed))))
        )
      (progn
        (setq sxi   (if (assoc 41 ed) (cdr (assoc 41 ed)) 1.0)
              syi   (if (assoc 42 ed) (cdr (assoc 42 ed)) 1.0)
              roti  (if (assoc 50 ed) (cdr (assoc 50 ed)) 0.0)
              c     (cos roti)
              s     (sin roti)
              dIx   (- (* sxi dxL c) (* syi dyL s))
              dIy   (+ (* sxi dxL s) (* syi dyL c))
              oldPt (cdr (assoc 10 ed))
              newPt (sds:jbp-shift-pt oldPt dIx dIy)
        )
        (entmod (subst (cons 10 newPt) (assoc 10 ed) ed))
        (entupd en)
        (setq cnt (1+ cnt))
      )
    )
    (setq en (entnext en))
  )
  cnt
)

(defun C:SDSJBP ( / *error* old-ce sds-undo-doc undo-on pick ed blkName blkRec
                    bbox anchor dxL dyL defCnt insCnt)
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
      (princ (strcat "\nSDSJBP error: " msg))
    )
    (princ)
  )

  (setq old-ce       (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on      nil
  )
  (setvar "CMDECHO" 0)

  (setq pick (entsel "\nSelect sample block reference: "))
  (cond
    ((null pick)
     (princ "\nSDSJBP: No block selected.")
    )
    ((progn
       (setq ed (entget (car pick)))
       (or (null ed) (/= (cdr (assoc 0 ed)) "INSERT"))
     )
     (princ "\nSDSJBP: Selected entity is not a block INSERT.")
    )
    ((null (setq blkRec (tblsearch "BLOCK" (setq blkName (cdr (assoc 2 ed))))))
     (princ (strcat "\nSDSJBP: Block definition '" blkName "' not found."))
    )
    ((sds:jbp-xref-p blkRec)
     (princ (strcat "\nSDSJBP: Cannot justify base point of Xref '" blkName "'."))
    )
    ((null (setq bbox (sds:jbp-calc-bbox blkRec)))
     (princ (strcat "\nSDSJBP: Block '" blkName "' has no measurable geometry."))
    )
    (T
     (initget "Center BottomCenter")
     (setq anchor (getkword "\nBase point anchor [Center/BottomCenter] <Center>: "))
     (if (or (null anchor) (= anchor "")) (setq anchor "Center"))
     (setq dxL (* 0.5 (+ (car bbox) (cadr bbox)))
           dyL (if (= anchor "BottomCenter")
                 (caddr bbox)
                 (* 0.5 (+ (caddr bbox) (cadddr bbox)))
               )
     )
     (vla-StartUndoMark sds-undo-doc)
     (setq undo-on T
           defCnt  (sds:jbp-shift-def blkRec (- dxL) (- dyL))
           insCnt  (sds:jbp-shift-inserts blkName dxL dyL)
     )
     (princ
       (strcat
         "\nSDSJBP: Recentered '"
         blkName
         "' to "
         anchor
         " ("
         (itoa defCnt)
         " definition entity(ies), "
         (itoa insCnt)
         " insertion(s) preserved)."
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
