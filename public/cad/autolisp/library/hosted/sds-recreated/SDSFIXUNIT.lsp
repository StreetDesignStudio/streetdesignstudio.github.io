;;; SDSFIXUNIT.lsp — Standardize drawing units (Feet, Inches, Meters, Millimeters) cleanly
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:fixunit-standards ()
  '(("Feet"        2 0 "Imperial")
    ("Inches"      1 0 "Imperial")
    ("Meters"      6 1 "Metric")
    ("Millimeters" 4 1 "Metric"))
)

(defun sds:fixunit-ins-label (code / rec)
  (setq rec (assoc code '((0 . "Unitless")
                          (1 . "Inches")
                          (2 . "Feet")
                          (3 . "Miles")
                          (4 . "Millimeters")
                          (5 . "Centimeters")
                          (6 . "Meters")
                          (7 . "Kilometers"))))
  (if rec
    (strcat (itoa code) " (" (cdr rec) ")")
    (itoa code)
  )
)

(defun sds:fixunit-meas-label (code)
  (if (= code 1) "1 (Metric)" "0 (Imperial)")
)

(defun C:SDSFIXUNIT (/ *error* old-echo undo-open choice spec
                       old-ins old-lu old-pr old-ms
                       new-ins new-ms sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq old-echo  (getvar "CMDECHO")
        undo-open nil
  )

  (defun *error* (msg)
    (if old-echo (setvar "CMDECHO" old-echo))
    (if undo-open
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-open nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSFIXUNIT error: " msg))
    )
    (princ)
  )

  (initget "Feet Inches Meters Millimeters")
  (setq choice (getkword "\nTarget unit standard [Feet/Inches/Meters/Millimeters] <Feet>: "))
  (if (or (null choice) (= choice ""))
    (setq choice "Feet")
  )

  (setq spec (assoc choice (sds:fixunit-standards)))
  (if (null spec)
    (princ "\nUnrecognized unit standard; no settings changed.")
    (progn
      (setq old-ins (getvar "INSUNITS")
            old-lu  (getvar "LUNITS")
            old-pr  (getvar "LUPREC")
            old-ms  (getvar "MEASUREMENT")
            new-ins (cadr spec)
            new-ms  (caddr spec)
      )

      (setvar "CMDECHO" 0)
      (vla-StartUndoMark sds-undo-doc)
      (setq undo-open t)

      (setvar "INSUNITS" new-ins)
      (setvar "LUNITS" 2)
      (setvar "LUPREC" 4)
      (setvar "MEASUREMENT" new-ms)

      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-open nil)

      (princ (strcat "\n--- SDS Drawing Units Standardized: " choice " ---"))
      (princ (strcat "\n  INSUNITS    : " (sds:fixunit-ins-label old-ins)
                     " -> " (sds:fixunit-ins-label (getvar "INSUNITS"))))
      (princ (strcat "\n  LUNITS      : " (itoa old-lu)
                     " -> " (itoa (getvar "LUNITS")) " (Decimal)"))
      (princ (strcat "\n  LUPREC      : " (itoa old-pr)
                     " -> " (itoa (getvar "LUPREC"))))
      (princ (strcat "\n  MEASUREMENT : " (sds:fixunit-meas-label old-ms)
                     " -> " (sds:fixunit-meas-label (getvar "MEASUREMENT"))))
      (princ "\nExisting drawing geometry was NOT rescaled.")
    )
  )

  (if old-echo (setvar "CMDECHO" old-echo))
  (princ)
)

(princ)
