;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSCTBTOG — Toggle all layouts between monochrome and color CTB plot styles
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:ctbtog-trim (val)
  (if (= (type val) 'STR)
    (vl-string-trim " \t\r\n" val)
    ""
  )
)

(defun sds:ctbtog-ps-layouts (doc / acc nm lay)
  (setq acc nil)
  (vlax-for lay (vla-get-Layouts doc)
    (setq nm (vla-get-Name lay))
    (if (and (= (type nm) 'STR) (/= (strcase nm) "MODEL"))
      (setq acc (cons lay acc))
    )
  )
  (reverse acc)
)

(defun C:SDSCTBTOG ( / *error* old-ce sds-undo-doc undo-on
                       mode defCtb rawCtb targetCtb layouts lay res updated)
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
      (princ (strcat "\nSDSCTBTOG error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on nil
        updated 0)
  (setvar "CMDECHO" 0)

  (initget "Mono Color")
  (setq mode (getkword "\nTarget plot style mode [Mono/Color] <Mono>: "))
  (if (or (null mode) (= mode ""))
    (setq mode "Mono")
  )
  (setq defCtb (if (= (strcase mode) "COLOR") "acad.ctb" "monochrome.ctb"))

  (setq rawCtb (sds:ctbtog-trim
                 (getstring T (strcat "\nCustom CTB filename <" defCtb ">: "))))
  (setq targetCtb (if (/= rawCtb "") rawCtb defCtb))

  (setq layouts (sds:ctbtog-ps-layouts sds-undo-doc))
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (foreach lay layouts
    (setq res (vl-catch-all-apply 'vla-put-StyleSheet (list lay targetCtb)))
    (if (not (vl-catch-all-error-p res))
      (setq updated (1+ updated))
      (princ (strcat "\n  [WARN] Could not assign CTB on layout: "
                     (vla-get-Name lay)))
    )
  )

  (if old-ce (setvar "CMDECHO" old-ce))
  (if (and undo-on sds-undo-doc)
    (progn
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-on nil)
    )
  )

  (princ (strcat "\nSDSCTBTOG: Updated " (itoa updated)
                 " Paper Space layout(s) to " targetCtb "."))
  (princ)
)

(princ)
