; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R025
; Command : C:SDSALTXT
; Title   : Align text labels along X axis
; Usage   : Select TEXT and MTEXT entities and pick a reference alignment
;           point to align their X coordinates while preserving Y, Z,
;           height, rotation, and text content.
(vl-load-com)

(defun sds:altxt-layer-locked-p (lay / tbl flags)
  (if (and lay
           (= (type lay) 'STR)
           (setq tbl (tblsearch "LAYER" lay))
           (setq flags (cdr (assoc 70 tbl))))
    (= 4 (logand 4 flags))
    nil
  )
)

(defun C:SDSALTXT ( / *error* old-cmdecho undo-flag ss pt refX i ent edata
                      etype lay p10 p10u new10u new10w p11 p11u new11u new11w
                      h72 v73 new11x cnt skipped sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho
      (setvar "CMDECHO" old-cmdecho)
    )
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and msg
             (/= msg "")
             (not (member (strcase msg)
                          '("FUNCTION CANCELLED" "QUIT / EXIT ABORT" "CONSOLE BREAK"))))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        undo-flag   nil)
  (setvar "CMDECHO" 0)

  (princ "\nSelect TEXT and MTEXT entities to align: ")
  (setq ss (ssget '((0 . "TEXT,MTEXT"))))

  (if (and ss (> (sslength ss) 0))
    (progn
      (setq pt (getpoint "\nPick X alignment point: "))
      (if pt
        (progn
          (setq refX (float (car pt)))

          (vla-StartUndoMark sds-undo-doc)
          (setq undo-flag T
                i         0
                cnt       0
                skipped   0)

          (while (< i (sslength ss))
            (setq ent   (ssname ss i)
                  edata (entget ent)
                  etype (cdr (assoc 0 edata))
                  lay   (cdr (assoc 8 edata)))
            (if (sds:altxt-layer-locked-p lay)
              (setq skipped (1+ skipped))
              (progn
                (setq p10 (cdr (assoc 10 edata)))
                (if p10
                  (progn
                    (setq p10u   (trans p10 0 1)
                          new10u (list refX
                                       (float (cadr p10u))
                                       (if (caddr p10u) (float (caddr p10u)) 0.0))
                          new10w (trans new10u 1 0)
                          edata
                      (subst
                        (list 10
                              (float (car new10w))
                              (float (cadr new10w))
                              (if (caddr new10w) (float (caddr new10w)) 0.0))
                        (assoc 10 edata)
                        edata
                      )
                    )
                    (if (= etype "TEXT")
                      (progn
                        (setq h72 (cond ((cdr (assoc 72 edata))) (0))
                              v73 (cond ((cdr (assoc 73 edata))) (0)))
                        (if (and (or (/= h72 0) (/= v73 0))
                                 (setq p11 (cdr (assoc 11 edata))))
                          (progn
                            (setq p11u   (trans p11 0 1)
                                  new11x
                              (if (or (= h72 3) (= h72 5))
                                (+ (float (car p11u)) (- refX (float (car p10u))))
                                refX
                              )
                                  new11u (list new11x
                                               (float (cadr p11u))
                                               (if (caddr p11u) (float (caddr p11u)) 0.0))
                                  new11w (trans new11u 1 0)
                            )
                            (setq edata
                              (subst
                                (list 11
                                      (float (car new11w))
                                      (float (cadr new11w))
                                      (if (caddr new11w) (float (caddr new11w)) 0.0))
                                (assoc 11 edata)
                                edata
                              )
                            )
                          )
                        )
                      )
                    )
                    (if (entmod edata)
                      (setq cnt (1+ cnt))
                    )
                  )
                )
              )
            )
            (setq i (1+ i))
          )

          (if undo-flag
            (progn
              (setq undo-flag nil)
              (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
            )
          )

          (princ (strcat "\nAligned " (itoa cnt) " text entity(ies) to X = " (rtos refX 2 4) "."))
          (if (> skipped 0)
            (princ (strcat " Skipped " (itoa skipped) " on locked layer(s)."))
          )
        )
        (princ "\nNo alignment point picked. No changes made.")
      )
    )
    (princ "\nNo TEXT or MTEXT entities selected.")
  )

  (if old-cmdecho
    (setvar "CMDECHO" old-cmdecho)
  )
  (princ)
)

(princ)
