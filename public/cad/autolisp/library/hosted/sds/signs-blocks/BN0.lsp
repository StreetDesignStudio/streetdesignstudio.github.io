;;; BN0.lsp
;;;
;;; Like BLKZERO, but objects keep their own layers and colors inside
;;; the block.
;;;
;;; Use it: Make a block that keeps its own colors, such as a logo or
;;; detail.
;;;
;;; Command: BN0
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun BLKZERO:pad3 (n / s)
  (setq s (itoa n))
  (while (< (strlen s) 3) (setq s (strcat "0" s)))
  s
)

(defun BLKZERO:datestr ()
  (menucmd "M=$(edtime,$(getvar,date),YYYYMMDD)")
)

(defun BLKZERO:autoname (entcount / datestr base seq name)
  (setq datestr (BLKZERO:datestr))
  (setq base (strcat datestr "-BLK-" (itoa entcount) "-"))
  (setq seq 1)
  (setq name (strcat base (BLKZERO:pad3 seq)))
  (while (tblsearch "BLOCK" name)
    (setq seq (1+ seq))
    (setq name (strcat base (BLKZERO:pad3 seq)))
  )
  name
)

(defun BN0:force-bylayer (bn / walkent wdata newdata)
  (setq walkent (entnext (tblobjname "BLOCK" bn)))
  (while walkent
    (setq wdata (entget walkent))
    (setq newdata wdata)
    (if (assoc 370 newdata)
      (setq newdata (subst (cons 370 -1) (assoc 370 newdata) newdata))
      (setq newdata (append newdata (list (cons 370 -1))))
    )
    (entmod newdata)
    (setq walkent (entnext walkent))
  )
)

(defun c:BN0 ( / *error* ss entcount bp input newname bpname cancelled
                 bn blkref)

  (defun *error* (msg)
    (if (not (member msg '("Function cancelled" "quit / exit abort" nil)))
      (princ (strcat "\nBN0 error: " msg))
    )
    (princ)
  )

  (setq ss (ssget "_I"))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (prompt "\nSelect entities for block (original layers + color kept, reference -> layer 0): ")
      (setq ss (ssget))
    )
  )

  (if (or (null ss) (= (sslength ss) 0))
    (prompt "\nBN0: nothing selected.")
    (progn
      (setq entcount (sslength ss))
      (setq bp nil bpname nil cancelled nil)

      (prompt "\nEnter block name <auto>: ")
      (setq newname (getstring T))
      (cond
        ((or (null newname) (= newname "")) (setq bpname nil))
        ((not (snvalid newname))
         (prompt "\nInvalid block name - will auto-name.")
         (setq bpname nil)
        )
        ((tblsearch "BLOCK" newname)
         (prompt (strcat "\n\"" newname "\" already exists - will auto-name."))
         (setq bpname nil)
        )
        (T (setq bpname newname))
      )

      (setq input (getpoint "\nSpecify block base point: "))
      (if (null input) (setq cancelled T) (setq bp input))

      (if cancelled
        (prompt "\nBN0: cancelled, nothing changed.")
        (progn
          (setq bn (if bpname bpname (BLKZERO:autoname entcount)))

          (command "_.UNDO" "_Begin")

          (command "_.-BLOCK" bn bp ss "")
          (command "_.-INSERT" bn bp "1" "" "0")
          (setq blkref (entlast))

          (command "_.CHPROP" blkref "" "_LA" "0" "")

          (BN0:force-bylayer bn)

          (command "_.UNDO" "_End")

          (prompt (strcat "\nBN0 complete. Block \"" bn "\" (" (itoa entcount)
                           " entities, original layers + color preserved) created, "
                           "reference on layer 0, block-definition entities "
                           "set to BYLAYER lineweight only."))
        )
      )
    )
  )
  (setq *error* nil)
  (princ)
)

(princ "\nBN0 loaded. Type BN0 to run it.")
(princ)
