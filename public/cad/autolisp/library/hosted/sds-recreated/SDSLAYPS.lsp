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

(defun sds:layps-sync-ent (en renMap / ed lay hit)
  (setq ed (entget en)
        lay (cdr (assoc 8 ed))
  )
  (if lay
    (progn
      (setq hit (assoc (strcase lay) renMap))
      (if hit
        (entmod (subst (cons 8 (cdr hit)) (assoc 8 ed) ed))
      )
    )
  )
)

(defun sds:layps-sync-refs (renMap / en bdef bname bflags ben)
  (setq en (entnext))
  (while en
    (sds:layps-sync-ent en renMap)
    (setq en (entnext en))
  )
  (setq bdef (tblnext "BLOCK" T))
  (while bdef
    (setq bname (cdr (assoc 2 bdef))
          bflags (if (cdr (assoc 70 bdef)) (cdr (assoc 70 bdef)) 0)
    )
    (if (and bname
             (= (logand bflags 4) 0)
             (= (logand bflags 8) 0)
             (not (wcmatch bname "*|*"))
             (not (wcmatch (strcase bname) "`*MODEL_SPACE,`*PAPER_SPACE*")))
      (progn
        (setq ben (cdr (assoc -2 bdef)))
        (while ben
          (sds:layps-sync-ent ben renMap)
          (setq ben (entnext ben))
        )
      )
    )
    (setq bdef (tblnext "BLOCK"))
  )
)

(defun C:SDSLAYPS (/ *error* old-ce sds-undo-doc undo-on wc pfx sfx targets
                     oldName newName layEnt ed renMap renamed)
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
                          renMap nil
                    )
                    (foreach oldName targets
                      (setq newName (strcat pfx oldName sfx))
                      (if (and (/= (strcase oldName) (strcase newName))
                               (snvalid newName)
                               (null (tblsearch "LAYER" newName)))
                        (progn
                          (setq layEnt (tblobjname "LAYER" oldName))
                          (if layEnt
                            (progn
                              (setq ed (entget layEnt))
                              (if (entmod (subst (cons 2 newName) (assoc 2 ed) ed))
                                (progn
                                  (setq renamed (1+ renamed)
                                        renMap (cons (cons (strcase oldName) newName) renMap)
                                  )
                                )
                              )
                            )
                          )
                        )
                      )
                    )
                    (if renMap
                      (sds:layps-sync-refs renMap)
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
