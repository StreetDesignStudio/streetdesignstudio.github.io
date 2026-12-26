;;; SDSXFADE.lsp — Screen all Xref-dependent layers to uniform gray ACI color
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:xfad-collect-layers (pat / rec layName barPos pre patUp res)
  (setq patUp (strcase pat)
        rec (tblnext "LAYER" T)
  )
  (while rec
    (setq layName (cdr (assoc 2 rec)))
    (if (= (type layName) 'STR)
      (progn
        (setq barPos (vl-string-search "|" layName))
        (if (and barPos (> barPos 0))
          (progn
            (setq pre (substr layName 1 barPos))
            (if (wcmatch (strcase pre) patUp)
              (setq res (cons layName res))
            )
          )
        )
      )
    )
    (setq rec (tblnext "LAYER"))
  )
  (reverse res)
)

(defun C:SDSXFADE (/ *error* oldCmd oldVis undoOpen targetCol pat lays layName layEnt ed oldCol newCol cnt sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if oldVis (setvar "VISRETAIN" oldVis))
    (if oldCmd (setvar "CMDECHO" oldCmd))
    (if undoOpen
      (progn
        (setq undoOpen nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSXFADE error: " msg))
    )
    (princ)
  )

  (setq oldCmd (getvar "CMDECHO")
        oldVis (getvar "VISRETAIN")
        undoOpen nil
        cnt 0
  )
  (setvar "CMDECHO" 0)

  (initget 6)
  (setq targetCol (getint "\nTarget ACI gray color (1-255) <8>: "))
  (if (null targetCol)
    (setq targetCol 8)
  )

  (if (or (< targetCol 1) (> targetCol 255))
    (princ "\nSDSXFADE: Color must be an integer between 1 and 255.")
    (progn
      (setq pat (getstring T "\nXref prefix wildcard <*>: "))
      (if (or (null pat) (= pat ""))
        (setq pat "*")
      )
      (setq lays (sds:xfad-collect-layers pat))
      (setq undoOpen T)
      (vla-StartUndoMark sds-undo-doc)
      (setvar "VISRETAIN" 1)
      (foreach layName lays
        (setq layEnt (tblobjname "LAYER" layName))
        (if layEnt
          (progn
            (setq ed (entget layEnt)
                  oldCol (cdr (assoc 62 ed))
                  newCol (if (and (= (type oldCol) 'INT) (< oldCol 0))
                           (- targetCol)
                           targetCol
                         )
            )
            (setq ed (vl-remove-if '(lambda (p) (= (car p) 420)) ed))
            (if (assoc 62 ed)
              (setq ed (subst (cons 62 newCol) (assoc 62 ed) ed))
              (setq ed (append ed (list (cons 62 newCol))))
            )
            (if (entmod ed)
              (setq cnt (1+ cnt))
            )
          )
        )
      )
      (setq undoOpen nil)
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (princ (strcat "\nSDSXFADE: Screened " (itoa cnt) " Xref-dependent layer(s) to ACI color " (itoa targetCol) " (VISRETAIN=1)."))
    )
  )

  (if oldCmd (setvar "CMDECHO" oldCmd))
  (princ)
)

(princ)
