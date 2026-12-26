;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSLAYPS — Add prefix or suffix to matching non-Xref layer names
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:layps-collect-targets (wc / row name upName wcUp out)
  (setq wcUp (strcase wc)
        out nil
        row (tblnext "LAYER" T)
  )
  (while row
    (setq name (cdr (assoc 2 row)))
    (if name
      (progn
        (setq upName (strcase name))
        (if (and (/= upName "0")
                 (/= upName "DEFPOINTS")
                 (not (wcmatch name "*|*"))
                 (wcmatch upName wcUp))
          (setq out (cons name out))
        )
      )
    )
    (setq row (tblnext "LAYER"))
  )
  (reverse out)
)

(defun sds:layps-rename-one (doc oldName newName / lyrs lyrObj res layEnt ed)
  (setq lyrs (vla-get-Layers doc)
        lyrObj (vl-catch-all-apply 'vla-Item (list lyrs oldName)))
  (if (and (not (vl-catch-all-error-p lyrObj)) (= (type lyrObj) 'VLA-OBJECT))
    (progn
      (setq res (vl-catch-all-apply 'vla-put-Name (list lyrObj newName)))
      (not (vl-catch-all-error-p res))
    )
    (progn
      (setq layEnt (tblobjname "LAYER" oldName))
      (if layEnt
        (progn
          (setq ed (entget layEnt))
          (not (null (entmod (subst (cons 2 newName) (assoc 2 ed) ed))))
        )
        nil
      )
    )
  )
)

(defun C:SDSLAYPS (/ *error* old-ce sds-undo-doc undo-on wc pfx sfx targets
                     oldName newName renamed)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSLAYPS error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq wc (getstring T "\nLayer wildcard filter <*>: "))
  (if (not (null wc))
    (progn
      (if (= wc "") (setq wc "*"))
      (setq pfx (getstring T "\nPrefix to add <none>: "))
      (if (not (null pfx))
        (progn
          (setq sfx (getstring T "\nSuffix to add <none>: "))
          (if (not (null sfx))
            (cond
              ((and (= pfx "") (= sfx ""))
                (princ "\nBoth prefix and suffix are empty; nothing to rename.")
              )
              (T
                (setq targets (sds:layps-collect-targets wc))
                (if (null targets)
                  (princ (strcat "\nNo eligible non-Xref layers matched \"" wc "\"."))
                  (progn
                    (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
                    (vla-StartUndoMark sds-undo-doc)
                    (setq undo-on T
                          renamed 0
                    )
                    (foreach oldName targets
                      (setq newName (strcat pfx oldName sfx))
                      (if (and (/= (strcase oldName) (strcase newName))
                               (snvalid newName)
                               (null (tblsearch "LAYER" newName)))
                        (if (sds:layps-rename-one sds-undo-doc oldName newName)
                          (setq renamed (1+ renamed))
                        )
                      )
                    )
                    (princ (strcat "\nSDSLAYPS: Renamed " (itoa renamed) " layer(s)."))
                  )
                )
              )
            )
          )
        )
      )
    )
  )

  (if old-ce (setvar "CMDECHO" old-ce))
  (if (and undo-on sds-undo-doc)
    (progn
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-on nil)
    )
  )
  (princ)
)

(princ)
