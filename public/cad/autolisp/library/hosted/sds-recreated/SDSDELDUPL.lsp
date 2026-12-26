; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R020
; Command : C:SDSDELDUPL
; Title   : Remove exact duplicate LINE entities
; Usage   : Run SDSDELDUPL and select LINE entities to erase exact unlocked
;           duplicates sharing identical endpoints (ignoring direction, 1e-4 tol).
(vl-load-com)

(defun sds:deldupl-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun sds:deldupl-fmt (v / s)
  (setq v (float v))
  (if (< (abs v) 5e-5)
    (setq v 0.0)
  )
  (setq s (rtos v 2 4))
  (if (= s "-0.0000") "0.0000" s)
)

(defun sds:deldupl-pt-key (pt / sx sy sz)
  (setq sx (sds:deldupl-fmt (car pt))
        sy (sds:deldupl-fmt (cadr pt))
        sz (sds:deldupl-fmt (if (caddr pt) (caddr pt) 0.0))
  )
  (list
    (list (atof sx) (atof sy) (atof sz))
    (strcat sx "," sy "," sz)
  )
)

(defun sds:deldupl-pt-less-p (a b)
  (cond
    ((< (car a) (car b)) T)
    ((> (car a) (car b)) nil)
    ((< (cadr a) (cadr b)) T)
    ((> (cadr a) (cadr b)) nil)
    ((< (caddr a) (caddr b)) T)
    (T nil)
  )
)

(defun sds:deldupl-line-sig (p1 p2 / k1 k2)
  (setq k1 (sds:deldupl-pt-key p1)
        k2 (sds:deldupl-pt-key p2)
  )
  (if (sds:deldupl-pt-less-p (car k1) (car k2))
    (strcat (cadr k1) "|" (cadr k2))
    (strcat (cadr k2) "|" (cadr k1))
  )
)

(defun C:SDSDELDUPL ( / *error* old-cmdecho old-dimzin undo-flag ss i n ent
                        edata lay p1 p2 sig seen del-list del-ent del-cnt lock-cnt sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-dimzin (setvar "DIMZIN" old-dimzin))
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
      (princ (strcat "\nSDSDELDUPL error: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        old-dimzin  (getvar "DIMZIN")
        undo-flag   nil
        seen        nil
        del-list    nil
        del-cnt     0
        lock-cnt    0
  )
  (if old-cmdecho (setvar "CMDECHO" 0))
  (if old-dimzin (setvar "DIMZIN" 0))

  (princ "\nSelect LINE entities to deduplicate: ")
  (setq ss (ssget '((0 . "LINE"))))
  (if (null ss)
    (princ "\nNo LINE entities selected.")
    (progn
      (setq i 0
            n (sslength ss)
      )
      (while (< i n)
        (setq ent   (ssname ss i)
              edata (entget ent)
              lay   (cdr (assoc 8 edata))
        )
        (if (sds:deldupl-layer-locked-p lay)
          (setq lock-cnt (+ lock-cnt 1))
          (progn
            (setq p1 (cdr (assoc 10 edata))
                  p2 (cdr (assoc 11 edata))
            )
            (if (and p1 p2)
              (progn
                (setq sig (sds:deldupl-line-sig p1 p2))
                (if (member sig seen)
                  (setq del-list (cons ent del-list))
                  (setq seen (cons sig seen))
                )
              )
            )
          )
        )
        (setq i (+ i 1))
      )
      (if del-list
        (progn
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-flag T)
          (foreach del-ent (reverse del-list)
            (if (entdel del-ent)
              (setq del-cnt (+ del-cnt 1))
            )
          )
          (setq undo-flag nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        )
      )
      (princ (strcat "\nRemoved " (itoa del-cnt) " duplicate LINE entity(ies)."
                     (if (> lock-cnt 0)
                       (strcat " Skipped " (itoa lock-cnt) " on locked layer(s).")
                       ""
                     )))
    )
  )

  (if old-dimzin (setvar "DIMZIN" old-dimzin))
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
