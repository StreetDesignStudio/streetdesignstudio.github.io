;;; ANNOBSEL.lsp
;;;
;;; Selects all annotation plus any block that shows text, through
;;; attributes or text inside its definition. Xrefs are never
;;; selected.
;;;
;;; Use it: Hide everything that reads as text, including tag blocks,
;;; to review the linework alone.
;;;
;;; Command: ANNOBSEL   Aliases: ABSEL
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *es:annosel-defcache* nil)

(defun ES:filter-by-types (ss typelist / ssout n i ent)
  (setq ssout (ssadd))
  (if ss
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (if (member (cdr (assoc 0 (entget ent))) typelist)
          (ssadd ent ssout)
        )
        (setq i (1+ i))
      )
    )
  )
  ssout
)

(defun ES:qsel-source (typelist xfilter / ss)
  (setq ss (ssget "_I"))
  (if (and ss (> (sslength ss) 0))
    (progn
      (sssetfirst nil nil)
      (cons (ES:filter-by-types ss typelist) T)
    )
    (cons (ssget "_X" xfilter) nil)
  )
)

(defun ES:annosel-blockdef-has-text-p (blkname / cached blkrec ent edata etype found)
  (setq cached (assoc blkname *es:annosel-defcache*))
  (if cached
    (cdr cached)
    (progn
      (setq found nil)
      (setq blkrec (tblobjname "BLOCK" blkname))
      (if blkrec
        (progn
          (setq ent (entnext blkrec))
          (while (and ent (not found))
            (setq edata (entget ent))
            (setq etype (cdr (assoc 0 edata)))
            (if (member etype '("TEXT" "MTEXT" "ATTDEF" "DIMENSION"))
              (setq found T)
              (setq ent (entnext ent))
            )
          )
        )
      )
      (setq *es:annosel-defcache* (cons (cons blkname found) *es:annosel-defcache*))
      found
    )
  )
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

(defun ES:annosel-insert-has-text-p (ename / obj blkname hasattribs sub subed)
  (setq obj (vlax-ename->vla-object ename))
  (setq blkname
    (if (= (vlax-get obj 'IsDynamicBlock) -1)
      (vla-get-EffectiveName obj)
      (vla-get-Name obj)
    )
  )
  (setq hasattribs (= (cdr (assoc 66 (append (entget ename) '((66 . 0))))) 1))
  (if hasattribs
    (progn
      (setq sub (entnext ename))
      (while (and sub (/= (cdr (assoc 0 (setq subed (entget sub)))) "SEQEND"))
        (if (= (cdr (assoc 0 subed)) "ATTRIB")
          (setq hasattribs "HASONE" sub nil)
          (setq sub (entnext sub))
        )
      )
    )
  )
  (or (and (= (type hasattribs) 'STR) (= hasattribs "HASONE"))
      (ES:annosel-blockdef-has-text-p blkname))
)

(defun c:ANNOBSEL ( / ss ssout n i ent etype total pre wk)
  (setq *es:annosel-defcache* nil)
  (setq wk (ES:qsel-source
             '("TEXT" "MTEXT" "MULTILEADER" "DIMENSION" "INSERT")
             '((-4 . "<OR") (0 . "TEXT") (0 . "MTEXT") (0 . "MULTILEADER")
               (0 . "DIMENSION") (0 . "INSERT") (-4 . "OR>"))
           ))
  (setq ss (car wk) pre (cdr wk))
  (setq ssout (ssadd))
  (if ss
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (setq etype (cdr (assoc 0 (entget ent))))
        (cond
          ((member etype '("TEXT" "MTEXT" "MULTILEADER" "DIMENSION"))
            (ssadd ent ssout)
          )
          ((= etype "INSERT")
            (if (and (not (ES:is-xref-p ent)) (ES:annosel-insert-has-text-p ent))
              (ssadd ent ssout)
            )
          )
        )
        (setq i (1+ i))
      )
    )
  )
  (setq total (sslength ssout))
  (if (> total 0)
    (progn
      (sssetfirst nil ssout)
      (princ (strcat "\nANNOBSEL: " (itoa total) " annotation entity(ies) selected (TEXT/MTEXT/MULTILEADER/DIMENSION/text-bearing blocks"
                     (if pre ", from pre-selection" "")
                     ")."))
    )
    (princ (if pre "\nANNOBSEL: No annotation entities in pre-selection." "\nANNOBSEL: No annotation entities found."))
  )
  (princ)
)

(defun c:ABSEL () (c:ANNOBSEL))

(princ "\nANNOBSEL loaded. Type ANNOBSEL to run it.")
(princ)
