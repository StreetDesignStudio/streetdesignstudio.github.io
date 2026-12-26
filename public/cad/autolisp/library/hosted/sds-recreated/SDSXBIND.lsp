;;; SDSXBIND.lsp — Bind all loaded Xrefs cleanly in Insert mode for submittal
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:xbind-collect-loaded (pat / rec flg xname res patUp)
  (setq patUp (strcase pat)
        rec (tblnext "BLOCK" T)
  )
  (while rec
    (setq flg (cdr (assoc 70 rec)))
    (if (and (= (type flg) 'INT)
             (= 4 (logand 4 flg))
             (= 32 (logand 32 flg)))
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

(defun C:SDSXBIND (/ *error* oldCmd oldBind undoOpen pat xrefs xname cnt sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if oldBind (setvar "BINDTYPE" oldBind))
    (if oldCmd (setvar "CMDECHO" oldCmd))
    (if undoOpen
      (progn
        (setq undoOpen nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSXBIND error: " msg))
    )
    (princ)
  )

  (setq oldCmd (getvar "CMDECHO")
        oldBind (getvar "BINDTYPE")
        undoOpen nil
        cnt 0
  )
  (setvar "CMDECHO" 0)

  (setq pat (getstring T "\nXref name wildcard to bind <*>: "))
  (if (or (null pat) (= pat ""))
    (setq pat "*")
  )

  (setvar "BINDTYPE" 1)
  (setq xrefs (sds:xbind-collect-loaded pat))

  (if (null xrefs)
    (princ (strcat "\nSDSXBIND: 0 loaded Xrefs matched \"" pat "\"."))
    (progn
      (setq undoOpen T)
      (vla-StartUndoMark sds-undo-doc)
      (foreach xname xrefs
        (command "_.-XREF" "_B" xname)
        (setq cnt (1+ cnt))
      )
      (setq undoOpen nil)
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (princ (strcat "\nSDSXBIND: Bound " (itoa cnt) " loaded Xref(s) in Insert mode."))
    )
  )

  (if oldBind (setvar "BINDTYPE" oldBind))
  (if oldCmd (setvar "CMDECHO" oldCmd))
  (princ)
)

(princ)
