; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R052
; Command : SDSVPSC (C:SDSVPSC)
; Title   : Report viewport scale ratio
; Usage   : Run SDSVPSC and pick a Paper Space VIEWPORT to display its scale factor and 1:N ratio.
(vl-load-com)

(defun C:SDSVPSC ( / *error* old-cmdecho undo-flag sel ent ed etype
                     h-paper h-model scale ratio sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (member (strcase msg) '("FUNCTION CANCELLED" "QUIT / EXIT ABORT" "CONSOLE BREAK"))))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        undo-flag   nil
  )
  (if old-cmdecho (setvar "CMDECHO" 0))

  (setq sel (entsel "\nSelect Paper Space VIEWPORT: "))
  (cond
    ((not sel)
      (princ "\nNo object selected.")
    )
    (T
      (setq ent   (car sel)
            ed    (entget ent)
            etype (cdr (assoc 0 ed))
      )
      (cond
        ((/= etype "VIEWPORT")
          (princ "\nSelected object is not a VIEWPORT.")
        )
        (T
          (setq h-paper (cdr (assoc 41 ed))
                h-model (cdr (assoc 45 ed))
          )
          (if (and (numberp h-paper)
                   (numberp h-model)
                   (> (float h-paper) 0.0)
                   (> (float h-model) 0.0))
            (progn
              (setq scale (/ (float h-paper) (float h-model))
                    ratio (/ (float h-model) (float h-paper))
              )
              (princ
                (strcat
                  "\nViewport scale factor: " (rtos scale 2 4)
                  "  (1:" (rtos ratio 2 4) ")"
                )
              )
            )
            (princ "\nViewport has invalid or zero height; cannot compute scale.")
          )
        )
      )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
