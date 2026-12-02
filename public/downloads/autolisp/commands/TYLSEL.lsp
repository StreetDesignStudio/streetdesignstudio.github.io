;;; TYLSEL.lsp
;;;
;;; Selects by object type and layer together. Choose the type from a
;;; list and then the layers that type is on, or pick one object to
;;; use its type and layer.
;;;
;;; Use it: Select only the text on one layer, or only the polylines
;;; on it, without building a Quick Select filter.
;;;
;;; Command: TYLSEL   Aliases: SELECTBYTYPELAYER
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

(defun ES:split-comma (s / result pos)
  (setq result nil)
  (while (setq pos (vl-string-search "," s))
    (setq result (append result (list (substr s 1 pos))))
    (setq s (substr s (+ pos 2)))
  )
  (append result (list s))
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

(defun ES:parse-numlist (s maxval / parts tok result n ok)
  (setq parts (ES:split-comma s))
  (setq result nil ok T)
  (foreach tok parts
    (setq tok (ES:trim tok))
    (setq n (if (> (strlen tok) 0) (ES:safe-atoi tok) nil))
    (if (and n (> n 0) (<= n maxval))
      (setq result (append result (list n)))
      (setq ok nil)
    )
  )
  (if ok result nil)
)

(defun ES:lqsel-wcpattern (lyrs / s first ln)
  (setq s "" first T)
  (foreach ln lyrs
    (setq s (strcat s (if first "" ",") ln))
    (setq first nil)
  )
  s
)

(defun ES:lqsel-joincsv (lst / s first x)
  (setq s "" first T)
  (foreach x lst
    (setq s (strcat s (if first "" ", ") x))
    (setq first nil)
  )
  s
)

(defun ES:tylsel-typelist ()
  '("LINE" "ARC" "CIRCLE" "LWPOLYLINE" "POLYLINE" "TEXT" "MTEXT"
    "INSERT" "DIMENSION" "MULTILEADER" "HATCH" "ELLIPSE" "SPLINE"
    "POINT" "SOLID" "WIPEOUT" "IMAGE")
)

(defun ES:tylsel-layers-for-type (etype / ss i ent lyrs lname)
  (setq ss (ssget "_X" (list (cons 0 etype))))
  (setq lyrs nil)
  (if ss
    (progn
      (setq i 0)
      (while (< i (sslength ss))
        (setq ent (ssname ss i))
        (setq lname (cdr (assoc 8 (entget ent))))
        (if (and (not (member lname lyrs)) (ES:layer-selectable-p lname))
          (setq lyrs (cons lname lyrs))
        )
        (setq i (1+ i))
      )
    )
  )
  (vl-sort lyrs '<)
)

(defun ES:tylsel-run (etype lnames / ss)
  (setq ss (ssget "_X" (list (cons 0 etype) (cons 8 (ES:lqsel-wcpattern lnames)))))
  (if (and ss (> (sslength ss) 0))
    (progn
      (sssetfirst nil ss)
      (princ (strcat "\n" (itoa (sslength ss)) " " etype " entity(ies) selected on "
                     (itoa (length lnames)) " layer(s): " (ES:lqsel-joincsv lnames)))
    )
    (princ (strcat "\nNo " etype " entities found on the selected layer(s)."))
  )
)

(defun c:TYLSEL ( / kw ent edata etype lname types i lyrs nums allnames)

  (initget "Menu Pick")
  (princ "\nBuild filter by [Menu/Pick] <Menu>: ")
  (setq kw (getkword))
  (if (not kw) (setq kw "Menu"))

  (cond

    ((= kw "Pick")
      (setq ent (car (entsel "\nPick one entity to seed type + layer: ")))
      (if (not ent)
        (princ "\nNothing picked. Aborted.")
        (progn
          (setq edata (entget ent))
          (setq etype (cdr (assoc 0 edata)))
          (setq lname (cdr (assoc 8 edata)))
          (princ (strcat "\nSeeded: Type=" etype "  Layer=" lname))
          (initget "Yes No")
          (princ "\nRun with these values? [Yes/No] <Yes>: ")
          (setq kw (getkword))
          (if (or (not kw) (= kw "Yes"))
            (ES:tylsel-run etype (list lname))
            (progn
              (setq lyrs (ES:tylsel-layers-for-type etype))
              (princ (strcat "\nLayers present on " etype " entities:"))
              (setq i 1)
              (foreach lname lyrs (princ (strcat "\n  " (itoa i) ". " lname)) (setq i (1+ i)))
              (initget 0)
              (setq nums (ES:parse-numlist (getstring T "\nLayer number(s), comma-separated: ") (length lyrs)))
              (if nums
                (progn
                  (setq allnames nil)
                  (foreach i nums
                    (setq lname (nth (1- i) lyrs))
                    (if (not (member lname allnames)) (setq allnames (cons lname allnames)))
                  )
                  (ES:tylsel-run etype allnames)
                )
                (princ "\nInvalid entry.")
              )
            )
          )
        )
      )
    )

    (T
      (setq types (ES:tylsel-typelist))
      (princ "\n---------------------------------------------------------")
      (princ "\n TYLSEL - Select Entity Type")
      (princ "\n---------------------------------------------------------")
      (setq i 1)
      (foreach etype types (princ (strcat "\n  " (itoa i) ". " etype)) (setq i (1+ i)))
      (princ "\n---------------------------------------------------------")
      (initget 1)
      (setq i (getint "\nType number: "))
      (if (not (and i (> i 0) (<= i (length types))))
        (princ "\nInvalid entry.")
        (progn
          (setq etype (nth (1- i) types))
          (setq lyrs (ES:tylsel-layers-for-type etype))
          (if (not lyrs)
            (princ (strcat "\nNo " etype " entities found in drawing."))
            (progn
              (princ (strcat "\n---------------------------------------------------------"))
              (princ (strcat "\n Layers present on " etype " entities"))
              (princ "\n---------------------------------------------------------")
              (setq i 1)
              (foreach lname lyrs (princ (strcat "\n  " (itoa i) ". " lname)) (setq i (1+ i)))
              (princ "\n---------------------------------------------------------")
              (initget 0)
              (setq nums (ES:parse-numlist (getstring T "\nLayer number(s), comma-separated: ") (length lyrs)))
              (if nums
                (progn
                  (setq allnames nil)
                  (foreach i nums
                    (setq lname (nth (1- i) lyrs))
                    (if (not (member lname allnames)) (setq allnames (cons lname allnames)))
                  )
                  (ES:tylsel-run etype allnames)
                )
                (princ "\nInvalid entry.")
              )
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun c:SELECTBYTYPELAYER () (c:TYLSEL))

(princ "\nTYLSEL loaded. Type TYLSEL to run it.")
(princ)
