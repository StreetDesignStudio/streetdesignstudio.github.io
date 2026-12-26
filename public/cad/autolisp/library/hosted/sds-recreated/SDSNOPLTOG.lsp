;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSNOPLTOG — Toggle non-plottable flag on construction, viewport, and grid layers
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:noplt-trim (val)
  (if (= (type val) 'STR)
    (vl-string-trim " \t\r\n" val)
    ""
  )
)

(defun sds:noplt-find-layers (pat / patUp row layName layUp matches)
  (setq patUp (strcase pat)
        matches nil
        row (tblnext "LAYER" T))
  (while row
    (setq layName (cdr (assoc 2 row)))
    (if (= (type layName) 'STR)
      (progn
        (setq layUp (strcase layName))
        (if (and (/= layUp "DEFPOINTS")
                 (wcmatch layUp patUp))
          (setq matches (cons layName matches))
        )
      )
    )
    (setq row (tblnext "LAYER"))
  )
  (reverse matches)
)

(defun sds:noplt-set-flag (layName flagVal / ent ed oldPair newEd)
  (setq ent (tblobjname "LAYER" layName))
  (if ent
    (progn
      (setq ed (entget ent)
            oldPair (assoc 290 ed))
      (if oldPair
        (setq newEd (subst (cons 290 flagVal) oldPair ed))
        (setq newEd (append ed (list (cons 290 flagVal))))
      )
      (if (entmod newEd) T nil)
    )
    nil
  )
)

(defun C:SDSNOPLTOG ( / *error* old-ce sds-undo-doc undo-on
                        rawPat pat mode flagVal targets layName updated)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSNOPLTOG error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on nil
        updated 0)
  (setvar "CMDECHO" 0)

  (setq rawPat (sds:noplt-trim
                 (getstring T "\nLayer wildcard <*NPLT*,*VPORT*,*GRID*>: ")))
  (setq pat (if (/= rawPat "") rawPat "*NPLT*,*VPORT*,*GRID*"))

  (initget "NoPlot Plot")
  (setq mode (getkword "\nTarget plot flag [NoPlot/Plot] <NoPlot>: "))
  (if (or (null mode) (= mode ""))
    (setq mode "NoPlot")
  )
  (setq flagVal (if (= (strcase mode) "PLOT") 1 0))

  (setq targets (sds:noplt-find-layers pat))
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (foreach layName targets
    (if (sds:noplt-set-flag layName flagVal)
      (setq updated (1+ updated))
    )
  )

  (if old-ce (setvar "CMDECHO" old-ce))
  (if (and undo-on sds-undo-doc)
    (progn
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-on nil)
    )
  )

  (princ (strcat "\nSDSNOPLTOG: Updated " (itoa updated)
                 " layer(s) to " mode " (pattern: " pat ")."))
  (princ)
)

(princ)
