; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R024
; Command : C:SDSSWPTXT
; Title   : Swap text content between two labels
; Usage   : Pick two unlocked TEXT or MTEXT entities to exchange their
;           DXF group 1 text strings cleanly.
(vl-load-com)

(defun sds:swptxt-layer-locked-p (lay / tbl flags)
  (if (and lay
           (= (type lay) 'STR)
           (setq tbl (tblsearch "LAYER" lay))
           (setq flags (cdr (assoc 70 tbl))))
    (= 4 (logand 4 flags))
    nil
  )
)

(defun sds:swptxt-get-text-str (edata / res pair)
  (setq res "")
  (foreach pair edata
    (if (= (car pair) 3)
      (setq res (strcat res (cdr pair)))
    )
  )
  (if (assoc 1 edata)
    (setq res (strcat res (cdr (assoc 1 edata))))
  )
  res
)

(defun sds:swptxt-set-text-str (edata newStr / etype cleaned chunks pos remStr out added pair c)
  (setq etype (cdr (assoc 0 edata)))
  (if (and (= etype "MTEXT") (> (strlen newStr) 250))
    (progn
      (setq chunks nil
            pos    1)
      (while (> (1+ (- (strlen newStr) pos)) 250)
        (setq chunks (cons (cons 3 (substr newStr pos 250)) chunks)
              pos    (+ pos 250))
      )
      (setq chunks (reverse chunks)
            remStr (substr newStr pos)
            out    nil
            added  nil)
      (foreach pair edata
        (cond
          ((= (car pair) 3) nil)
          ((= (car pair) 1)
           (foreach c chunks
             (setq out (cons c out))
           )
           (setq out   (cons (cons 1 remStr) out)
                 added T))
          (T (setq out (cons pair out)))
        )
      )
      (if (not added)
        (progn
          (foreach c chunks
            (setq out (cons c out))
          )
          (setq out (cons (cons 1 remStr) out))
        )
      )
      (reverse out)
    )
    (progn
      (setq cleaned nil)
      (foreach pair edata
        (if (/= (car pair) 3)
          (setq cleaned (cons pair cleaned))
        )
      )
      (setq cleaned (reverse cleaned))
      (if (assoc 1 cleaned)
        (subst (cons 1 newStr) (assoc 1 cleaned) cleaned)
        (append cleaned (list (cons 1 newStr)))
      )
    )
  )
)

(defun C:SDSSWPTXT ( / *error* old-cmdecho undo-flag pick1 pick2
                       ent1 ent2 data1 data2 type1 type2 str1 str2 sds-undo-doc)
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

  (setq pick1 (entsel "\nSelect first TEXT or MTEXT: "))
  (cond
    ((null pick1)
     (princ "\nSelection cancelled."))
    (T
     (setq ent1  (car pick1)
           data1 (entget ent1)
           type1 (cdr (assoc 0 data1)))
     (cond
       ((not (member type1 '("TEXT" "MTEXT")))
        (princ "\nFirst entity is not TEXT or MTEXT."))
       ((sds:swptxt-layer-locked-p (cdr (assoc 8 data1)))
        (princ "\nFirst entity is on a locked layer. No changes made."))
       (T
        (setq pick2 (entsel "\nSelect second TEXT or MTEXT: "))
        (cond
          ((null pick2)
           (princ "\nSelection cancelled. No changes made."))
          (T
           (setq ent2  (car pick2)
                 data2 (entget ent2)
                 type2 (cdr (assoc 0 data2)))
           (cond
             ((not (member type2 '("TEXT" "MTEXT")))
              (princ "\nSecond entity is not TEXT or MTEXT. No changes made."))
             ((sds:swptxt-layer-locked-p (cdr (assoc 8 data2)))
              (princ "\nSecond entity is on a locked layer. No changes made."))
             ((equal ent1 ent2)
              (princ "\nSame entity selected twice. No changes made."))
             (T
              (setq str1 (sds:swptxt-get-text-str data1)
                    str2 (sds:swptxt-get-text-str data2))
              (vla-StartUndoMark sds-undo-doc)
              (setq undo-flag T)
              (entmod (sds:swptxt-set-text-str data1 str2))
              (entmod (sds:swptxt-set-text-str data2 str1))
              (if undo-flag
                (progn
                  (setq undo-flag nil)
                  (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                )
              )
              (princ "\nSwapped text content between the two entities.")
             )
           ))
        )
       )
     ))
  )

  (if old-cmdecho
    (setvar "CMDECHO" old-cmdecho)
  )
  (princ)
)

(princ)
