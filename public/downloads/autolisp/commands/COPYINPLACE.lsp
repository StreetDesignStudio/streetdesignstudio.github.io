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

(defun c:COPYINPLACE ( / *error* old-cmdecho ss lastBefore tail result failed ent newss n curLyr)
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*BREAK*")))
      (princ (strcat "\nCOPYINPLACE error: " msg)))
    (princ))
  (setq old-cmdecho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq ss (ssget))
  (if (not ss)
    (princ "\nNo objects selected.")
    (progn
      (setq curLyr (getvar "CLAYER"))
      (setq lastBefore (entlast))
      ;; Skip all subentities of the former last entity before copying.
      (while (and lastBefore (setq tail (entnext lastBefore)))
        (setq lastBefore tail))
      (command "_.COPY" ss "" "_Mode" "_Single" '(0 0 0) '(0 0 0))
      (setq newss (ssadd))
      (setq ent (if lastBefore (entnext lastBefore) (entnext)))
      (setq n 0 failed 0)
      (while ent
        (if (not (member (cdr (assoc 0 (entget ent))) '("ATTRIB" "SEQEND" "VERTEX")))
          (progn
            (setq result (vl-catch-all-apply
              '(lambda (e lay) (vla-put-Layer (vlax-ename->vla-object e) lay))
              (list ent curLyr)))
            (if (vl-catch-all-error-p result)
              (setq failed (1+ failed))
              (setq newss (ssadd ent newss) n (1+ n)))
          )
        )
        (setq ent (entnext ent))
      )
      (if (> failed 0)
        (princ (strcat "\nCopies left on their original layers: " (itoa failed))))
      (if (> n 0)
        (command "_.DRAWORDER" newss "" "_Front")
      )
      (princ (strcat "\n>> " (itoa n) " OBJECT(S) COPIED IN PLACE TO LAYER \"" curLyr "\", BROUGHT TO FRONT <<"))
    )
  )
  (setvar "CMDECHO" old-cmdecho)
  (princ)
)

(defun c:CIP () (c:COPYINPLACE))

(princ "\nCOPYINPLACE loaded. Type COPYINPLACE to run it.")
(princ)
