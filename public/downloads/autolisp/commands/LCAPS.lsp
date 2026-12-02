;;; LCAPS.lsp
;;;
;;; Changes every layer name (except xref layers) to capitals.
;;;
;;; Use it: Make layer names consistent before merging drawings or
;;; applying a standard.
;;;
;;; Command: LCAPS   Aliases: LAYCAP
;;; From the EASYLAYER suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun EL:cmd-LCAPS ( / doc layerName allLayers lyrNames cnt)

  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq allLayers (vla-get-Layers doc))
  (setq lyrNames '())

  (vlax-for lyr allLayers
    (setq layerName (vla-get-Name lyr))
    (if (not (vl-string-search "|" layerName))
      (setq lyrNames (cons layerName lyrNames))
    )
  )

  (if (null lyrNames)
    (princ "\nNo non-xref layers found.")
    (progn
      (setq cnt 0)
      (foreach lname lyrNames
        (LCAPS:RenameLayerUpper doc lname)
        (setq cnt (1+ cnt))
      )
      (princ (strcat "\n" (itoa cnt) " non-xref layer(s) processed."))
    )
  )
  (princ)
)

(defun c:LCAPS () (EL:guard 'EL:cmd-LCAPS))

(defun LCAPS:RenameLayerUpper (doc lname / lyr upperName res)
  (setq res
    (vl-catch-all-apply
      '(lambda ()
         (setq lyr (vla-Item (vla-get-Layers doc) lname))
         (setq upperName (strcase lname))
         (if (/= lname upperName)
           (progn
             (if (vl-catch-all-error-p
                   (vl-catch-all-apply 'vla-put-Name (list lyr upperName)))
               (princ (strcat "\n  SKIP (name conflict or locked): " lname))
               (princ (strcat "\n  " lname " -> " upperName))
             )
           )
           (princ (strcat "\n  SKIP (already uppercase): " lname))
         )
       )
    )
  )
  (if (vl-catch-all-error-p res)
    (princ (strcat "\n  ERROR on layer: " lname))
  )
)

(defun EL:guard (fn / *error* saved)
  (setq saved (mapcar (function (lambda (v) (cons v (getvar v)))) '("CMDECHO" "EXPERT" "OSMODE")))
  (defun *error* (msg)
    (foreach p saved (setvar (car p) (cdr p)))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )
  (apply fn nil)
  (foreach p saved (setvar (car p) (cdr p)))
  (princ)
)

(defun c:LAYCAP () (c:LCAPS))

(princ "\nLCAPS loaded. Type LCAPS to run it.")
(princ)
