;;; SDSXDATASTRIP.lsp — Strip leftover third-party XData application tags from entities
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:xds-layer-locked-p (layName / lrec flg)
  (if (and (= (type layName) 'STR)
           (setq lrec (tblsearch "LAYER" layName)))
    (progn
      (setq flg (cdr (assoc 70 lrec)))
      (and (= (type flg) 'INT) (= 4 (logand 4 flg)))
    )
    nil
  )
)

(defun C:SDSXDATASTRIP (/ *error* oldCmd undoOpen ss pat patUp i n ent ed lay xd appEntry appName entHit entCnt appCnt skipped sds-undo-doc)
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
      (princ (strcat "\nSDSXDATASTRIP error: " msg))
    )
    (princ)
  )

  (setq oldCmd (getvar "CMDECHO")
        undoOpen nil
        entCnt 0
        appCnt 0
        skipped 0
  )
  (setvar "CMDECHO" 0)

  (setq ss (ssget))
  (if (null ss)
    (princ "\nSDSXDATASTRIP: No entities selected.")
    (progn
      (setq pat (getstring T "\nXData application name wildcard to strip <*>: "))
      (if (or (null pat) (= pat ""))
        (setq pat "*")
      )
      (setq patUp (strcase pat)
            i 0
            n (sslength ss)
            undoOpen T
      )
      (vla-StartUndoMark sds-undo-doc)
      (while (< i n)
        (setq ent (ssname ss i)
              ed  (entget ent '("*"))
              lay (cdr (assoc 8 ed))
        )
        (if (sds:xds-layer-locked-p lay)
          (setq skipped (1+ skipped))
          (progn
            (setq xd (cdr (assoc -3 ed))
                  entHit nil
            )
            (if xd
              (progn
                (foreach appEntry xd
                  (setq appName (car appEntry))
                  (if (and (= (type appName) 'STR)
                           (wcmatch (strcase appName) patUp))
                    (if (entmod (list (assoc -1 ed) (list -3 (list appName))))
                      (progn
                        (setq appCnt (1+ appCnt)
                              entHit T
                        )
                      )
                    )
                  )
                )
                (if entHit
                  (setq entCnt (1+ entCnt))
                )
              )
            )
          )
        )
        (setq i (1+ i))
      )
      (setq undoOpen nil)
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (princ
        (strcat
          "\nSDSXDATASTRIP: Stripped "
          (itoa appCnt)
          " XData app tag(s) from "
          (itoa entCnt)
          " entity(s)."
          (if (> skipped 0)
            (strcat " Skipped " (itoa skipped) " on locked layer(s).")
            ""
          )
        )
      )
    )
  )

  (if oldCmd (setvar "CMDECHO" oldCmd))
  (princ)
)

(princ)
