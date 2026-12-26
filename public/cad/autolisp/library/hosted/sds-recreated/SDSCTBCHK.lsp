;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSCTBCHK — Audit plot style table (CTB/STB) and plotter assignments across all layouts
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:ctbchk-safe-str (val)
  (if (= (type val) 'STR) val "")
)

(defun sds:ctbchk-ps-layouts (doc / acc nm lay)
  (setq acc nil)
  (vlax-for lay (vla-get-Layouts doc)
    (setq nm (sds:ctbchk-safe-str (vla-get-Name lay)))
    (if (and (/= nm "") (/= (strcase nm) "MODEL"))
      (setq acc (cons (list (vla-get-TabOrder lay) nm lay) acc))
    )
  )
  (vl-sort acc (function (lambda (a b) (< (car a) (car b)))))
)

(defun C:SDSCTBCHK ( / *error* old-ce doc layouts item lay tabOrd
                       layName cfg media ctb ctbKey uniqueCtbs statusMsg)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSCTBCHK error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        doc (vla-get-ActiveDocument (vlax-get-acad-object))
        uniqueCtbs nil)
  (setvar "CMDECHO" 0)

  (setq layouts (sds:ctbchk-ps-layouts doc))
  (princ "\n=== SDSCTBCHK: Layout Plot Style & Plotter Audit ===")

  (if (null layouts)
    (princ "\n  (No Paper Space layouts found)")
    (foreach item layouts
      (setq tabOrd (car item)
            layName (cadr item)
            lay (caddr item)
            cfg (sds:ctbchk-safe-str (vla-get-ConfigName lay))
            media (sds:ctbchk-safe-str (vla-get-CanonicalMediaName lay))
            ctb (vl-string-trim " \t" (sds:ctbchk-safe-str (vla-get-StyleSheet lay))))
      (if (/= ctb "")
        (progn
          (setq ctbKey (strcase ctb))
          (if (not (member ctbKey uniqueCtbs))
            (setq uniqueCtbs (cons ctbKey uniqueCtbs))
          )
        )
      )
      (princ (strcat "\n  Tab " (itoa tabOrd)
                     " | " layName
                     " | Plotter: " (if (/= cfg "") cfg "<None>")
                     " | Media: " (if (/= media "") media "<None>")
                     " | StyleSheet: " (if (/= ctb "") ctb "<None>")))
    )
  )

  (setq statusMsg
    (if (> (length uniqueCtbs) 1)
      "INCONSISTENT CTB"
      "CONSISTENT CTB"
    )
  )
  (princ (strcat "\nSummary: " (itoa (length layouts)) " layout(s), "
                 (itoa (length uniqueCtbs)) " distinct StyleSheet(s) -> "
                 statusMsg))

  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
