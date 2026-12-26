;;; TQSEL.lsp
;;;
;;; Selects TEXT and MTEXT. Choose model space only or all spaces.
;;;
;;; Use it: Set one height or style on every note in model space
;;; before plotting.
;;;
;;; Command: TQSEL   Aliases: TXTQSEL
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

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

(defun c:TQSEL ( / ss ssall ssout n i ent edata scope pre wk)
  (initget "Model All")
  (princ "\nScope [Model/All] <Model>: ")
  (setq scope (getkword))
  (if (not scope) (setq scope "Model"))

  (setq wk (ES:qsel-source '("TEXT" "MTEXT") '((-4 . "<OR") (0 . "TEXT") (0 . "MTEXT") (-4 . "OR>"))))
  (setq ssall (car wk) pre (cdr wk))
  (setq ssout (ssadd))
  (if ssall
    (progn
      (setq i 0)
      (while (< i (sslength ssall))
        (setq ent (ssname ssall i))
        (setq edata (entget ent))
        (if (or (= scope "All")
                (/= (cdr (assoc 67 (append edata '((67 . 0))))) 1))
          (setq ssout (ssadd ent ssout))
        )
        (setq i (1+ i))
      )
    )
  )
  (if (> (sslength ssout) 0)
    (progn
      (sssetfirst nil ssout)
      (princ (strcat "\n" (itoa (sslength ssout)) " TEXT/MTEXT entity(ies) selected ("
                     (if (= scope "All") "all space" "model space only")
                     (if pre ", from pre-selection" "")
                     ")."))
    )
    (princ "\nNo matching TEXT/MTEXT entities found.")
  )
  (princ)
)

(defun c:TXTQSEL () (c:TQSEL))

(princ "\nTQSEL loaded. Type TQSEL to run it.")
(princ)
