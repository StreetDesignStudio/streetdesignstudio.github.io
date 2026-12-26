;;; LINQSEL.lsp
;;;
;;; Selects LINE objects only.
;;;
;;; Use it: Find stray LINE objects in a drawing that should be all
;;; polylines.
;;;
;;; Command: LINQSEL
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

(defun ES:geoqsel-run (typelist filterlist label / ss pre wk)
  (setq wk (ES:qsel-source typelist filterlist))
  (setq ss (car wk) pre (cdr wk))
  (if (and ss (> (sslength ss) 0))
    (progn
      (sssetfirst nil ss)
      (princ (strcat "\n" (itoa (sslength ss)) " " label " entity(ies) selected" (if pre " (from pre-selection)." ".")))
    )
    (princ (if pre (strcat "\nNo " label " entities in pre-selection.") (strcat "\nNo " label " entities found in drawing.")))
  )
)

(defun c:LINQSEL ()
  (ES:geoqsel-run '("LINE") '((0 . "LINE")) "LINE")
  (princ)
)

(princ "\nLINQSEL loaded. Type LINQSEL to run it.")
(princ)
