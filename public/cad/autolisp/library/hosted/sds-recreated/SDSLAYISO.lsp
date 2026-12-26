; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R047
; Command : SDSLAYISO (C:SDSLAYISO)
; Title   : Isolate layers of selected objects
; Usage   : Run SDSLAYISO and select objects to keep their layers on and turn all others off.
(vl-load-com)

(defun sds:layiso-collect-table-names (tbl / rec names nm)
  (setq rec (tblnext tbl T))
  (while rec
    (setq nm (cdr (assoc 2 rec)))
    (if (= (type nm) 'STR)
      (setq names (cons nm names))
    )
    (setq rec (tblnext tbl))
  )
  (reverse names)
)

(defun C:SDSLAYISO ( / *error* old-cmdecho undo-flag ss i ent lay lay-up
                       first-lay keep-layers all-layers lyr-ent lyr-data
                       flg-pair flg col-pair col changed off-cnt sds-undo-doc)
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

  (setq old-cmdecho (getvar "CMDECHO"))
  (if old-cmdecho (setvar "CMDECHO" 0))
  (setq undo-flag nil)

  (princ "\nSelect objects on layers to isolate: ")
  (setq ss (ssget))
  (cond
    ((or (not ss) (= (sslength ss) 0))
      (princ "\nNo objects selected.")
    )
    (T
      (setq i           0
            first-lay   nil
            keep-layers nil
            off-cnt     0
      )
      (while (< i (sslength ss))
        (setq ent (ssname ss i)
              lay (cdr (assoc 8 (entget ent)))
        )
        (if (= (type lay) 'STR)
          (progn
            (if (not first-lay) (setq first-lay lay))
            (setq lay-up (strcase lay))
            (if (not (member lay-up keep-layers))
              (setq keep-layers (cons lay-up keep-layers))
            )
          )
        )
        (setq i (1+ i))
      )
      (if first-lay
        (progn
          (setq all-layers (sds:layiso-collect-table-names "LAYER"))
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-flag T)

          ; Ensure first selected layer is thawed and on before making it current
          (if (and (setq lyr-ent (tblobjname "LAYER" first-lay))
                   (setq lyr-data (entget lyr-ent)))
            (progn
              (setq changed  nil
                    flg-pair (assoc 70 lyr-data)
                    flg      (if flg-pair (cdr flg-pair) 0)
                    col-pair (assoc 62 lyr-data)
                    col      (if col-pair (cdr col-pair) 7)
              )
              (if (/= 0 (logand flg 1))
                (progn
                  (setq lyr-data (subst (cons 70 (logand flg (~ 1))) flg-pair lyr-data)
                        changed  T
                  )
                )
              )
              (if (< col 0)
                (progn
                  (setq col-pair (assoc 62 lyr-data)
                        lyr-data (subst (cons 62 (abs col)) col-pair lyr-data)
                        changed  T
                  )
                )
              )
              (if changed (entmod lyr-data))
            )
          )
          (setvar "CLAYER" first-lay)

          ; Turn off every layer not in the isolated set
          (foreach lay all-layers
            (if (not (member (strcase lay) keep-layers))
              (if (and (setq lyr-ent (tblobjname "LAYER" lay))
                       (setq lyr-data (entget lyr-ent)))
                (progn
                  (setq col-pair (assoc 62 lyr-data)
                        col      (if col-pair (cdr col-pair) 7)
                  )
                  (if (> col 0)
                    (progn
                      (if col-pair
                        (setq lyr-data (subst (cons 62 (- (abs col))) col-pair lyr-data))
                        (setq lyr-data (append lyr-data (list (cons 62 (- (abs col))))))
                      )
                      (entmod lyr-data)
                      (setq off-cnt (1+ off-cnt))
                    )
                  )
                )
              )
            )
          )

          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (setq undo-flag nil)
          (princ
            (strcat
              "\nIsolated " (itoa (length keep-layers)) " layer(s); turned off "
              (itoa off-cnt) " layer(s). Current layer: \"" first-lay "\"."
            )
          )
        )
        (princ "\nNo valid layers found in selection.")
      )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
