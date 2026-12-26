;;; SDSXVISRST.lsp — Reset Xref-dependent layer overrides back to source drawing colors
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:xvrst-collect-matching (pat / rec flg xname res patUp)
  (setq patUp (strcase pat)
        rec (tblnext "BLOCK" T)
  )
  (while rec
    (setq flg (cdr (assoc 70 rec)))
    (if (and (= (type flg) 'INT) (= 4 (logand 4 flg)))
      (progn
        (setq xname (cdr (assoc 2 rec)))
        (if (and (= (type xname) 'STR)
                 (wcmatch (strcase xname) patUp))
          (setq res (cons xname res))
        )
      )
    )
    (setq rec (tblnext "BLOCK"))
  )
  (reverse res)
)

(defun C:SDSXVISRST (/ *error* oldCmd oldVis undoOpen pat xrefs xname cnt sds-undo-doc)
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
      (princ (strcat "\nSDSXVISRST error: " msg))
    )
    (princ)
  )

  (setq oldCmd (getvar "CMDECHO")
        oldVis (getvar "VISRETAIN")
        undoOpen nil
        cnt 0
  )
  (setvar "CMDECHO" 0)

  (setq pat (getstring T "\nXref name wildcard to reset <*>: "))
  (if (or (null pat) (= pat ""))
    (setq pat "*")
  )

  (setq xrefs (sds:xvrst-collect-matching pat))
  (if (null xrefs)
    (princ (strcat "\nSDSXVISRST: 0 Xrefs matched \"" pat "\"."))
    (progn
      (setq undoOpen T)
      (vla-StartUndoMark sds-undo-doc)
      (setvar "VISRETAIN" 0)
      (foreach xname xrefs
        (command "_.-XREF" "_R" xname)
        (setq cnt (1+ cnt))
      )
      (setvar "VISRETAIN" oldVis)
      (setq undoOpen nil)
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (princ (strcat "\nSDSXVISRST: Reset layer overrides on " (itoa cnt) " Xref(s)."))
    )
  )

  (if oldVis (setvar "VISRETAIN" oldVis))
  (if oldCmd (setvar "CMDECHO" oldCmd))
  (princ)
)

(princ)
