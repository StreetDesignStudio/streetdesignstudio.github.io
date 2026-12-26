;;; TXT2DIM.lsp
;;;
;;; Joins one or more TEXT or MTEXT objects into a dimension text
;;; override, then deletes the sources.
;;;
;;; Use it: Put a typed note such as 12' TYP into the dimension itself
;;; so the two move together.
;;;
;;; Command: TXT2DIM   Aliases: T2D
;;; From the EASYTEXT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun c:TXT2DIM (/ ent etype done srcents strs sep combined
                    edim elist pick vlaobj pfs i n)

  (setq srcents '())
  (setq strs    '())
  (setq sep     " ")
  (setq edim    nil)

  (setq pfs (ssget "_I"))

  (if pfs
    (progn
      (setq n (sslength pfs))
      (setq i 0)
      (while (< i n)
        (setq ent   (ssname pfs i))
        (setq etype (cdr (assoc 0 (entget ent))))
        (cond
          ((member etype '("TEXT" "MTEXT"))
           (setq vlaobj (vlax-ename->vla-object ent))
           (setq srcents (append srcents (list ent)))
           (setq strs    (append strs (list (vla-get-textstring vlaobj))))
          )
          ((and (= etype "DIMENSION") (null edim))
           (setq edim ent)
          )
        )
        (setq i (1+ i))
      )
      (sssetfirst nil nil)
      (princ (strcat "\nUsing " (itoa (length srcents)) " preselected TEXT/MTEXT object(s)."))
      (if edim (princ "\nUsing preselected DIMENSION."))
    )
  )

  (if (null srcents)
    (progn
      (setq done nil)
      (princ "\nSelect existing TEXT/MTEXT objects one at a time. Press Enter when done.")
      (while (not done)
        (setq pick (entsel "\nSelect TEXT/MTEXT (Enter to finish): "))
        (cond
          ((null pick) (setq done T))
          (T
           (setq ent   (car pick))
           (setq etype (cdr (assoc 0 (entget ent))))
           (if (member etype '("TEXT" "MTEXT"))
             (progn
               (setq vlaobj (vlax-ename->vla-object ent))
               (setq srcents (append srcents (list ent)))
               (setq strs    (append strs (list (vla-get-textstring vlaobj))))
               (princ (strcat "\n  Added " etype ": " (vla-get-textstring vlaobj)))
             )
             (princ "\n  Invalid - not TEXT or MTEXT. Skipped.")
           )
          )
        )
      )
    )
  )

  (if (null srcents)
    (progn (princ "\nNo valid TEXT/MTEXT selected. Aborted.") (princ))

    (progn
      (setq combined "")
      (foreach s strs
        (setq combined
          (if (= combined "")
            s
            (strcat combined sep s)
          )
        )
      )

      (if (null edim)
        (progn
          (while (not edim)
            (setq pick (entsel "\nSelect existing DIMENSION: "))
            (cond
              ((null pick) (princ "\nNothing selected. Aborted.") (setq edim 'ABORT))
              ((/= (cdr (assoc 0 (entget (car pick)))) "DIMENSION")
               (princ "\nInvalid - not a DIMENSION entity. Try again."))
              (T (setq edim (car pick)))
            )
          )
        )
      )

      (if (= edim 'ABORT)
        (princ)

        (progn
          (setq elist (entget edim))
          (if (assoc 1 elist)
            (setq elist (subst (cons 1 combined) (assoc 1 elist) elist))
            (setq elist (append elist (list (cons 1 combined))))
          )
          (entmod elist)
          (entupd edim)

          (foreach e srcents (entdel e))

          (princ (strcat "\nDimension text overridden with: " combined))
          (princ)
        )
      )
    )
  )
  (princ)
)

(defun c:T2D () (c:TXT2DIM))

(princ "\nTXT2DIM loaded. Type TXT2DIM to run it.")
(princ)
