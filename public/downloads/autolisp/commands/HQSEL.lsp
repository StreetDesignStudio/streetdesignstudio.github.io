;;; HQSEL.lsp
;;;
;;; Selects every hatch.
;;;
;;; Use it: Move every hatch to a hatch layer or send them all to the
;;; back.
;;;
;;; Command: HQSEL   Aliases: HATCHQSEL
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

(defun c:HQSEL ( / ss pre wk)
  (setq wk (ES:qsel-source '("HATCH") '((0 . "HATCH"))))
  (setq ss (car wk) pre (cdr wk))
  (if (and ss (> (sslength ss) 0))
    (progn
      (sssetfirst nil ss)
      (princ (strcat "\n" (itoa (sslength ss)) " HATCH(es) selected" (if pre " (from pre-selection)." ".")))
    )
    (princ (if pre "\nHQSEL: No HATCH entities in pre-selection." "\nHQSEL: No HATCH entities found in drawing."))
  )
  (princ)
)

(defun c:HATCHQSEL () (c:HQSEL))

(princ "\nHQSEL loaded. Type HQSEL to run it.")
(princ)
