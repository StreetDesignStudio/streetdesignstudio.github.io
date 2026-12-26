(defun c:MHB ( / sset i entity tempSel )
  (setvar "CMDECHO" 0)

  ;; 1. Check whether objects are already selected (pickfirst)
  (setq sset (ssget "_I" '((0 . "HATCH"))))

  ;; 2. If nothing was pre-selected, prompt for a selection
  (if (not sset)
    (progn
      (princ "\nSelect the hatches: ")
      (setq sset (ssget '((0 . "HATCH"))))
    )
  )

  ;; 3. Process the hatches
  (if sset
    (progn
      ;; Set an undo checkpoint
      (command-s "_.UNDO" "_Begin")

      (repeat (setq i (sslength sset))
        (setq entity (ssname sset (setq i (1- i))))

        ;; Create a temporary selection containing ONLY this one hatch
        (setq tempSel (ssadd entity))

        ;; Make this selection active (needed by the following command)
        (sssetfirst nil tempSel)

        ;; Call the native command for exactly this one object
        (command-s "_.HATCHGENERATEBOUNDARY")
      )

      ;; Clear the selection completely at the end
      (sssetfirst nil nil)
      (command-s "_.UNDO" "_End")
      (princ (strcat "\nDone! Boundaries generated for " (itoa (sslength sset)) " hatches."))
    )
    (princ "\nNo hatches selected.")
  )

  (setvar "CMDECHO" 1)
  (princ)
)
