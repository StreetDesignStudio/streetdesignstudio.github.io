;;; HSOLQSEL.lsp
;;;
;;; Selects every solid-fill hatch, with no prompts.
;;;
;;; Use it: Find solid fills before a black-and-white plot or to
;;; reduce file size.
;;;
;;; Command: HSOLQSEL   Aliases: SOLHSEL
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun ES:layer-visible-p (lname / ltab lrec)

  (setq ltab (tblobjname "LAYER" lname))
  (if ltab
    (progn
      (setq lrec (entget ltab))
      (and
        (= (logand (cdr (assoc 70 lrec)) 1) 0)
        (>= (cdr (assoc 62 lrec)) 0)
      )
    )
    T
  )
)

(defun ES:hatch-sweep-select (patlist / ss i ent pat result)
  (setq result (ssadd))
  (setq ss (ssget "_X" '((0 . "HATCH"))))
  (if ss
    (progn
      (setq i 0)
      (while (< i (sslength ss))
        (setq ent (ssname ss i))
        (setq pat (cdr (assoc 2 (entget ent))))
        (if (not pat) (setq pat "(unnamed)"))
        (if (and (member pat patlist) (ES:layer-visible-p (cdr (assoc 8 (entget ent)))))
          (ssadd ent result)
        )
        (setq i (1+ i))
      )
    )
  )
  result
)

(defun c:HSOLQSEL ( / ss total)
  (setq ss (ES:hatch-sweep-select (list "SOLID" "_SOLID")))
  (setq total (sslength ss))
  (if (> total 0)
    (progn
      (sssetfirst nil ss)
      (princ (strcat "\nHSOLQSEL: " (itoa total) " solid-fill HATCH(es) selected."))
    )
    (princ "\nHSOLQSEL: No solid-fill (SOLID/_SOLID) HATCH entities found in drawing.")
  )
  (princ)
)

(defun c:SOLHSEL () (c:HSOLQSEL))

(princ "\nHSOLQSEL loaded. Type HSOLQSEL to run it.")
(princ)
