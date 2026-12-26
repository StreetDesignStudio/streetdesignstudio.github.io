;;; SELECTSIMILARBYCOLOR.lsp
;;;
;;; Pick one object to select every other object with the same
;;; assigned color. Does nothing if the picked object is ByLayer.
;;;
;;; Use it: Pick one off-standard colored object and gather every
;;; other object with that color.
;;;
;;; Command: SELECTSIMILARBYCOLOR   Aliases: SSBC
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

(defun c:SELECTSIMILARBYCOLOR ( / ent edata cval ss ssout n i cand cedata clname total)
  (setq ent (car (entsel "\nSelect an entity with a hardcoded color: ")))
  (if (not ent)
    (princ "\nSELECTSIMILARBYCOLOR: Nothing selected.")
    (progn
      (setq edata (entget ent))
      (setq cval (cdr (assoc 62 edata)))
      (if (or (not cval) (= cval 256))
        (princ "\nSELECTSIMILARBYCOLOR: Picked entity's color is ByLayer -- no action taken.")
        (progn
          (setq ss (ssget "_X" (list (cons 62 cval))))
          (setq ssout (ssadd))
          (if ss
            (progn
              (setq n (sslength ss) i 0)
              (while (< i n)
                (setq cand (ssname ss i))
                (setq cedata (entget cand))
                (setq clname (cdr (assoc 8 cedata)))
                (if (ES:layer-visible-p clname) (ssadd cand ssout))
                (setq i (1+ i))
              )
            )
          )
          (setq total (sslength ssout))
          (if (> total 0)
            (progn
              (sssetfirst nil ssout)
              (princ (strcat "\nSELECTSIMILARBYCOLOR: " (itoa total) " entity(ies) with color "
                             (if (= cval 0) "ByBlock" (itoa cval)) " selected."))
            )
            (princ "\nSELECTSIMILARBYCOLOR: No matching entities found.")
          )
        )
      )
    )
  )
  (princ)
)

(defun c:SSBC () (c:SELECTSIMILARBYCOLOR))

(princ "\nSELECTSIMILARBYCOLOR loaded. Type SELECTSIMILARBYCOLOR to run it.")
(princ)
