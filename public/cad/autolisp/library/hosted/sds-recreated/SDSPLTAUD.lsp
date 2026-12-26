;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSPLTAUD — Export all layout plot setups (device, media, CTB, viewport count) to CSV
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:pltaud-safe-str (val)
  (if (= (type val) 'STR) val "")
)

(defun sds:pltaud-csv-cell (val / s idx len ch out needsQ)
  (setq s (sds:pltaud-safe-str val)
        needsQ (or (vl-string-search "," s)
                   (vl-string-search "\"" s)
                   (vl-string-search "\n" s)
                   (vl-string-search "\r" s)))
  (if needsQ
    (progn
      (setq idx 1
            len (strlen s)
            out "\"")
      (while (<= idx len)
        (setq ch (substr s idx 1))
        (if (= ch "\"")
          (setq out (strcat out "\"\""))
          (setq out (strcat out ch))
        )
        (setq idx (1+ idx))
      )
      (strcat out "\"")
    )
    s
  )
)

(defun sds:pltaud-count-vps ( / en ed vpId tabName key counts entry)
  (setq counts nil
        en (entnext))
  (while en
    (setq ed (entget en))
    (if (= (cdr (assoc 0 ed)) "VIEWPORT")
      (progn
        (setq vpId (cdr (assoc 69 ed))
              tabName (cdr (assoc 410 ed)))
        (if (and (numberp vpId)
                 (> vpId 1)
                 (= (type tabName) 'STR)
                 (/= (strcase tabName) "MODEL"))
          (progn
            (setq key (strcase tabName)
                  entry (assoc key counts))
            (if entry
              (setq counts (subst (cons key (1+ (cdr entry))) entry counts))
              (setq counts (cons (cons key 1) counts))
            )
          )
        )
      )
    )
    (setq en (entnext en))
  )
  counts
)

(defun sds:pltaud-ps-layouts (doc / acc nm lay)
  (setq acc nil)
  (vlax-for lay (vla-get-Layouts doc)
    (setq nm (sds:pltaud-safe-str (vla-get-Name lay)))
    (if (and (/= nm "") (/= (strcase nm) "MODEL"))
      (setq acc (cons (list (vla-get-TabOrder lay) nm lay) acc))
    )
  )
  (vl-sort acc (function (lambda (a b) (< (car a) (car b)))))
)

(defun C:SDSPLTAUD ( / *error* old-ce doc fh rawPath csvPath
                       vpCounts layouts item tabOrd layName lay
                       cfg media ctb vpRec vpNum line rows)
  (defun *error* (msg)
    (if fh
      (progn
        (close fh)
        (setq fh nil)
      )
    )
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSPLTAUD error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        doc (vla-get-ActiveDocument (vlax-get-acad-object))
        fh nil
        rows 0)
  (setvar "CMDECHO" 0)

  (setq rawPath (getstring T "\nOutput CSV file path: "))
  (setq csvPath (vl-string-trim " \t\r\n" (sds:pltaud-safe-str rawPath)))

  (if (= csvPath "")
    (princ "\nSDSPLTAUD: No output CSV path specified.")
    (progn
      (setq vpCounts (sds:pltaud-count-vps)
            layouts (sds:pltaud-ps-layouts doc)
            fh (open csvPath "w"))
      (if (null fh)
        (princ (strcat "\nSDSPLTAUD: Unable to open file for writing: " csvPath))
        (progn
          (write-line "TabOrder,LayoutName,Plotter,Media,StyleSheet,Viewports" fh)
          (foreach item layouts
            (setq tabOrd (car item)
                  layName (cadr item)
                  lay (caddr item)
                  cfg (sds:pltaud-safe-str (vla-get-ConfigName lay))
                  media (sds:pltaud-safe-str (vla-get-CanonicalMediaName lay))
                  ctb (sds:pltaud-safe-str (vla-get-StyleSheet lay))
                  vpRec (assoc (strcase layName) vpCounts)
                  vpNum (if vpRec (cdr vpRec) 0)
                  line (strcat (itoa tabOrd) ","
                               (sds:pltaud-csv-cell layName) ","
                               (sds:pltaud-csv-cell cfg) ","
                               (sds:pltaud-csv-cell media) ","
                               (sds:pltaud-csv-cell ctb) ","
                               (itoa vpNum)))
            (write-line line fh)
            (setq rows (1+ rows))
          )
          (close fh)
          (setq fh nil)
          (princ (strcat "\nSDSPLTAUD: Wrote " (itoa rows)
                         " layout row(s) to " csvPath))
        )
      )
    )
  )

  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
