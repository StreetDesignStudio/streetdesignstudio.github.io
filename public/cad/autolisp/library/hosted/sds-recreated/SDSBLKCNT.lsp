; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R032
; Command : C:SDSBLKCNT
; Title   : Count block insertions by name
; Usage   : Select INSERT entities to tally insertions by effective block
;           name (supporting dynamic blocks via ActiveX EffectiveName) and
;           print an alphabetically sorted summary table.

(vl-load-com)

(defun sds:effective-block-name (ent edata / bname obj res)
  (setq bname (cond ((cdr (assoc 2 edata))) ("<Unnamed>")))
  (if ent
    (progn
      (setq obj (vl-catch-all-apply 'vlax-ename->vla-object (list ent)))
      (if (and obj (not (vl-catch-all-error-p obj)))
        (progn
          (setq res (vl-catch-all-apply 'vlax-get-property (list obj 'EffectiveName)))
          (if (and res
                   (not (vl-catch-all-error-p res))
                   (= (type res) 'STR)
                   (/= res ""))
            (setq bname res)
          )
        )
      )
    )
  )
  bname
)

(defun sds:blkcnt-tally-inc (key alist / pair)
  (if (setq pair (assoc key alist))
    (subst (cons key (1+ (cdr pair))) pair alist)
    (cons (cons key 1) alist)
  )
)

(defun sds:blkcnt-sort-alist (alist / res head tail item inserted)
  (setq res nil)
  (foreach item alist
    (setq head     nil
          tail     res
          inserted nil)
    (while (and tail (not inserted))
      (if (or (< (strcase (car item)) (strcase (caar tail)))
              (and (= (strcase (car item)) (strcase (caar tail)))
                   (< (car item) (caar tail))))
        (setq inserted T)
        (setq head (cons (car tail) head)
              tail (cdr tail))
      )
    )
    (setq res (append (reverse head) (cons item tail)))
  )
  res
)

(defun sds:blkcnt-pad-right (str width / out)
  (setq out str)
  (while (< (strlen out) width)
    (setq out (strcat out " "))
  )
  out
)

(defun C:SDSBLKCNT ( / *error* old-cmdecho undo-flag ss i ent edata bname
                       counts sorted total pair sds-undo-doc)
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

  (princ "\nSelect block insertions to count: ")
  (setq ss (ssget '((0 . "INSERT"))))

  (if (and ss (> (sslength ss) 0))
    (progn
      (vla-StartUndoMark sds-undo-doc)
      (setq undo-flag T
            i         0
            total     0
            counts    nil)

      (while (< i (sslength ss))
        (setq ent    (ssname ss i)
              edata  (entget ent)
              bname  (sds:effective-block-name ent edata)
              counts (sds:blkcnt-tally-inc bname counts)
              total  (1+ total)
              i      (1+ i))
      )

      (setq sorted (sds:blkcnt-sort-alist counts))

      (if undo-flag
        (progn
          (setq undo-flag nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        )
      )

      (princ "\nBlock Name                       Count")
      (princ "\n--------------------------------------")
      (foreach pair sorted
        (princ (strcat "\n" (sds:blkcnt-pad-right (car pair) 32) " " (itoa (cdr pair))))
      )
      (princ "\n--------------------------------------")
      (princ (strcat "\nTotal inserts: " (itoa total)
                     " (" (itoa (length sorted)) " unique block(s))"))
    )
    (princ "\nNo block insertions selected.")
  )

  (if old-cmdecho
    (setvar "CMDECHO" old-cmdecho)
  )
  (princ)
)

(princ)
