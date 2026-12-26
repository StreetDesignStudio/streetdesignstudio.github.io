; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R026
; Command : C:SDSPRETXT
; Title   : Add prefix and suffix to text
; Usage   : Select TEXT and MTEXT entities, then enter a prefix and a
;           suffix string (either may be empty) to wrap every unlocked
;           text entity's string.
(vl-load-com)

(defun sds:pretxt-layer-locked-p (lay / tbl flags)
  (if (and lay
           (= (type lay) 'STR)
           (setq tbl (tblsearch "LAYER" lay))
           (setq flags (cdr (assoc 70 tbl))))
    (= 4 (logand 4 flags))
    nil
  )
)

(defun sds:pretxt-get-text-str (edata / res pair)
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

(defun sds:pretxt-set-text-str (edata newStr / etype cleaned chunks pos remStr out added pair c)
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

(defun C:SDSPRETXT ( / *error* old-cmdecho undo-flag ss prefix suffix
                       i ent edata lay oldStr newStr cnt skipped sds-undo-doc)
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

  (princ "\nSelect TEXT and MTEXT entities: ")
  (setq ss (ssget '((0 . "TEXT,MTEXT"))))

  (if (and ss (> (sslength ss) 0))
    (progn
      (setq prefix (getstring T "\nPrefix text (Enter for none): "))
      (if (null prefix)
        (princ "\nCancelled. No changes made.")
        (progn
          (setq suffix (getstring T "\nSuffix text (Enter for none): "))
          (cond
            ((null suffix)
             (princ "\nCancelled. No changes made."))
            ((and (= prefix "") (= suffix ""))
             (princ "\nBoth prefix and suffix are empty. No changes made."))
            (T
             (vla-StartUndoMark sds-undo-doc)
             (setq undo-flag T
                   i         0
                   cnt       0
                   skipped   0)
             (while (< i (sslength ss))
               (setq ent   (ssname ss i)
                     edata (entget ent)
                     lay   (cdr (assoc 8 edata)))
               (if (sds:pretxt-layer-locked-p lay)
                 (setq skipped (1+ skipped))
                 (progn
                   (setq oldStr (sds:pretxt-get-text-str edata)
                         newStr (strcat prefix oldStr suffix))
                   (if (entmod (sds:pretxt-set-text-str edata newStr))
                     (setq cnt (1+ cnt))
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
             (princ (strcat "\nUpdated " (itoa cnt) " text entity(ies)."))
             (if (> skipped 0)
               (princ (strcat " Skipped " (itoa skipped) " on locked layer(s)."))
             )
            )
          )
        )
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
