; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R008
; Command : C:SDSPLREV
; Title   : Reverse lightweight polyline direction
; Usage   : Run SDSPLREV and select unlocked LWPOLYLINE entities to reverse
;           their vertex order while preserving exact segment geometry.
(vl-load-com)

(defun sds:plrev-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun sds:plrev-parse (edata / header verts trailer in-verts cur-pt sw ew bulge pair code)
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
          (setq verts  (cons (list cur-pt sw ew bulge) verts)
                cur-pt nil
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

(defun sds:plrev-reverse-verts (verts closed-p / n rev-pts k src-idx src-v out)
  (setq n       (length verts)
        rev-pts (reverse (mapcar 'car verts))
        out     nil
        k       0
  )
  (while (< k n)
    (if (< k (- n 1))
      (progn
        (setq src-idx (- n 2 k)
              src-v   (nth src-idx verts)
              out     (cons (list (nth k rev-pts)
                                  (nth 2 src-v)
                                  (nth 1 src-v)
                                  (- (nth 3 src-v)))
                            out)
        )
      )
      (if closed-p
        (progn
          (setq src-v (nth (- n 1) verts)
                out   (cons (list (nth k rev-pts)
                                  (nth 2 src-v)
                                  (nth 1 src-v)
                                  (- (nth 3 src-v)))
                            out)
          )
        )
        (setq out (cons (list (nth k rev-pts) 0.0 0.0 0.0) out))
      )
    )
    (setq k (+ k 1))
  )
  (reverse out)
)

(defun sds:plrev-build-verts (verts / out v pt)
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

(defun C:SDSPLREV ( / *error* old-cmdecho undo-flag ss i n ent edata lay
                      parts header verts trailer flg closed-p rev-verts
                      new-edata rev-cnt lock-cnt deg-cnt sds-undo-doc)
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
      (princ (strcat "\nSDSPLREV error: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO"))
  (if old-cmdecho (setvar "CMDECHO" 0))
  (setq undo-flag nil
        rev-cnt   0
        lock-cnt  0
        deg-cnt   0
  )

  (princ "\nSelect lightweight polylines to reverse: ")
  (setq ss (ssget '((0 . "LWPOLYLINE"))))
  (if (null ss)
    (princ "\nNo lightweight polylines selected.")
    (progn
      (setq i 0
            n (sslength ss)
      )
      (while (< i n)
        (setq ent   (ssname ss i)
              edata (entget ent)
              lay   (cdr (assoc 8 edata))
        )
        (if (sds:plrev-layer-locked-p lay)
          (setq lock-cnt (+ lock-cnt 1))
          (progn
            (setq parts   (sds:plrev-parse edata)
                  header  (nth 0 parts)
                  verts   (nth 1 parts)
                  trailer (nth 2 parts)
            )
            (if (< (length verts) 2)
              (setq deg-cnt (+ deg-cnt 1))
              (progn
                (setq flg       (if (assoc 70 edata) (cdr (assoc 70 edata)) 0)
                      closed-p  (= 1 (logand flg 1))
                      rev-verts (sds:plrev-reverse-verts verts closed-p)
                      new-edata (append header (sds:plrev-build-verts rev-verts) trailer)
                )
                (if (not undo-flag)
                  (progn
                    (vla-StartUndoMark sds-undo-doc)
                    (setq undo-flag T)
                  )
                )
                (if (entmod new-edata)
                  (setq rev-cnt (+ rev-cnt 1))
                )
              )
            )
          )
        )
        (setq i (+ i 1))
      )
      (if undo-flag
        (progn
          (setq undo-flag nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        )
      )
      (princ (strcat "\nReversed " (itoa rev-cnt) " polyline(s)."
                     (if (> lock-cnt 0)
                       (strcat " Skipped " (itoa lock-cnt) " on locked layer(s).")
                       ""
                     )
                     (if (> deg-cnt 0)
                       (strcat " Skipped " (itoa deg-cnt) " degenerate polyline(s).")
                       ""
                     )))
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
