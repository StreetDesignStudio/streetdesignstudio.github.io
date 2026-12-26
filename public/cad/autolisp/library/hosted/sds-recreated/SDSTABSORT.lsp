;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSTABSORT — Sort Paper Space layout tabs alphabetically Ascending or Descending
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:tabsrt-gather (layouts / lay out nm)
  (setq out nil)
  (vlax-for lay layouts
    (setq nm (vla-get-Name lay))
    (if (/= (strcase nm) "MODEL")
      (setq out (cons (cons (strcase nm) lay) out))
    )
  )
  out
)

(defun sds:tabsrt-join-names (pairs / acc entry)
  (setq acc "")
  (foreach entry pairs
    (if (> (strlen acc) 0)
      (setq acc (strcat acc ", " (vla-get-Name (cdr entry))))
      (setq acc (vla-get-Name (cdr entry)))
    )
  )
  acc
)

(defun C:SDSTABSORT ( / *error* old-ce sds-undo-doc undo-on
                        layouts entries rawDir dir sorted pos entry)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSTABSORT error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (setq layouts (vla-get-Layouts sds-undo-doc))
  (setq entries (sds:tabsrt-gather layouts))
  (if (null entries)
    (princ "\nSDSTABSORT: No Paper Space layouts to sort.")
    (progn
      (initget "Ascending Descending")
      (setq rawDir (getkword "\nSort direction [Ascending/Descending] <Ascending>: "))
      (setq dir (if (null rawDir) "Ascending" rawDir))
      (if (= (strcase dir) "DESCENDING")
        (setq sorted (vl-sort entries '(lambda (a b) (> (car a) (car b)))))
        (setq sorted (vl-sort entries '(lambda (a b) (< (car a) (car b)))))
      )
      (setq pos 1)
      (foreach entry sorted
        (vla-put-TabOrder (cdr entry) pos)
        (setq pos (1+ pos))
      )
      (princ (strcat "\nSDSTABSORT (" dir "): " (sds:tabsrt-join-names sorted)))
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
