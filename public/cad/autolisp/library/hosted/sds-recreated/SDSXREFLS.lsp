; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R059
; Command : SDSXREFLS (C:SDSXREFLS)
; Title   : List external references and paths
; Usage   : Run SDSXREFLS to list all Xref block definitions with saved path and load status.
(vl-load-com)

(defun C:SDSXREFLS ( / *error* old-cmdecho undo-flag rec flg blk-name saved-path
                       xrefs item status path-str sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (member (strcase msg) '("FUNCTION CANCELLED" "QUIT / EXIT ABORT" "CONSOLE BREAK"))))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        undo-flag   nil
        xrefs       nil
  )
  (if old-cmdecho (setvar "CMDECHO" 0))

  (setq rec (tblnext "BLOCK" T))
  (while rec
    (setq flg (cdr (assoc 70 rec)))
    (if (and (numberp flg) (= 4 (logand flg 4)))
      (progn
        (setq blk-name   (cdr (assoc 2 rec))
              saved-path (cdr (assoc 1 rec))
              xrefs      (cons (list blk-name saved-path flg) xrefs)
        )
      )
    )
    (setq rec (tblnext "BLOCK"))
  )
  (setq xrefs (reverse xrefs))

  (if (not xrefs)
    (princ "\nNo external references (Xrefs) found in drawing.")
    (progn
      (princ "\nExternal References:")
      (foreach item xrefs
        (setq blk-name   (if (= (type (car item)) 'STR) (car item) "<unnamed>")
              saved-path (cadr item)
              flg        (caddr item)
              status     (if (= 32 (logand flg 32)) "Loaded" "Unloaded")
              path-str   (if (and (= (type saved-path) 'STR) (/= saved-path ""))
                           saved-path
                           "<none>"
                         )
        )
        (princ (strcat "\n  " blk-name " | Status: " status " | Path: " path-str))
      )
      (princ (strcat "\nTotal Xrefs: " (itoa (length xrefs))))
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
