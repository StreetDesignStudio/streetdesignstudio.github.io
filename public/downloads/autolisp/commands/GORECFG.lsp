;;; GORECFG.lsp
;;;
;;; Sets mark angle, length, spacing, extension and the minimum
;;; extension kept.
;;;
;;; Use it: Set once for your usual angle, spacing and mark length.
;;;
;;; Command: GORECFG
;;; From the EASYCREATE suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (null *GORE:ANGLE*)   (setq *GORE:ANGLE*   45.0))

(if (null *GORE:LENGTH*)  (setq *GORE:LENGTH*  2.0))

(if (null *GORE:OFFSET*)  (setq *GORE:OFFSET*  20.0))

(if (null *GORE:EXTEND*)  (setq *GORE:EXTEND*  T))

(if (null *GORE:EXTEND-MINDIST*) (setq *GORE:EXTEND-MINDIST* 10.0))

(defun gore:print-settings ( / )
  (princ "\n==== GORE SETTINGS ====")
  (princ (strcat "\n  A  Angle (deg, CCW off baseline) : " (rtos *GORE:ANGLE* 2 1)))
  (princ (strcat "\n  L  Diagonal length (ft, total)   : " (rtos *GORE:LENGTH* 2 2) "'"))
  (princ (strcat "\n  O  Offset (midpt-to-midpt, ft)   : " (rtos *GORE:OFFSET* 2 2) "'"))
  (princ (strcat "\n  E  Extend ticks to nearest boundary after creation: " (if *GORE:EXTEND* "ON" "OFF")))
  (princ (strcat "\n  M  Min extend distance to keep (ft, else reverted) : " (rtos *GORE:EXTEND-MINDIST* 2 1) "'"))
  (princ "\n  Q  Done")
)

(defun gore:show-settings ( / kw newval)
  (setq kw nil)
  (while (/= kw "Q")
    (gore:print-settings)
    (initget "A L O E M Q")
    (setq kw (getkword "Option [A/L/O/E/M/Q] <Q>: "))
    (if (null kw) (setq kw "Q"))
    (cond
      ((= kw "A")
       (setq newval (getreal (strcat "Angle, degrees CCW off baseline <"
                                    (rtos *GORE:ANGLE* 2 1) ">: ")))
       (if newval (setq *GORE:ANGLE* newval))
      )
      ((= kw "L")
       (initget 6)
       (setq newval (getdist (strcat "Diagonal length (total) <"
                                    (rtos *GORE:LENGTH* 2 2) "'>: ")))
       (if newval (setq *GORE:LENGTH* newval))
      )
      ((= kw "O")
       (initget 6)
       (setq newval (getdist (strcat "Offset, midpoint-to-midpoint <"
                                    (rtos *GORE:OFFSET* 2 2) "'>: ")))
       (if newval (setq *GORE:OFFSET* newval))
      )
      ((= kw "E")
       (setq *GORE:EXTEND* (not *GORE:EXTEND*))
      )
      ((= kw "M")
       (initget 4)
       (setq newval (getdist (strcat "Min extend distance to keep <"
                                    (rtos *GORE:EXTEND-MINDIST* 2 1) "'>: ")))
       (if newval (setq *GORE:EXTEND-MINDIST* newval))
      )
    )
  )
)

(defun c:GORECFG ( / )
  (gore:show-settings)
  (princ)
)

(princ "\nGORECFG loaded. Type GORECFG to run it.")
(princ)
