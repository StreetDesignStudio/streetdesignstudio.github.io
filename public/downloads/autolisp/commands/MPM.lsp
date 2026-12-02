;;; MPM.lsp
;;;
;;; Converts selected lines and arcs to polylines without joining
;;; them.
;;;
;;; Use it: Convert lines and arcs to polylines so they can take a
;;; width, without joining them.
;;;
;;; Command: MPM
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun MPJ:ToPline (ent)
  (command "_.PEDIT" ent)
  (repeat 3
    (if (> (getvar "CMDACTIVE") 0) (command ""))
  )
  T
)

(defun c:MPM ( / ss n i ent ents nskip nconv oldcmdecho oldpeditaccept undoopen *error*)

  (defun *error* (msg)
    (if undoopen (vl-catch-all-apply 'command-s (list "._UNDO" "_End")))
    (if oldcmdecho (setvar "CMDECHO" oldcmdecho))
    (if oldpeditaccept (setvar "PEDITACCEPT" oldpeditaccept))
    (if (and msg (/= msg "Function cancelled") (/= msg "quit / exit abort"))
      (princ (strcat "\nMPM error: " msg))
    )
    (princ)
  )

  (setq ss (ssget "_I"))
  (if (or (null ss) (= (sslength ss) 0))
    (progn
      (princ "\nSelect LINEs/ARCs to convert to polylines (no joining): ")
      (setq ss (ssget))
    )
  )

  (if (or (null ss) (= (sslength ss) 0))
    (princ "\nMPM: nothing selected.")
    (progn
      (setq ents nil nskip 0 n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (if (member (cdr (assoc 0 (entget ent))) '("LINE" "ARC"))
          (setq ents (append ents (list ent)))
          (setq nskip (1+ nskip))
        )
        (setq i (1+ i))
      )
      (if (null ents)
        (princ (strcat "\nMPM: no LINE/ARC in selection (" (itoa nskip) " other entit(ies) ignored)."))
        (progn
          (sssetfirst nil nil)
          (setq oldcmdecho (getvar "CMDECHO") oldpeditaccept (getvar "PEDITACCEPT"))
          (setvar "CMDECHO" 0)
          (setvar "PEDITACCEPT" 1)
          (command "._UNDO" "_Begin")
          (setq undoopen T)
          (setq nconv 0)
          (foreach ent ents
            (MPJ:ToPline ent)
            (setq nconv (1+ nconv))
          )
          (command "._UNDO" "_End")
          (setq undoopen nil)
          (setvar "PEDITACCEPT" oldpeditaccept)
          (setvar "CMDECHO" oldcmdecho)
          (princ (strcat "\nMPM: " (itoa nconv) " LINE/ARC converted to polylines; "
                         (itoa nskip) " other entit(ies) ignored."))
        )
      )
    )
  )
  (setq *error* nil)
  (princ)
)

(princ "\nMPM loaded. Type MPM to run it.")
(princ)
