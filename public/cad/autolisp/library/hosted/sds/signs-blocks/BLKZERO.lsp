;;; BLKZERO.lsp
;;;
;;; Makes a block from the selection on layer 0, with every object
;;; inside set to ByBlock color. Pick the base point, or type N to
;;; name the block.
;;;
;;; Use it: Make symbol blocks that take the color of whatever layer
;;; they are inserted on.
;;;
;;; Command: BLKZERO   Aliases: B0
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

(defun BLKZERO:force-byblock (bn / walkent wdata newdata)
  (setq walkent (entnext (tblobjname "BLOCK" bn)))
  (while walkent
    (setq wdata (entget walkent))
    (setq newdata wdata)
    (if (assoc 420 newdata)
      (setq newdata (vl-remove (assoc 420 newdata) newdata))
    )
    (if (assoc 62 newdata)
      (setq newdata (subst (cons 62 0) (assoc 62 newdata) newdata))
      (setq newdata (append newdata (list (cons 62 0))))
    )
    (if (assoc 370 newdata)
      (setq newdata (subst (cons 370 -1) (assoc 370 newdata) newdata))
      (setq newdata (append newdata (list (cons 370 -1))))
    )
    (entmod newdata)
    (setq walkent (entnext walkent))
  )
)

(defun c:BLKZERO ( / *error* ss entcount bp input newname bpname cancelled
                     bn blkref)

  (defun *error* (msg)
    (if (not (member msg '("Function cancelled" "quit / exit abort" nil)))
      (princ (strcat "\nBLKZERO error: " msg))
    )
    (princ)
  )

  (setq ss (ssget "_I"))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (prompt "\nSelect entities for block (layer 0, color BYBLOCK): ")
      (setq ss (ssget))
    )
  )

  (if (or (null ss) (= (sslength ss) 0))
    (prompt "\nBLKZERO: nothing selected.")
    (progn
      (setq entcount (sslength ss))
      (setq bp nil bpname nil cancelled nil)

      (while (and (not bp) (not cancelled))
        (initget "Name")
        (setq input (getpoint "\nSpecify block base point (N=name this block): "))
        (cond
          ((null input) (setq cancelled T))
          ((and (= (type input) 'STR) (= input "Name"))
           (setq newname (getstring T "\nEnter block name: "))
           (cond
             ((= newname "") (prompt "\nName cannot be blank - unchanged."))
             ((not (snvalid newname)) (prompt "\nInvalid block name - unchanged."))
             ((tblsearch "BLOCK" newname) (prompt (strcat "\n\"" newname "\" already exists - unchanged.")))
             (T (setq bpname newname) (prompt (strcat "\nWill name block: " bpname)))
           )
          )
          (T (setq bp input))
        )
      )

      (if cancelled
        (prompt "\nBLKZERO: cancelled, nothing changed.")
        (progn
          (setq bn (if bpname bpname (BLKZERO:autoname entcount)))

          (command "_.UNDO" "_Begin")

          (command "_.CHPROP" ss "" "_LA" "0" "")

          (command "_.-BLOCK" bn bp ss "")
          (command "_.-INSERT" bn bp "1" "" "0")
          (setq blkref (entlast))

          (command "_.CHPROP" blkref "" "_LA" "0" "")

          (BLKZERO:force-byblock bn)

          (command "_.UNDO" "_End")

          (prompt (strcat "\nBLKZERO complete. Block \"" bn "\" (" (itoa entcount)
                           " entities) created on layer 0, reference on layer 0, "
                           "block-definition entities set to BYBLOCK color, BYLAYER lineweight."))
        )
      )
    )
  )
  (setq *error* nil)
  (princ)
)

(defun c:B0 () (c:BLKZERO))

(princ "\nBLKZERO loaded. Type BLKZERO to run it.")
(princ)
