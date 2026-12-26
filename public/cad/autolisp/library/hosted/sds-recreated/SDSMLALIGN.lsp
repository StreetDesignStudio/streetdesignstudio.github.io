;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSMLALIGN — Align multileader landing points cleanly along an X axis with even Y spacing
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:mlaln-locked-p (ent / ed lay tbl flg)
  (setq ed (entget ent)
        lay (cdr (assoc 8 ed))
        tbl (if lay (tblsearch "LAYER" lay) nil)
        flg (if tbl (cdr (assoc 70 tbl)) 0)
  )
  (/= (logand flg 4) 0)
)

(defun sds:mlaln-dot (p v / pz vz)
  (setq pz (if (caddr p) (caddr p) 0.0)
        vz (if (caddr v) (caddr v) 0.0)
  )
  (+ (* (car p) (car v)) (* (cadr p) (cadr v)) (* pz vz))
)

(defun sds:mlaln-insert-desc (item sorted / head tail done)
  (setq head nil tail sorted done nil)
  (while (and tail (not done))
    (if (> (car item) (car (car tail)))
      (setq done T)
      (setq head (cons (car tail) head)
            tail (cdr tail)
      )
    )
  )
  (append (reverse head) (cons item tail))
)

(defun sds:mlaln-update (ent targetPt / obj vRes rawArr pts n len newPts idx sa res)
  (setq obj (vlax-ename->vla-object ent)
        vRes (vl-catch-all-apply 'vla-GetLeaderLineVertices (list obj 0)))
  (if (and (not (vl-catch-all-error-p vRes)) vRes)
    (progn
      (setq rawArr (if (= (type vRes) 'VARIANT) (vlax-variant-value vRes) vRes)
            pts (vl-catch-all-apply 'vlax-safearray->list (list rawArr)))
      (if (and (not (vl-catch-all-error-p pts)) (listp pts) (>= (length pts) 6))
        (progn
          (setq len (length pts)
                newPts nil
                idx 0)
          (while (< idx (- len 3))
            (setq newPts (cons (float (nth idx pts)) newPts)
                  idx (1+ idx))
          )
          (setq newPts (append (reverse newPts)
                               (list (float (car targetPt))
                                     (float (cadr targetPt))
                                     (float (if (caddr targetPt) (caddr targetPt) 0.0))))
                sa (vlax-make-safearray vlax-vbDouble (cons 0 (1- (length newPts)))))
          (vlax-safearray-fill sa newPts)
          (setq res (vl-catch-all-apply 'vla-SetLeaderLineVertices (list obj 0 (vlax-make-variant sa))))
          (not (vl-catch-all-error-p res))
        )
        nil
      )
    )
    nil
  )
)

(defun C:SDSMLALIGN (/ *error* old-ce sds-undo-doc undo-on ss pTopU pTopW spacing uy i ent ed pCur yKey items idx item targetPt cnt)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )
  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vl-catch-all-apply 'vla-StartUndoMark (list sds-undo-doc))
  (setq undo-on T)

  (princ "\nSelect MULTILEADER entities to align: ")
  (setq ss (ssget '((0 . "MULTILEADER"))))
  (if ss
    (progn
      (setq pTopU (getpoint "\nPick top alignment anchor point: "))
      (if pTopU
        (progn
          (setq pTopW (trans pTopU 1 0))
          (initget 6)
          (setq spacing (getreal "\nVertical row spacing <6.0>: "))
          (if (null spacing) (setq spacing 6.0))
          (if (> spacing 0.0)
            (progn
              (setq uy (trans '(0.0 1.0 0.0) 1 0 T)
                    i 0
                    items nil
              )
              (while (< i (sslength ss))
                (setq ent (ssname ss i))
                (if (not (sds:mlaln-locked-p ent))
                  (progn
                    (setq ed (entget ent)
                          pCur (if (assoc 12 ed) (cdr (assoc 12 ed)) (cdr (assoc 10 ed)))
                    )
                    (if pCur
                      (progn
                        (setq yKey (sds:mlaln-dot pCur uy)
                              items (sds:mlaln-insert-desc (list yKey ent) items)
                        )
                      )
                    )
                  )
                )
                (setq i (1+ i))
              )
              (setq idx 0 cnt 0)
              (foreach item items
                (setq targetPt
                  (list
                    (- (car pTopW) (* (car uy) (* idx spacing)))
                    (- (cadr pTopW) (* (cadr uy) (* idx spacing)))
                    (- (caddr pTopW) (* (caddr uy) (* idx spacing)))
                  )
                )
                (if (sds:mlaln-update (cadr item) targetPt)
                  (setq cnt (1+ cnt))
                )
                (setq idx (1+ idx))
              )
              (princ (strcat "\nSDSMLALIGN: Aligned " (itoa cnt) " multileader(s)."))
            )
            (princ "\nSDSMLALIGN: Spacing must be greater than zero.")
          )
        )
        (princ "\nSDSMLALIGN: Cancelled.")
      )
    )
    (princ "\nSDSMLALIGN: No multileaders selected.")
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
