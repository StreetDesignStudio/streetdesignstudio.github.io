;;; COLBBB.lsp
;;;
;;; Sets everything inside a selected block definition to ByBlock
;;; color. Every insert updates.
;;;
;;; Use it: Fix a block whose colors ignore the layer it sits on.
;;;
;;; Command: COLBBB   Aliases: BBB
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun c:COLBBB ( / *error* ss i ename edata bname flags blkdefs skiplist
                    bn beent walkent wdata newdata cnt totalcnt)

  (defun *error* (msg)
    (if (not (member msg '("Function cancelled" "quit / exit abort" nil)))
      (princ (strcat "\nCOLBBB error: " msg))
    )
    (princ)
  )

  (setq blkdefs nil skiplist nil totalcnt 0)

  (prompt "\nCOLBBB: sets every entity in the selected block's DEFINITION to BYBLOCK (affects all inserts of that block).")
  (prompt "\nSelect block reference(s): ")
  (setq ss (ssget '((0 . "INSERT"))))

  (if (not ss)
    (prompt "\nNo block references selected.")
    (progn
      (setq i 0)
      (repeat (sslength ss)
        (setq ename (ssname ss i)
              edata (entget ename)
              bname (cdr (assoc 2 edata))
        )
        (if (and bname (not (member bname blkdefs)) (not (member bname skiplist)))
          (progn
            (setq beent (tblsearch "BLOCK" bname))
            (setq flags (if beent (cdr (assoc 70 beent)) 0))
            (if (and beent (= 0 (logand flags 4)))
              (setq blkdefs (cons bname blkdefs))
              (setq skiplist (cons bname skiplist))
            )
          )
        )
        (setq i (1+ i))
      )

      (if skiplist
        (progn
          (prompt "\nSkipped (xref-dependent or missing) block definitions:")
          (foreach bn skiplist (prompt (strcat " " bn)))
        )
      )

      (if (null blkdefs)
        (prompt "\nNo eligible block definitions found.")
        (progn
          (foreach bn blkdefs
            (setq cnt 0)
            (setq beent (tblobjname "BLOCK" bn))
            (setq walkent (entnext beent))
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
              (entmod newdata)
              (setq cnt (1+ cnt))
              (setq walkent (entnext walkent))
            )
            (setq totalcnt (+ totalcnt cnt))
            (prompt (strcat "\n" bn ": " (itoa cnt) " entities set to BYBLOCK"))
          )
          (command "_.REGENALL")
          (prompt (strcat "\nCOLBBB complete. " (itoa totalcnt) " total entities set to BYBLOCK across "
                           (itoa (length blkdefs)) " block definition(s)."))
        )
      )
    )
  )
  (princ)
)

(defun c:BBB () (c:COLBBB))

(princ "\nCOLBBB loaded. Type COLBBB to run it.")
(princ)
