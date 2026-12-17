;;; TEXTFLIP.lsp
;;;
;;; Toggles the upside-down flag on selected TEXT. Position, height
;;; and justification stay the same. Run it again to flip back.
;;;
;;; Use it: Fix text that reads upside down after a mirror or
;;; rotation.
;;;
;;; Command: TEXTFLIP
;;; From the EASYTEXT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun TXF:get71 (ed / v)
  (setq v (assoc 71 ed))
  (if v (cdr v) 0)
)

(defun TXF:set71 (ed newval / old)
  (setq old (assoc 71 ed))
  (if old
    (subst (cons 71 newval) old ed)
    (append ed (list (cons 71 newval)))
  )
)

(defun TXF:flip (ent / ed old new)
  (setq ed  (entget ent)
        old (TXF:get71 ed)
        new (boole 6 old 4))
  (if (entmod (TXF:set71 ed new))
    (progn (entupd ent) T)
  )
)

(defun c:TEXTFLIP ( / *error* ss n i ent total skipped result)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*")))
      (princ (strcat "\nTEXTFLIP error: " msg)))
    (princ))

  (setq ss (ssget "_I" '((0 . "TEXT"))))
  (if (null ss)
    (progn
      (princ "\nSelect text to flip (window, crossing, or fence):")
      (setq ss (ssget '((0 . "TEXT"))))
    )
  )

  (if (null ss)
    (princ "\nTEXTFLIP: nothing selected.")
    (progn
      (setq n (sslength ss) i 0 total 0 skipped 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (setq result (vl-catch-all-apply 'TXF:flip (list ent)))
        (if (or (null result) (vl-catch-all-error-p result))
          (progn
            (setq skipped (1+ skipped))
            (princ (strcat "\n  Skipped entity (error: "
                           (if result (vl-catch-all-error-message result) "entmod rejected edit")
                           ")  handle=" (cdr (assoc 5 (entget ent)))))
          )
          (setq total (1+ total))
        )
        (setq i (1+ i))
      )
      (princ (strcat "\nTEXTFLIP done.  Flipped: " (itoa total)
                     (if (> skipped 0) (strcat "  Skipped: " (itoa skipped)) "")))
    )
  )
  (princ)
)

(princ "\nTEXTFLIP loaded. Type TEXTFLIP to run it.")
(princ)
