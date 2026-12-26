;;; PLDASH.lsp
;;;
;;; Cuts a polyline into separate dashes with a set dash and gap,
;;; centered on its length. The source is replaced.
;;;
;;; Use it: Turn a line into real dashes when a linetype will not plot
;;; right or the dashes must be editable.
;;;
;;; Command: PLDASH
;;; Settings: PLDASHCFG (included in this file)
;;; From the EASYCREATE suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (null *PLDASH:DASH*) (setq *PLDASH:DASH* 2.0))

(if (null *PLDASH:GAP*)  (setq *PLDASH:GAP*  3.0))

(defun pldash:print-settings ( / )
  (princ "\n==== PLDASH SETTINGS ====")
  (princ (strcat "\n  D  Dash length : " (rtos *PLDASH:DASH* 2 2) "'"))
  (princ (strcat "\n  G  Gap length  : " (rtos *PLDASH:GAP* 2 2) "'"))
  (princ "\n  Q  Done")
)

(defun pldash:show-settings ( / kw newval)
  (setq kw nil)
  (while (/= kw "Q")
    (pldash:print-settings)
    (initget "D G Q")
    (setq kw (getkword "Option [D/G/Q] <Q>: "))
    (if (null kw) (setq kw "Q"))
    (cond
      ((= kw "D")
       (initget 6)
       (setq newval (getdist (strcat "Dash length <" (rtos *PLDASH:DASH* 2 2) "'>: ")))
       (if newval (setq *PLDASH:DASH* newval))
      )
      ((= kw "G")
       (initget 6)
       (setq newval (getdist (strcat "Gap length <" (rtos *PLDASH:GAP* 2 2) "'>: ")))
       (if newval (setq *PLDASH:GAP* newval))
      )
    )
  )
)

(defun c:PLDASHCFG ( / )
  (pldash:show-settings)
  (princ)
)

(defun pldash:process-one (ent / eps total period k slack pad i
                             startdist enddist ptstart ptend cp sp ep count)
  (setq eps 1e-6)
  (setq total (vlax-curve-getDistAtParam ent (vlax-curve-getEndParam ent)))
  (setq period (+ *PLDASH:DASH* *PLDASH:GAP*))
  (if (< total (- *PLDASH:DASH* eps))
    (progn
      (princ (strcat "\n  Skipped (length " (rtos total 2 2)
                     "' shorter than dash length " (rtos *PLDASH:DASH* 2 2)
                     "')  handle=" (cdr (assoc 5 (entget ent)))))
      0
    )
    (progn
      (setq k (fix (+ (/ (+ total *PLDASH:GAP*) period) eps)))
      (if (< k 1) (setq k 1))
      (setq slack (- total (+ (* k *PLDASH:DASH*) (* (1- k) *PLDASH:GAP*))))
      (setq pad (/ slack 2.0))
      (setq count 0 i 0)
      (while (< i k)
        (setq startdist (+ pad (* i period)))
        (setq enddist   (+ startdist *PLDASH:DASH*))
        (setq ptstart (vlax-curve-getPointAtDist ent startdist))
        (setq ptend   (vlax-curve-getPointAtDist ent enddist))
        (command "_.COPY" ent "" '(0.0 0.0 0.0) '(0.0 0.0 0.0))
        (setq cp (entlast))
        (setq sp (vlax-curve-getStartPoint cp))
        (setq ep (vlax-curve-getEndPoint cp))
        (if (> (- total enddist) eps)
          (command "_.BREAK" cp "_F" ptend ep)
        )
        (if (> startdist eps)
          (command "_.BREAK" cp "_F" sp ptstart)
        )
        (setq count (1+ count))
        (setq i (1+ i))
      )
      (entdel ent)
      count
    )
  )
)

(defun c:PLDASH ( / *error* kw ss done old-cmdecho old-selcycle n i ent placed skipped)
  (defun *error* (msg)
    (if old-selcycle (setvar "SELECTIONCYCLING" old-selcycle))
    (if old-cmdecho  (setvar "CMDECHO" old-cmdecho))
    (if (and msg (not (member msg '("Function cancelled" "quit / exit abort"))))
      (princ (strcat "\nPLDASH ERROR: " msg))
    )
    (princ)
  )

  (setq ss (ssget "_I" '((0 . "LWPOLYLINE"))))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect polyline(s) to dash: ")
      (setq ss (ssget '((0 . "LWPOLYLINE"))))
    )
  )

  (if (or (null ss) (= (sslength ss) 0))
    (princ "\nPLDASH: nothing selected.")
    (progn
      (setq done nil)
      (while (not done)
        (initget "S")
        (setq kw (getkword (strcat "\nPattern: dash=" (rtos *PLDASH:DASH* 2 2)
                                    "'  gap=" (rtos *PLDASH:GAP* 2 2)
                                    "'.  Enter to confirm, or S for settings: ")))
        (if (= kw "S")
          (pldash:show-settings)
          (setq done T)
        )
      )

      (setq old-cmdecho  (getvar "CMDECHO"))
      (setq old-selcycle (getvar "SELECTIONCYCLING"))
      (setvar "CMDECHO" 0)
      (setvar "SELECTIONCYCLING" 0)

      (setq n (sslength ss) placed 0 skipped 0 i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (if (> (pldash:process-one ent) 0)
          (setq placed (1+ placed))
          (setq skipped (1+ skipped))
        )
        (setq i (1+ i))
      )

      (setvar "CMDECHO" old-cmdecho)
      (setvar "SELECTIONCYCLING" old-selcycle)

      (princ (strcat "\nPLDASH done.  " (itoa placed) " polyline(s) converted, "
                     (itoa skipped) " skipped (too short)."))
    )
  )
  (princ)
)

(princ "\nPLDASH loaded. Type PLDASH to run it.")
(princ)
