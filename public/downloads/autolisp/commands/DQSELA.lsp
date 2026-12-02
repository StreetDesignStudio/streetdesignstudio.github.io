;;; DQSELA.lsp
;;;
;;; Selects every dimension with no prompts and no filter.
;;;
;;; Use it: Move every dimension to a dimension layer in one step.
;;;
;;; Command: DQSELA
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun ES:layer-frozen-p (lname / ltab lrec flags)
  (setq ltab (tblobjname "LAYER" lname))
  (if ltab
    (progn
      (setq lrec (entget ltab))
      (setq flags (cdr (assoc 70 lrec)))
      (= (logand flags 1) 1)
    )
    nil
  )
)

(defun ES:is-nested-p (ent / owner ownerobj)

  (setq owner (cdr (assoc 330 (entget ent))))
  (if (null owner)
    nil
    (progn
      (setq ownerobj (cdr (assoc 2 (entget owner))))
      (if (and ownerobj
               (not (wcmatch (strcase ownerobj) "*MODEL_SPACE"))
               (not (wcmatch (strcase ownerobj) "*PAPER_SPACE")))
        T
        nil
      )
    )
  )
)

(defun c:DQSELA ( / ss ssout n i ent edata lname)
  (setq ss (ssget "_X" '((0 . "DIMENSION"))))
  (setq ssout (ssadd))
  (if ss
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (setq edata (entget ent))
        (setq lname (cdr (assoc 8 edata)))
        (if (and (not (ES:layer-frozen-p lname)) (not (ES:is-nested-p ent)))
          (ssadd ent ssout)
        )
        (setq i (1+ i))
      )
    )
  )
  (if (> (sslength ssout) 0)
    (progn
      (sssetfirst nil ssout)
      (princ (strcat "\nDQSELA: " (itoa (sslength ssout)) " dimension(s) selected (all, ignoring any pre-selection)."))
    )
    (princ "\nDQSELA: No matching dimensions (all frozen or nested).")
  )
  (princ)
)

(princ "\nDQSELA loaded. Type DQSELA to run it.")
(princ)
