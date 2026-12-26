;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSBLKBP — Shift block definition base point without moving existing insertions
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:blkbp-locked-p (layName / rec flg)
  (setq rec (tblsearch "LAYER" layName))
  (if rec
    (progn
      (setq flg (cdr (assoc 70 rec)))
      (and (= (type flg) 'INT) (/= (logand flg 4) 0))
    )
    nil
  )
)

(defun sds:blkbp-xref-p (blkRec / flg pathPair)
  (setq flg      (if (assoc 70 blkRec) (cdr (assoc 70 blkRec)) 0)
        pathPair (assoc 1 blkRec)
  )
  (or (/= (logand flg 4) 0)
      (/= (logand flg 8) 0)
      (and pathPair (= (type (cdr pathPair)) 'STR) (/= (cdr pathPair) ""))
  )
)

(defun sds:blkbp-shift-pt (pt dx dy)
  (if (caddr pt)
    (list (+ (car pt) dx) (+ (cadr pt) dy) (caddr pt))
    (list (+ (car pt) dx) (+ (cadr pt) dy))
  )
)

(defun sds:blkbp-shift-ent (en dx dy / ed et hJust vJust aligned newEd)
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
                   (cons (car pr) (sds:blkbp-shift-pt (cdr pr) dx dy))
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
                   (cons 10 (sds:blkbp-shift-pt (cdr pr) dx dy))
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
                   (cons (car pr) (sds:blkbp-shift-pt (cdr pr) dx dy))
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
                   (cons (car pr) (sds:blkbp-shift-pt (cdr pr) dx dy))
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
                   (cons (car pr) (sds:blkbp-shift-pt (cdr pr) dx dy))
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
                   (cons 10 (sds:blkbp-shift-pt (cdr pr) dx dy))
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

(defun sds:blkbp-shift-def (blkRec dx dy / sub cnt)
  (setq sub (cdr (assoc -2 blkRec))
        cnt 0
  )
  (while sub
    (if (sds:blkbp-shift-ent sub dx dy)
      (setq cnt (1+ cnt))
    )
    (setq sub (entnext sub))
  )
  cnt
)

(defun sds:blkbp-shift-inserts (blkName dxL dyL / targetUp en ed sxi syi roti c s dIx dIy oldPt newPt cnt)
  (setq targetUp (strcase blkName)
        en       (entnext)
        cnt      0
  )
  (while en
    (setq ed (entget en))
    (if (and ed
             (= (cdr (assoc 0 ed)) "INSERT")
             (= (strcase (cdr (assoc 2 ed))) targetUp)
             (not (sds:blkbp-locked-p (cdr (assoc 8 ed))))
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
              newPt (sds:blkbp-shift-pt oldPt dIx dIy)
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

(defun C:SDSBLKBP ( / *error* old-ce sds-undo-doc undo-on pick ed blkName blkRec
                      insPt sx sy rot pNewRaw pNew dWx dWy c s ux uy dxL dyL
                      defCnt insCnt)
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
      (princ (strcat "\nSDSBLKBP error: " msg))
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
     (princ "\nSDSBLKBP: No block selected.")
    )
    ((progn
       (setq ed (entget (car pick)))
       (or (null ed) (/= (cdr (assoc 0 ed)) "INSERT"))
     )
     (princ "\nSDSBLKBP: Selected entity is not a block INSERT.")
    )
    ((null (setq blkRec (tblsearch "BLOCK" (setq blkName (cdr (assoc 2 ed))))))
     (princ (strcat "\nSDSBLKBP: Block definition '" blkName "' not found."))
    )
    ((sds:blkbp-xref-p blkRec)
     (princ (strcat "\nSDSBLKBP: Cannot redefine base point of Xref '" blkName "'."))
    )
    ((progn
       (setq sx (if (assoc 41 ed) (cdr (assoc 41 ed)) 1.0)
             sy (if (assoc 42 ed) (cdr (assoc 42 ed)) 1.0)
       )
       (or (< (abs sx) 1e-9) (< (abs sy) 1e-9))
     )
     (princ "\nSDSBLKBP: Cannot compute base shift for zero-scale block reference.")
    )
    (T
     (setq pNewRaw (getpoint "\nSpecify new base point: "))
     (if (null pNewRaw)
       (princ "\nSDSBLKBP: Cancelled.")
       (progn
         (setq pNew  (trans pNewRaw 1 0)
               insPt (cdr (assoc 10 ed))
               rot   (if (assoc 50 ed) (cdr (assoc 50 ed)) 0.0)
               dWx   (- (car pNew) (car insPt))
               dWy   (- (cadr pNew) (cadr insPt))
               c     (cos rot)
               s     (sin rot)
               ux    (+ (* dWx c) (* dWy s))
               uy    (+ (* (- dWx) s) (* dWy c))
               dxL   (/ ux sx)
               dyL   (/ uy sy)
         )
         (vla-StartUndoMark sds-undo-doc)
         (setq undo-on T
               defCnt  (sds:blkbp-shift-def blkRec (- dxL) (- dyL))
               insCnt  (sds:blkbp-shift-inserts blkName dxL dyL)
         )
         (princ
           (strcat
             "\nSDSBLKBP: Shifted base point of '"
             blkName
             "' ("
             (itoa defCnt)
             " definition entity(ies), "
             (itoa insCnt)
             " insertion(s) preserved)."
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
