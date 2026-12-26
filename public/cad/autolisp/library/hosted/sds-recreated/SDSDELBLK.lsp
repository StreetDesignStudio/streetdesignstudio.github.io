; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R039
; Command : C:SDSDELBLK
; Title   : Delete all insertions of a picked block
; Usage   : Pick a sample INSERT entity to erase every unlocked insertion
;           in the drawing that shares its exact block name.
(vl-load-com)

(defun sds:delblk-layer-locked-p (lay / tbl flags)
  (if (and lay
           (= (type lay) 'STR)
           (setq tbl (tblsearch "LAYER" lay))
           (setq flags (cdr (assoc 70 tbl))))
    (= 4 (logand 4 flags))
    nil
  )
)

(defun C:SDSDELBLK ( / *error* old-cmdecho undo-flag pick srcEnt srcData
                       bname ss i itemEnt itemData lay cnt skipped sds-undo-doc)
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

  (setq pick (entsel "\nSelect sample block insertion to delete all instances: "))
  (cond
    ((null pick)
     (princ "\nNo entity selected."))
    (T
     (setq srcEnt  (car pick)
           srcData (entget srcEnt))
     (if (/= (cdr (assoc 0 srcData)) "INSERT")
       (princ "\nSelected entity is not a block insertion.")
       (progn
         (setq bname (cdr (assoc 2 srcData)))
         (setq ss (ssget "_X" (list (cons 0 "INSERT") (cons 2 bname))))
         (if (and ss (> (sslength ss) 0))
           (progn
             (vla-StartUndoMark sds-undo-doc)
             (setq undo-flag T
                   i         0
                   cnt       0
                   skipped   0)
             (while (< i (sslength ss))
               (setq itemEnt  (ssname ss i)
                     itemData (entget itemEnt)
                     lay      (cdr (assoc 8 itemData)))
               (if (= (cdr (assoc 2 itemData)) bname)
                 (if (sds:delblk-layer-locked-p lay)
                   (setq skipped (1+ skipped))
                   (if (entdel itemEnt)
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
             (princ (strcat "\nDeleted " (itoa cnt) " insertion(s) of block \"" bname "\"."))
             (if (> skipped 0)
               (princ (strcat " Skipped " (itoa skipped) " on locked layer(s)."))
             )
           )
           (princ (strcat "\nNo insertions of block \"" bname "\" found."))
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
