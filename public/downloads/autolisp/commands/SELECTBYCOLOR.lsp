;;; SELECTBYCOLOR.lsp
;;;
;;; Selects objects by color number (1 to 254), or every object whose
;;; color is not ByLayer.
;;;
;;; Use it: Find objects with hard-coded colors that should be
;;; ByLayer, then fix them.
;;;
;;; Command: SELECTBYCOLOR   Aliases: CLQS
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

(defun ES:trim (s / i j)
  (setq i 1)
  (while (and (<= i (strlen s)) (= (substr s i 1) " ")) (setq i (1+ i)))
  (setq j (strlen s))
  (while (and (>= j i) (= (substr s j 1) " ")) (setq j (1- j)))
  (if (> i j) "" (substr s i (1+ (- j i))))
)

(defun ES:safe-atoi (s / n)
  (setq n (atoi s))
  (if (and (= n 0) (/= s "0")) nil n)
)

(defun c:SELECTBYCOLOR ( / input inputU mode colornum ss ssout n i ent edata cval lname total)
  (princ "\n---------------------------------------------------------")
  (princ "\n SELECTBYCOLOR - AutoCAD Color Index (ACI) Reference")
  (princ "\n---------------------------------------------------------")
  (princ "\n   1 Red         4 Cyan         7 White/Black")
  (princ "\n   2 Yellow      5 Blue         8 Gray (dark)")
  (princ "\n   3 Green       6 Magenta      9 Gray (light)")
  (princ "\n---------------------------------------------------------")
  (setq input (ES:trim (getstring T "\nColor number (1-254), or NONBYLAYER for all non-ByLayer: ")))
  (setq inputU (strcase input))
  (setq mode nil)
  (cond
    ((= input "")
      (princ "\nSELECTBYCOLOR: No entry. Aborted.")
    )
    ((= inputU "NONBYLAYER")
      (setq mode 'NONBYLAYER)
    )
    (T
      (setq colornum (ES:safe-atoi input))
      (if (and colornum (>= colornum 1) (<= colornum 254))
        (setq mode 'COLORNUM)
        (princ "\nSELECTBYCOLOR: Invalid entry -- must be 1-254 or NONBYLAYER.")
      )
    )
  )
  (setq ssout (ssadd))
  (cond
    ((eq mode 'COLORNUM)
      (setq ss (ssget "_X" (list (cons 62 colornum))))
      (if ss
        (progn
          (setq n (sslength ss) i 0)
          (while (< i n)
            (setq ent (ssname ss i))
            (setq edata (entget ent))
            (setq lname (cdr (assoc 8 edata)))
            (if (ES:layer-visible-p lname) (ssadd ent ssout))
            (setq i (1+ i))
          )
        )
      )
      (setq total (sslength ssout))
      (if (> total 0)
        (progn
          (sssetfirst nil ssout)
          (princ (strcat "\nSELECTBYCOLOR: " (itoa total) " entity(ies) with color " (itoa colornum) " selected."))
        )
        (princ (strcat "\nSELECTBYCOLOR: No entities found with color " (itoa colornum) "."))
      )
    )
    ((eq mode 'NONBYLAYER)
      (setq ss (ssget "_X"))
      (if ss
        (progn
          (setq n (sslength ss) i 0)
          (while (< i n)
            (setq ent (ssname ss i))
            (setq edata (entget ent))
            (setq lname (cdr (assoc 8 edata)))
            (setq cval (cdr (assoc 62 edata)))
            (if (and cval (/= cval 256) (ES:layer-visible-p lname))
              (ssadd ent ssout)
            )
            (setq i (1+ i))
          )
        )
      )
      (setq total (sslength ssout))
      (if (> total 0)
        (progn
          (sssetfirst nil ssout)
          (princ (strcat "\nSELECTBYCOLOR: " (itoa total) " non-ByLayer entity(ies) selected (overridden color + ByBlock)."))
        )
        (princ "\nSELECTBYCOLOR: No non-ByLayer entities found.")
      )
    )
  )
  (princ)
)

(defun c:CLQS () (c:SELECTBYCOLOR))

(princ "\nSELECTBYCOLOR loaded. Type SELECTBYCOLOR to run it.")
(princ)
