;;; ARRAYQSELECT.lsp
;;;
;;; Selects associative arrays (rectangular, polar and path) on
;;; visible layers. Xrefs are excluded.
;;;
;;; Use it: Find associative arrays before exploding them or sending
;;; the drawing to someone whose software does not support them.
;;;
;;; Command: ARRAYQSELECT   Aliases: ARYQS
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

(defun ARY:xdict-keys (edata / xd flag pr xed keys)
  (setq xd nil flag nil keys nil)
  (foreach pr edata
    (cond
      ((and (= (car pr) 102) (= (cdr pr) "{ACAD_XDICTIONARY"))
        (setq flag T)
      )
      ((and flag (= (car pr) 360) (not xd))
        (setq xd (cdr pr))
      )
    )
  )
  (if xd
    (progn
      (setq xed (entget xd))
      (foreach pr xed
        (if (= (car pr) 3) (setq keys (cons (cdr pr) keys)))
      )
    )
  )
  (reverse keys)
)

(defun ARY:array-p (edata / nm hit k)
  (setq nm (cdr (assoc 2 edata)))
  (setq hit nil)
  (if (and nm (= (substr nm 1 1) "*"))
    (foreach k (ARY:xdict-keys edata)
      (if (wcmatch (strcase k) "ACAD_ASSOC*") (setq hit T))
    )
  )
  hit
)

(defun c:ARRAYQSELECT ( / wk ss pre ssout n i ent ed total)
  (setq wk (ES:qsel-source '("INSERT") '((0 . "INSERT"))))
  (setq ss (car wk) pre (cdr wk))
  (setq ssout (ssadd))
  (if ss
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (setq ed (entget ent))
        (if (and (/= (cdr (assoc 60 ed)) 1)
                 (ES:layer-visible-p (cdr (assoc 8 ed)))
                 (not (ES:is-xref-p ent))
                 (ARY:array-p ed))
          (ssadd ent ssout)
        )
        (setq i (1+ i))
      )
    )
  )
  (setq total (sslength ssout))
  (if (> total 0)
    (progn
      (sssetfirst nil ssout)
      (princ (strcat "\nARRAYQSELECT: " (itoa total) " associative array(s) selected"
                     (if pre " (from pre-selection)." ".")))
    )
    (princ (strcat "\nARRAYQSELECT: No associative arrays found"
                   (if pre " in pre-selection." " in drawing.")))
  )
  (princ)
)

(defun c:ARYQS () (c:ARRAYQSELECT))

(princ "\nARRAYQSELECT loaded. Type ARRAYQSELECT to run it.")
(princ)
