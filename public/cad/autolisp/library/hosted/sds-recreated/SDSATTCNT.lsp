; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R033
; Command : C:SDSATTCNT
; Title   : Count block attribute values
; Usage   : Select INSERT entities to tally each unique attribute
;           TAG=VALUE pair across all attributed blocks and print sorted
;           counts to the command line.
(vl-load-com)

(defun sds:attcnt-tally-inc (key alist / pair)
  (if (setq pair (assoc key alist))
    (subst (cons key (1+ (cdr pair))) pair alist)
    (cons (cons key 1) alist)
  )
)

(defun sds:attcnt-sort-alist (alist / res head tail item inserted)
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

(defun sds:attcnt-pad-right (str width / out)
  (setq out str)
  (while (< (strlen out) width)
    (setq out (strcat out " "))
  )
  out
)

(defun C:SDSATTCNT ( / *error* old-cmdecho undo-flag ss i ent edata sub
                       subData subType tag val key counts sorted total pair sds-undo-doc)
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

  (princ "\nSelect attributed block insertions: ")
  (setq ss (ssget '((0 . "INSERT"))))

  (if (and ss (> (sslength ss) 0))
    (progn
      (vla-StartUndoMark sds-undo-doc)
      (setq undo-flag T
            i         0
            total     0
            counts    nil)

      (while (< i (sslength ss))
        (setq ent   (ssname ss i)
              edata (entget ent))
        (if (= 1 (cond ((cdr (assoc 66 edata))) (0)))
          (progn
            (setq sub (entnext ent))
            (while (and sub
                        (setq subData (entget sub))
                        (/= (setq subType (cdr (assoc 0 subData))) "SEQEND"))
              (if (= subType "ATTRIB")
                (progn
                  (setq tag    (cond ((cdr (assoc 2 subData))) (""))
                        val    (cond ((cdr (assoc 1 subData))) (""))
                        key    (strcat tag "=" val)
                        counts (sds:attcnt-tally-inc key counts)
                        total  (1+ total))
                )
              )
              (setq sub (entnext sub))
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

      (if counts
        (progn
          (setq sorted (sds:attcnt-sort-alist counts))
          (princ "\nAttribute (TAG=VALUE)            Count")
          (princ "\n--------------------------------------")
          (foreach pair sorted
            (princ (strcat "\n" (sds:attcnt-pad-right (car pair) 32) " " (itoa (cdr pair))))
          )
          (princ "\n--------------------------------------")
          (princ (strcat "\nTotal attributes: " (itoa total)
                         " (" (itoa (length sorted)) " unique value(s))"))
        )
        (princ "\nNo attributes found in selected block insertions.")
      )
    )
    (princ "\nNo block insertions selected.")
  )

  (if old-cmdecho
    (setvar "CMDECHO" old-cmdecho)
  )
  (princ)
)

(princ)
