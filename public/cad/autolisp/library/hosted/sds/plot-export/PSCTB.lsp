;;; PSCTB.lsp
;;;
;;; Assigns one plot style table to every layout, including Model.
;;; Remembers the last table used.
;;;
;;; Use it: Make every layout plot with the same plot style table in
;;; one step.
;;;
;;; Command: PSCTB
;;; From the EASYWORKFLOW suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun c:PSCTB ( / def nm doc cnt bad ext)
  (setq def (getenv "EasyWorkflowPlotStyle"))
  (if (= def "") (setq def nil))
  (setq nm (getstring T (strcat "\nPlot style table for every layout"
                                (if def (strcat " <" def ">") "") ": ")))
  (if (= nm "") (setq nm def))
  (if (or (null nm) (= nm ""))
    (princ "\nPSCTB: no plot style table given.")
    (progn
      (setq nm (vl-string-trim " \"" nm))
      (setq ext (vl-filename-extension nm))
      (if (not (and ext (member (strcase ext) '(".CTB" ".STB"))))
        (setq nm (strcat nm (if (= (getvar "PSTYLEMODE") 1) ".ctb" ".stb")))
      )
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) cnt 0 bad 0)
      (vlax-for lay (vla-get-Layouts doc)
        (if (vl-catch-all-error-p (vl-catch-all-apply 'vla-put-StyleSheet (list lay nm)))
          (setq bad (1+ bad))
          (setq cnt (1+ cnt))
        )
      )
      (if (> cnt 0) (setenv "EasyWorkflowPlotStyle" nm))
      (vl-catch-all-apply 'vla-Regen (list doc acAllViewports))
      (princ (strcat "\nPSCTB: " nm " assigned to " (itoa cnt) " layout(s)."))
      (if (> bad 0)
        (princ (strcat "\n  " (itoa bad) " layout(s) refused it. Check the name, and that the drawing uses "
                       (if (= (vl-filename-extension nm) ".stb") "named" "color-dependent")
                       " plot styles."))
      )
    )
  )
  (princ)
)

(princ "\nPSCTB loaded. Type PSCTB to run it.")
(princ)
