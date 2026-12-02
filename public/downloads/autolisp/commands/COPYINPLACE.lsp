;;; COPYINPLACE.lsp
;;;
;;; Copies the selection in place, puts the copies on the current
;;; layer and brings them to the front.
;;;
;;; Use it: Start a proposed layer from existing linework by copying
;;; it in place onto the current layer.
;;;
;;; Command: COPYINPLACE   Aliases: CIP
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun c:COPYINPLACE ( / ss lastBefore ent newss n curLyr)
  (setvar "CMDECHO" 0)
  (setq ss (ssget))
  (if (not ss)
    (princ "\nNo objects selected.")
    (progn
      (setq curLyr (getvar "CLAYER"))
      (setq lastBefore (entlast))
      (command "_.COPY" ss "" '(0 0 0) '(0 0 0))
      (setq newss (ssadd))
      (setq ent (if lastBefore (entnext lastBefore) (entnext)))
      (setq n 0)
      (while ent
        (vla-put-Layer (vlax-ename->vla-object ent) curLyr)
        (setq newss (ssadd ent newss))
        (setq n (1+ n))
        (setq ent (entnext ent))
      )
      (if (> n 0)
        (command "_.DRAWORDER" newss "" "_Front")
      )
      (princ (strcat "\n>> " (itoa n) " OBJECT(S) COPIED IN PLACE TO LAYER \"" curLyr "\", BROUGHT TO FRONT <<"))
    )
  )
  (princ)
)

(defun c:CIP () (c:COPYINPLACE))

(princ "\nCOPYINPLACE loaded. Type COPYINPLACE to run it.")
(princ)
