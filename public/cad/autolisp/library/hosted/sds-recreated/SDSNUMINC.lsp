; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R028
; Command : C:SDSNUMINC
; Title   : Sequential numbering text placement
; Usage   : Enter optional prefix, starting integer (default 1), and
;           increment step (default 1, supports negative steps), then
;           pick points to place sequential TEXT labels until Enter.
(vl-load-com)

(defun sds:numinc-layer-locked-p (lay / tbl flags)
  (if (and lay
           (= (type lay) 'STR)
           (setq tbl (tblsearch "LAYER" lay))
           (setq flags (cdr (assoc 70 tbl))))
    (= 4 (logand 4 flags))
    nil
  )
)

(defun sds:numinc-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun C:SDSNUMINC ( / *error* old-cmdecho undo-flag lay prefix startVal
                       stepVal currentVal pt ptW ucsRot txtHt labelStr cnt sds-undo-doc)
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
        undo-flag   nil
        lay         (cond ((getvar "CLAYER")) ("0")))
  (setvar "CMDECHO" 0)

  (if (sds:numinc-layer-locked-p lay)
    (princ (strcat "\nCurrent layer \"" lay "\" is locked. No text placed."))
    (progn
      (setq prefix (getstring T "\nPrefix text (Enter for none): "))
      (if (null prefix)
        (princ "\nCancelled. No text placed.")
        (progn
          (setq startVal (getint "\nStart number <1>: "))
          (if (null startVal)
            (setq startVal 1)
          )
          (setq stepVal (getint "\nIncrement step <1>: "))
          (if (null stepVal)
            (setq stepVal 1)
          )

          (setq currentVal startVal
                cnt        0
                ucsRot     (angle '(0.0 0.0 0.0) (trans '(1.0 0.0 0.0) 1 0 T))
                txtHt      (sds:numinc-textsize))
          (while (setq pt (getpoint
                            (strcat "\nPick insertion point for \""
                                    prefix (itoa currentVal)
                                    "\" (Enter to finish): ")))
            (if (not undo-flag)
              (progn
                (vla-StartUndoMark sds-undo-doc)
                (setq undo-flag T)
              )
            )
            (setq ptW      (trans pt 1 0)
                  labelStr (strcat prefix (itoa currentVal)))
            (if (entmakex
                  (list
                    (cons 0 "TEXT")
                    (cons 100 "AcDbEntity")
                    (cons 8 lay)
                    (cons 100 "AcDbText")
                    (list 10 (float (car ptW)) (float (cadr ptW))
                          (if (caddr ptW) (float (caddr ptW)) 0.0))
                    (cons 40 txtHt)
                    (cons 1 labelStr)
                    (cons 50 ucsRot)
                  )
                )
              (setq cnt (1+ cnt))
            )
            (setq currentVal (+ currentVal stepVal))
          )

          (if undo-flag
            (progn
              (setq undo-flag nil)
              (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
            )
          )

          (princ (strcat "\nPlaced " (itoa cnt) " numbered text label(s)."))
        )
      )
    )
  )

  (if old-cmdecho
    (setvar "CMDECHO" old-cmdecho)
  )
  (princ)
)

(princ)
