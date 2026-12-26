;; batch-plot.lsp - Batch Plot Multiple Layouts to PDF
;; Compatible with: GSTARCAD, AutoCAD, ZWCAD, BricsCAD
;; Command: BPLOT
;; For more CAD tips, visit: https://www.gstarcad.net

(defun c:BPLOT (/ layouts)
  (setq layouts (layoutlist))
  (if (null layouts)
    (princ "\nNo layouts found.")
    (progn
      (princ (strcat "\nFound " (itoa (length layouts)) " layout(s)."))
      (princ "\nPlotting all layouts to PDF...")
      (foreach layout layouts
        (setvar 'ctab layout)
        (command "_-PLOT" "Y" "" "DWG To PDF.pc3" "ISO A4" "M" "LANDSCAPE" "N" "W" "0,0" "420,297" "1:1" "C" "Y" "GSTARCAD" "Y" "Y" "N")
      )
      (princ "\nBatch plot complete!")
    )
  )
  (princ)
)

(princ "\nBPLOT loaded. Type BPLOT to run.")
(princ)
