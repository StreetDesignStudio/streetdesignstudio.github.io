; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R003
; Command : C:SDSADDVTX
; Title   : Insert vertex into lightweight polyline
; Usage   : Run SDSADDVTX, select an unlocked LWPOLYLINE, and pick a point to
;           insert a new vertex at the closest point along the polyline.

(vl-load-com)

(defun sds:addvtx-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun sds:addvtx-tan (a)
  (/ (sin a) (cos a))
)

(defun sds:addvtx-split-lwpoly (edata / header verts trailer in-verts cur-pt sw ew bulge pair code)
  (setq header   nil
        verts    nil
        trailer  nil
        in-verts nil
        cur-pt   nil
        sw       0.0
        ew       0.0
        bulge    0.0
  )
  (foreach pair edata
    (setq code (car pair))
    (cond
      ((= code 10)
        (if cur-pt
          (setq verts (cons (list cur-pt sw ew bulge) verts))
        )
        (setq in-verts T
              cur-pt   (list (float (cadr pair)) (float (caddr pair)))
              sw       0.0
              ew       0.0
              bulge    0.0
        )
      )
      ((and in-verts (= code 40)) (setq sw (float (cdr pair))))
      ((and in-verts (= code 41)) (setq ew (float (cdr pair))))
      ((and in-verts (= code 42)) (setq bulge (float (cdr pair))))
      ((and in-verts (= code 91)) nil)
      ((not in-verts)
        (setq header (cons pair header))
      )
      (T
        (if cur-pt
          (progn
            (setq verts  (cons (list cur-pt sw ew bulge) verts)
                  cur-pt nil
            )
          )
        )
        (setq trailer (cons pair trailer))
      )
    )
  )
  (if cur-pt
    (setq verts (cons (list cur-pt sw ew bulge) verts))
  )
  (list (reverse header) (reverse verts) (reverse trailer))
)

(defun sds:addvtx-build-verts (verts / out v pt)
  (setq out nil)
  (foreach v verts
    (setq pt  (car v)
          out (append out
                      (list
                        (list 10 (float (car pt)) (float (cadr pt)))
                        (cons 40 (float (nth 1 v)))
                        (cons 41 (float (nth 2 v)))
                        (cons 42 (float (nth 3 v)))
                      ))
    )
  )
  out
)

(defun C:SDSADDVTX ( / *error* old-cmdecho undo-flag sel ent edata lay pt cpt
                       param parts header verts trailer n idx frac norm ocs-pt
                       new-pt new-verts k cur-v sw ew bulge b1 b2 mw theta
                       new-header new-edata sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and msg
             (not (member (strcase msg)
                          '("FUNCTION CANCELLED" "QUIT / EXIT ABORT" "CONSOLE BREAK"))))
      (princ (strcat "\nSDSADDVTX error: " msg))
    )
    (princ)
  )

  (vl-load-com)
  (setq old-cmdecho (getvar "CMDECHO"))
  (if old-cmdecho (setvar "CMDECHO" 0))
  (setq undo-flag nil)

  (setq sel (entsel "\nSelect lightweight polyline: "))
  (cond
    ((null sel)
      (princ "\nNo entity selected.")
    )
    ((progn
       (setq ent   (car sel)
             edata (entget ent)
             lay   (cdr (assoc 8 edata))
       )
       (/= (cdr (assoc 0 edata)) "LWPOLYLINE")
     )
      (princ "\nSelected entity is not an LWPOLYLINE.")
    )
    ((sds:addvtx-layer-locked-p lay)
      (princ (strcat "\nLayer \"" lay "\" is locked; polyline not modified."))
    )
    ((null (setq pt (getpoint "\nSpecify location for new vertex: ")))
      (princ "\nCancelled.")
    )
    (T
      (setq pt (trans pt 1 0))
      (setq cpt (vlax-curve-getClosestPointTo ent pt))
      (if cpt
        (setq param (vlax-curve-getParamAtPoint ent cpt))
        (setq param nil)
      )
      (if (or (null cpt) (null param))
        (princ "\nCould not project point onto polyline.")
        (progn
          (setq parts   (sds:addvtx-split-lwpoly edata)
                header  (nth 0 parts)
                verts   (nth 1 parts)
                trailer (nth 2 parts)
                n       (length verts)
          )
          (if (< n 1)
            (princ "\nPolyline contains no vertices.")
            (progn
              (setq idx  (fix param)
                    frac (- (float param) (float idx))
              )
              (if (< idx 0) (setq idx 0 frac 0.0))
              (if (>= idx n) (setq idx (- n 1) frac 1.0))
              (if (< frac 0.0) (setq frac 0.0))
              (if (> frac 1.0) (setq frac 1.0))

              (setq norm (cdr (assoc 210 edata)))
              (if (and norm
                       (or (> (abs (car norm)) 1e-6)
                           (> (abs (cadr norm)) 1e-6)
                           (< (caddr norm) 0.0)))
                (setq ocs-pt (trans cpt 0 ent))
                (setq ocs-pt cpt)
              )
              (setq new-pt    (list (float (car ocs-pt)) (float (cadr ocs-pt)))
                    new-verts nil
                    k         0
              )
              (foreach cur-v verts
                (if (= k idx)
                  (progn
                    (setq sw    (nth 1 cur-v)
                          ew    (nth 2 cur-v)
                          bulge (nth 3 cur-v)
                          mw    (+ sw (* frac (- ew sw)))
                    )
                    (if (> (abs bulge) 1e-12)
                      (setq theta (atan bulge)
                            b1    (sds:addvtx-tan (* frac theta))
                            b2    (sds:addvtx-tan (* (- 1.0 frac) theta))
                      )
                      (setq b1 0.0
                            b2 0.0
                      )
                    )
                    (setq new-verts (cons (list (car cur-v) sw mw b1) new-verts)
                          new-verts (cons (list new-pt mw ew b2) new-verts)
                    )
                  )
                  (setq new-verts (cons cur-v new-verts))
                )
                (setq k (+ k 1))
              )
              (setq new-verts (reverse new-verts))
              (if (assoc 90 header)
                (setq new-header (subst (cons 90 (length new-verts)) (assoc 90 header) header))
                (setq new-header (append header (list (cons 90 (length new-verts)))))
              )
              (setq new-edata (append new-header (sds:addvtx-build-verts new-verts) trailer))
              (vla-StartUndoMark sds-undo-doc)
              (setq undo-flag T)
              (entmod new-edata)
              (setq undo-flag nil)
              (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
              (princ (strcat "\nInserted vertex; polyline now has " (itoa (length new-verts)) " vertices."))
            )
          )
        )
      )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
