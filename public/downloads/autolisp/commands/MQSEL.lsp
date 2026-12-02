;;; MQSEL.lsp
;;;
;;; Selects every multileader.
;;;
;;; Use it: Restyle or relayer all multileaders. Quick Select can do
;;; this in more clicks.
;;;
;;; Command: MQSEL   Aliases: MLQSEL
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun ES:filter-by-types (ss typelist / ssout n i ent)
  (setq ssout (ssadd))
  (if ss
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (if (member (cdr (assoc 0 (entget ent))) typelist)
          (ssadd ent ssout)
        )
        (setq i (1+ i))
      )
    )
  )
  ssout
)

(defun ES:qsel-source (typelist xfilter / ss)
  (setq ss (ssget "_I"))
  (if (and ss (> (sslength ss) 0))
    (progn
      (sssetfirst nil nil)
      (cons (ES:filter-by-types ss typelist) T)
    )
    (cons (ssget "_X" xfilter) nil)
  )
)

(defun c:MQSEL ( / ss pre wk)
  (setq wk (ES:qsel-source '("MULTILEADER") '((0 . "MULTILEADER"))))
  (setq ss (car wk) pre (cdr wk))
  (if (and ss (> (sslength ss) 0))
    (progn
      (sssetfirst nil ss)
      (princ (strcat "\n" (itoa (sslength ss)) " MULTILEADER(s) selected" (if pre " (from pre-selection)." ".")))
    )
    (princ (if pre "\nMQSEL: No MULTILEADER entities in pre-selection." "\nNo MULTILEADER entities found in drawing."))
  )
  (princ)
)

(defun c:MLQSEL () (c:MQSEL))

(princ "\nMQSEL loaded. Type MQSEL to run it.")
(princ)
