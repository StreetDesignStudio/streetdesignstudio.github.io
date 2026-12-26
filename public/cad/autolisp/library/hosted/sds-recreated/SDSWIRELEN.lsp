;;; SDSWIRELEN.lsp — Total signal wire/cable linear feet by conduit run plus slack allowance
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:wlen-curve-len (ent / endp res)
  (if (and ent (= (type ent) 'ENAME))
    (progn
      (setq endp (vl-catch-all-apply 'vlax-curve-getEndParam (list ent)))
      (if (and (not (vl-catch-all-error-p endp)) (numberp endp))
        (progn
          (setq res (vl-catch-all-apply 'vlax-curve-getDistAtParam (list ent endp)))
          (if (and (not (vl-catch-all-error-p res)) (numberp res) (>= res 0.0))
            res
            nil
          )
        )
        nil
      )
    )
    nil
  )
)

(defun C:SDSWIRELEN (/ *error* old-echo ss mult slack idx n ent len grossLen runCount totalSlack totalWire)
  (setq old-echo (getvar "CMDECHO"))
  (defun *error* (msg)
    (if old-echo (setvar "CMDECHO" old-echo))
    (if (and (= (type msg) 'STR)
             (not (member msg '("Function cancelled" "quit / exit abort")))
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSWIRELEN error: " msg))
    )
    (princ)
  )

  (princ "\nSelect conduit curves (LINE, LWPOLYLINE, ARC, SPLINE): ")
  (setq ss (ssget '((0 . "LINE,LWPOLYLINE,ARC,SPLINE"))))
  (if (or (null ss) (= (sslength ss) 0))
    (princ "\nSDSWIRELEN: No conduit curves selected.")
    (progn
      (setq mult (getint "\nConductor multiplier (>= 1) <1>: "))
      (if (null mult) (setq mult 1))
      (setq slack (getreal "\nSlack allowance in feet per run (>= 0) <15.0>: "))
      (if (null slack) (setq slack 15.0))
      (cond
        ((< mult 1)
          (princ "\nError: Conductor multiplier must be at least 1.")
        )
        ((< slack 0.0)
          (princ "\nError: Slack allowance per run cannot be negative.")
        )
        (T
          (setq idx 0
                n (sslength ss)
                grossLen 0.0
                runCount 0
          )
          (while (< idx n)
            (setq ent (ssname ss idx)
                  len (sds:wlen-curve-len ent)
            )
            (if len
              (setq grossLen (+ grossLen len)
                    runCount (1+ runCount)
              )
            )
            (setq idx (1+ idx))
          )
          (if (= runCount 0)
            (princ "\nSDSWIRELEN: No measurable conduit runs found.")
            (progn
              (setq totalSlack (* runCount slack)
                    totalWire (* (+ grossLen totalSlack) mult)
              )
              (princ
                (strcat
                  "\n--- SDSWIRELEN: Signal Wire/Cable Takeoff ---"
                  "\n  Conduit Runs   : " (itoa runCount)
                  "\n  Conduit Length : " (rtos grossLen 2 2) " LF"
                  "\n  Total Slack    : " (rtos totalSlack 2 2) " LF (" (rtos slack 2 2) " LF/run)"
                  "\n  Multiplier     : " (itoa mult) "x"
                  "\n  Total Wire Len : " (rtos totalWire 2 2) " LF"
                )
              )
            )
          )
        )
      )
    )
  )
  (setvar "CMDECHO" old-echo)
  (princ)
)

(princ)
