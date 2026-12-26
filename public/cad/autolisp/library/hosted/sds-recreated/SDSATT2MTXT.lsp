; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R036
; Command : C:SDSATT2MTXT
; Title   : Convert ATTDEF entities to MTEXT
; Usage   : Select ATTDEF entities to replace each unlocked ATTDEF with an
;           MTEXT entity preserving layer, insertion point, height,
;           rotation, style, and default/tag string.
(vl-load-com)

(defun sds:att2mtxt-layer-locked-p (lay / tbl flags)
  (if (and lay
           (= (type lay) 'STR)
           (setq tbl (tblsearch "LAYER" lay))
           (setq flags (cdr (assoc 70 tbl))))
    (= 4 (logand 4 flags))
    nil
  )
)

(defun C:SDSATT2MTXT ( / *error* old-cmdecho undo-flag ss i ent edata lay
                         pt h rot sty str newList cnt skipped sds-undo-doc)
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

  (princ "\nSelect ATTDEF entities to convert to MTEXT: ")
  (setq ss (ssget '((0 . "ATTDEF"))))

  (if (and ss (> (sslength ss) 0))
    (progn
      (vla-StartUndoMark sds-undo-doc)
      (setq undo-flag T
            i         0
            cnt       0
            skipped   0)

      (while (< i (sslength ss))
        (setq ent   (ssname ss i)
              edata (entget ent)
              lay   (cond ((cdr (assoc 8 edata))) ((getvar "CLAYER"))))
        (if (sds:att2mtxt-layer-locked-p lay)
          (setq skipped (1+ skipped))
          (progn
            (setq pt  (cdr (assoc 10 edata))
                  h   (float (cond ((cdr (assoc 40 edata))) (2.5)))
                  rot (float (cond ((cdr (assoc 50 edata))) (0.0)))
                  sty (cdr (assoc 7 edata))
                  str (cdr (assoc 1 edata)))
            (if (or (null str) (= str ""))
              (setq str (cond ((cdr (assoc 2 edata))) ("")))
            )
            (if pt
              (progn
                (setq newList
                  (list
                    (cons 0 "MTEXT")
                    (cons 100 "AcDbEntity")
                    (cons 8 lay)
                    (cons 100 "AcDbMText")
                    (list 10 (float (car pt)) (float (cadr pt))
                          (if (caddr pt) (float (caddr pt)) 0.0))
                    (cons 40 h)
                    (cons 41 0.0)
                    (cons 71 1)
                    (cons 1 str)
                    (cons 50 rot)
                  )
                )
                (if (and sty (= (type sty) 'STR) (/= sty ""))
                  (setq newList (append newList (list (cons 7 sty))))
                )
                (if (entmakex newList)
                  (progn
                    (entdel ent)
                    (setq cnt (1+ cnt))
                  )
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

      (princ (strcat "\nConverted " (itoa cnt) " ATTDEF entity(ies) to MTEXT."))
      (if (> skipped 0)
        (princ (strcat " Skipped " (itoa skipped) " on locked layer(s)."))
      )
    )
    (princ "\nNo ATTDEF entities selected.")
  )

  (if old-cmdecho
    (setvar "CMDECHO" old-cmdecho)
  )
  (princ)
)

(princ)
