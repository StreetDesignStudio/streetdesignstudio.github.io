;;; SDSXDETUNL.lsp — Detach all unloaded or missing Xrefs in batch
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:xdet-collect-unloaded (/ rec flg xname res)
  (setq rec (tblnext "BLOCK" T))
  (while rec
    (setq flg (cdr (assoc 70 rec)))
    (if (and (= (type flg) 'INT)
             (= 4 (logand 4 flg))
             (= 0 (logand 32 flg)))
      (progn
        (setq xname (cdr (assoc 2 rec)))
        (if (= (type xname) 'STR)
          (setq res (cons xname res))
        )
      )
    )
    (setq rec (tblnext "BLOCK"))
  )
  (reverse res)
)

(defun C:SDSXDETUNL (/ *error* oldCmd undoOpen ans xrefs xname cnt sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if oldCmd (setvar "CMDECHO" oldCmd))
    (if undoOpen
      (progn
        (setq undoOpen nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSXDETUNL error: " msg))
    )
    (princ)
  )

  (setq oldCmd (getvar "CMDECHO")
        undoOpen nil
        cnt 0
  )
  (setvar "CMDECHO" 0)

  (initget "Yes No")
  (setq ans (getkword "\nDetach all unloaded or missing Xrefs? [Yes/No] <Yes>: "))
  (if (or (null ans) (= ans ""))
    (setq ans "Yes")
  )

  (if (= ans "No")
    (princ "\nSDSXDETUNL: Cancelled; no Xrefs detached.")
    (progn
      (setq xrefs (sds:xdet-collect-unloaded))
      (if (null xrefs)
        (princ "\nSDSXDETUNL: 0 unloaded Xrefs found.")
        (progn
          (setq undoOpen T)
          (vla-StartUndoMark sds-undo-doc)
          (foreach xname xrefs
            (command "_.-XREF" "_D" xname)
            (setq cnt (1+ cnt))
          )
          (setq undoOpen nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (princ (strcat "\nSDSXDETUNL: Detached " (itoa cnt) " unloaded Xref(s)."))
        )
      )
    )
  )

  (if oldCmd (setvar "CMDECHO" oldCmd))
  (princ)
)

(princ)
