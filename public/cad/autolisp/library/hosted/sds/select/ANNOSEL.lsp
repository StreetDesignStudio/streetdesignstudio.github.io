;;; ANNOSEL.lsp
;;;
;;; Selects TEXT, MTEXT, multileaders and dimensions. Blocks are never
;;; included.
;;;
;;; Use it: Move all annotation to an annotation layer, or confirm
;;; nothing is left on layer 0.
;;;
;;; Command: ANNOSEL   Aliases: ANNOQSEL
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

(defun c:ANNOSEL ( / ss ssout n i ent total pre wk)
  (setq wk (ES:qsel-source
             '("TEXT" "MTEXT" "MULTILEADER" "DIMENSION")
             '((-4 . "<OR") (0 . "TEXT") (0 . "MTEXT") (0 . "MULTILEADER")
               (0 . "DIMENSION") (-4 . "OR>"))
           ))
  (setq ss (car wk) pre (cdr wk))
  (setq ssout (ssadd))
  (if ss
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (ssadd ent ssout)
        (setq i (1+ i))
      )
    )
  )
  (setq total (sslength ssout))
  (if (> total 0)
    (progn
      (sssetfirst nil ssout)
      (princ (strcat "\nANNOSEL: " (itoa total) " annotation entity(ies) selected (TEXT/MTEXT/MULTILEADER/DIMENSION, no blocks"
                     (if pre ", from pre-selection" "")
                     ")."))
    )
    (princ (if pre "\nANNOSEL: No annotation entities in pre-selection." "\nANNOSEL: No annotation entities found."))
  )
  (princ)
)

(defun c:ANNOQSEL () (c:ANNOSEL))

(princ "\nANNOSEL loaded. Type ANNOSEL to run it.")
(princ)
