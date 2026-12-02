;;; BDQSELA.lsp
;;;
;;; Selects every named block instance regardless of name or state,
;;; with no prompts.
;;;
;;; Use it: Same result as BQSELA. It exists so the state menu has a
;;; select-all form; most people will not need it.
;;;
;;; Command: BDQSELA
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

(defun ES:blk-effname (ent / obj dynflag nm)
  (setq obj (vlax-ename->vla-object ent))
  (setq dynflag (= (vlax-get obj 'IsDynamicBlock) -1))
  (setq nm (if dynflag (vlax-get obj 'EffectiveName) (vla-get-Name obj)))
  (cons nm dynflag)
)

(defun ES:blk-sweep-select-all ( / ss i ent nm result names)
  (setq result (ssadd) names nil)
  (setq ss (ssget "_X" '((0 . "INSERT"))))
  (if ss
    (progn
      (setq i 0)
      (while (< i (sslength ss))
        (setq ent (ssname ss i))
        (if (and (ES:layer-visible-p (cdr (assoc 8 (entget ent))))
                 (not (ES:is-xref-p ent)))
          (progn
            (setq nm (car (ES:blk-effname ent)))
            (if (/= (substr nm 1 1) "*")
              (progn
                (ssadd ent result)
                (if (not (member nm names)) (setq names (cons nm names)))
              )
            )
          )
        )
        (setq i (1+ i))
      )
    )
  )
  (cons result (length names))
)

(defun c:BDQSELA ( / res ss total)
  (setq res (ES:blk-sweep-select-all))
  (setq ss (car res))
  (setq total (sslength ss))
  (if (> total 0)
    (progn
      (sssetfirst nil ss)
      (princ (strcat "\nBDQSELA: " (itoa total) " instance(s) across " (itoa (cdr res))
                     " block name(s) selected (all named blocks, any state)."))
    )
    (princ "\nBDQSELA: No named block instances found in this drawing.")
  )
  (princ)
)

(defun ES:is-xref-p (ename / blkname blkrec blkflags)
  (setq blkname (cdr (assoc 2 (entget ename))))
  (setq blkrec (if blkname (tblsearch "BLOCK" blkname)))
  (if blkrec
    (progn
      (setq blkflags (cdr (assoc 70 blkrec)))
      (or (= (logand blkflags 4) 4) (= (logand blkflags 8) 8))
    )
    nil
  )
)

(princ "\nBDQSELA loaded. Type BDQSELA to run it.")
(princ)
