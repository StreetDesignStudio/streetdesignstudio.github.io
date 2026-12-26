;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSZOOMALL — Zoom Extents on every Paper Space layout tab and restore starting tab
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:zmall-ps-layouts (doc / acc nm lay)
  (setq acc nil)
  (vlax-for lay (vla-get-Layouts doc)
    (setq nm (vla-get-Name lay))
    (if (and (= (type nm) 'STR) (/= (strcase nm) "MODEL"))
      (setq acc (cons (list (vla-get-TabOrder lay) nm lay) acc))
    )
  )
  (vl-sort acc (function (lambda (a b) (< (car a) (car b)))))
)

(defun C:SDSZOOMALL ( / *error* old-ce old-tab sds-undo-doc undo-on
                        layouts item layName zoomed)
  (defun *error* (msg)
    (if old-tab (setvar "CTAB" old-tab))
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSZOOMALL error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        old-tab (getvar "CTAB")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on nil
        zoomed 0)
  (setvar "CMDECHO" 0)

  (setq layouts (sds:zmall-ps-layouts sds-undo-doc))
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (foreach item layouts
    (setq layName (cadr item))
    (setvar "CTAB" layName)
    (command "_.ZOOM" "_E")
    (setq zoomed (1+ zoomed))
  )

  (if old-tab (setvar "CTAB" old-tab))
  (if old-ce (setvar "CMDECHO" old-ce))
  (if (and undo-on sds-undo-doc)
    (progn
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-on nil)
    )
  )

  (princ (strcat "\nSDSZOOMALL: Zoomed extents on " (itoa zoomed)
                 " Paper Space layout(s)."))
  (princ)
)

(princ)
