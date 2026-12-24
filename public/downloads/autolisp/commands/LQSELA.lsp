;;; LQSELA.lsp
;;;
;;; Selects every object on every selectable layer.
;;;
;;; Use it: Select everything on selectable layers, similar to Ctrl+A.
;;;
;;; Command: LQSELA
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

(defun ES:layer-is-xref-p (lname)
  (if (vl-string-search "|" lname) T nil)
)

(defun ES:layer-selectable-p (lname)
  (and (ES:layer-visible-p lname) (not (ES:layer-is-xref-p lname)))
)

(defun ES:lqsel-wcpattern (lyrs / s first ln)
  (setq s "" first T)
  (foreach ln lyrs
    (setq s (strcat s (if first "" ",") ln))
    (setq first nil)
  )
  s
)

(defun ES:lqsel-all-layers ( / lyrs ltab lname)
  (setq lyrs nil)
  (setq ltab (tblnext "LAYER" T))
  (while ltab
    (setq lname (cdr (assoc 2 ltab)))
    (if (ES:layer-selectable-p lname)
      (setq lyrs (cons lname lyrs))
    )
    (setq ltab (tblnext "LAYER"))
  )
  (vl-sort lyrs '<)
)

(defun ES:layer-unlocked-p (lname / ltab)
  (setq ltab (tblobjname "LAYER" lname))
  (if ltab (= (logand (cdr (assoc 70 (entget ltab))) 4) 0) T)
)

(defun c:LQSELA ( / lyrs ssout)
  (setq lyrs (vl-remove-if-not 'ES:layer-unlocked-p (ES:lqsel-all-layers)))
  (if (not lyrs)
    (princ "\nLQSELA: No selectable layers found.")
    (progn
      (setq ssout (ssget "_X" (list (cons 8 (ES:lqsel-wcpattern lyrs)))))
      (if (and ssout (> (sslength ssout) 0))
        (progn
          (sssetfirst nil ssout)
          (princ (strcat "\nLQSELA: " (itoa (sslength ssout)) " entity(ies) selected on "
                         (itoa (length lyrs)) " selectable layer(s)."))
        )
        (princ "\nLQSELA: No entities found on selectable layers.")
      )
    )
  )
  (princ)
)

(princ "\nLQSELA loaded. Type LQSELA to run it.")
(princ)
