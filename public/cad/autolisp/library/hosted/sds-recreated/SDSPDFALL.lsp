;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSPDFALL — Batch plot every Paper Space layout tab cleanly to PDF
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:pdfall-norm-dir (raw / dir lastCh)
  (setq dir (if (= (type raw) 'STR) (vl-string-trim " \t\r\n" raw) ""))
  (if (= dir "")
    (progn
      (setq dir (getvar "DWGPREFIX"))
      (if (/= (type dir) 'STR)
        (setq dir "")
      )
    )
  )
  (if (> (strlen dir) 0)
    (progn
      (setq lastCh (substr dir (strlen dir) 1))
      (if (and (/= lastCh "\\") (/= lastCh "/"))
        (setq dir (strcat dir "\\"))
      )
    )
  )
  dir
)

(defun sds:pdfall-ps-layouts (doc / items nm lay)
  (setq items nil)
  (vlax-for lay (vla-get-Layouts doc)
    (setq nm (vla-get-Name lay))
    (if (and (= (type nm) 'STR) (/= (strcase nm) "MODEL"))
      (setq items (cons (list (vla-get-TabOrder lay) nm lay) items))
    )
  )
  (vl-sort items (function (lambda (a b) (< (car a) (car b)))))
)

(defun C:SDSPDFALL ( / *error* old-ce old-tab old-bg sds-undo-doc undo-on
                       rawDir folder layouts pltObj item layName
                       pdfPath res plotted)
  (defun *error* (msg)
    (if old-bg (setvar "BACKGROUNDPLOT" old-bg))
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
      (princ (strcat "\nSDSPDFALL error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        old-tab (getvar "CTAB")
        old-bg (getvar "BACKGROUNDPLOT")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on nil
        plotted 0)
  (setvar "CMDECHO" 0)
  (if old-bg (setvar "BACKGROUNDPLOT" 0))

  (setq rawDir (getstring T "\nOutput folder for PDFs <drawing folder>: "))
  (setq folder (sds:pdfall-norm-dir rawDir))
  (setq layouts (sds:pdfall-ps-layouts sds-undo-doc))

  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (if layouts
    (progn
      (setq pltObj (vla-get-Plot sds-undo-doc))
      (foreach item layouts
        (setq layName (cadr item)
              pdfPath (strcat folder layName ".pdf"))
        (setvar "CTAB" layName)
        (setq res (vl-catch-all-apply
                    'vla-PlotToFile
                    (list pltObj pdfPath "DWG To PDF.pc3")))
        (if (and (not (vl-catch-all-error-p res))
                 (not (equal res :vlax-false)))
          (setq plotted (1+ plotted))
          (princ (strcat "\n  [WARN] Could not plot layout: " layName))
        )
      )
    )
  )

  (if old-bg (setvar "BACKGROUNDPLOT" old-bg))
  (if old-tab (setvar "CTAB" old-tab))
  (if old-ce (setvar "CMDECHO" old-ce))
  (if (and undo-on sds-undo-doc)
    (progn
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-on nil)
    )
  )

  (if layouts
    (princ (strcat "\nSDSPDFALL: Plotted " (itoa plotted) " of "
                   (itoa (length layouts)) " Paper Space layout(s) to " folder))
    (princ "\nSDSPDFALL: No Paper Space layouts found. Plotted 0 PDFs.")
  )
  (princ)
)

(princ)
