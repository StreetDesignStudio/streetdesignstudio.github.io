;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSPGSETUP — Copy active layout plotter, paper size, and CTB to all Paper Space layouts
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:pgset-str (val)
  (if (= (type val) 'STR) val "")
)

(defun sds:pgset-apply (dstLay cfg media ctb / ok r1 r2 r3)
  (setq ok T)
  (if (/= cfg "")
    (progn
      (setq r1 (vl-catch-all-apply 'vla-put-ConfigName (list dstLay cfg)))
      (if (vl-catch-all-error-p r1) (setq ok nil))
      (vl-catch-all-apply 'vla-RefreshPlotDeviceInfo (list dstLay))
    )
  )
  (if (/= media "")
    (progn
      (setq r2 (vl-catch-all-apply 'vla-put-CanonicalMediaName (list dstLay media)))
      (if (vl-catch-all-error-p r2) (setq ok nil))
    )
  )
  (setq r3 (vl-catch-all-apply 'vla-put-StyleSheet (list dstLay ctb)))
  (if (vl-catch-all-error-p r3) (setq ok nil))
  ok
)

(defun C:SDSPGSETUP ( / *error* old-ce sds-undo-doc undo-on
                        actLay actName actKey srcCfg srcMedia srcCtb
                        lay layName layKey updated skipped)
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
      (princ (strcat "\nSDSPGSETUP error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on nil
        updated 0
        skipped 0)
  (setvar "CMDECHO" 0)

  (setq actLay (vla-get-ActiveLayout sds-undo-doc)
        actName (sds:pgset-str (vla-get-Name actLay))
        actKey (strcase actName))

  (if (= actKey "MODEL")
    (princ "\nSDSPGSETUP: Active tab is Model. Switch to a Paper Space layout first.")
    (progn
      (setq srcCfg (sds:pgset-str (vla-get-ConfigName actLay))
            srcMedia (sds:pgset-str (vla-get-CanonicalMediaName actLay))
            srcCtb (sds:pgset-str (vla-get-StyleSheet actLay)))
      (vla-StartUndoMark sds-undo-doc)
      (setq undo-on T)
      (vlax-for lay (vla-get-Layouts sds-undo-doc)
        (setq layName (sds:pgset-str (vla-get-Name lay))
              layKey (strcase layName))
        (if (and (/= layKey "MODEL") (/= layKey actKey))
          (if (sds:pgset-apply lay srcCfg srcMedia srcCtb)
            (setq updated (1+ updated))
            (setq skipped (1+ skipped))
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

  (if (/= actKey "MODEL")
    (princ (strcat "\nSDSPGSETUP: Standardized " (itoa updated)
                   " Paper Space layout(s) to match \"" actName "\""
                   (if (> skipped 0)
                     (strcat " (" (itoa skipped) " with warnings).")
                     "."
                   )))
  )
  (princ)
)

(princ)
