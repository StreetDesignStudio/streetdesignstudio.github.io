;;; FQS.lsp
;;;
;;; Searches all annotation and blocks with text for a wildcard
;;; pattern, selects the matches and zooms to them. Text without an
;;; asterisk is treated as a contains search.
;;;
;;; Use it: Jump to and select every occurrence of a note number or
;;; label in the drawing.
;;;
;;; Command: FQS   Aliases: FINDQSELECT
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *es:fqs-defcache* nil)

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

(defun ES:assoc-equal (key tbl / found item)
  (setq found nil)
  (foreach item tbl
    (if (and (not found) (ES:key-equal (car item) key))
      (setq found item)
    )
  )
  found
)

(defun ES:key-equal (a b)
  (cond
    ((and (= (type a) 'STR) (= (type b) 'STR)) (= a b))
    ((and (listp a) (listp b)) (and (= (car a) (car b)) (= (cdr a) (cdr b))))
    (T nil)
  )
)

(defun ES:findsel-strip (s / out i ch len)
  (setq out "" i 1 len (strlen s))
  (while (<= i len)
    (setq ch (substr s i 1))
    (cond
      ((or (= ch "{") (= ch "}"))
        (setq i (1+ i))
      )
      ((and (= ch "\\") (<= (1+ i) len)
            (or (= (substr s (1+ i) 1) "P") (= (substr s (1+ i) 1) "p")))

        (setq i (+ i 2))
      )
      ((and (= ch "\\") (<= (1+ i) len)
            (or (= (substr s (1+ i) 1) "f") (= (substr s (1+ i) 1) "F")))
        (progn
          (setq i (+ i 2))
          (while (and (<= i len) (/= (substr s i 1) ";"))
            (setq i (1+ i))
          )
          (if (and (<= i len) (= (substr s i 1) ";"))
            (setq i (1+ i))
          )
        )
      )
      ((and (= ch "\\") (<= (1+ i) len))
        (progn
          (setq i (+ i 2))
          (while (and (<= i len)
                      (or (and (>= (ascii (substr s i 1)) 48) (<= (ascii (substr s i 1)) 57))
                          (= (substr s i 1) ".")))
            (setq i (1+ i))
          )
          (if (and (<= i len) (= (substr s i 1) ";"))
            (setq i (1+ i))
          )
        )
      )
      (T
        (setq out (strcat out ch))
        (setq i (1+ i))
      )
    )
  )
  out
)

(defun ES:findsel-joinlines (s / out i ch len)
  (setq out "" i 1 len (strlen s))
  (while (<= i len)
    (setq ch (substr s i 1))
    (if (or (= ch "\n") (= ch "\r"))
      nil
      (setq out (strcat out ch))
    )
    (setq i (1+ i))
  )
  out
)

(defun ES:findsel-text (ename / ed etype raw)
  (setq ed (entget ename))
  (setq etype (cdr (assoc 0 ed)))
  (cond
    ((= etype "MTEXT")
      (setq raw (cdr (assoc 1 ed)))
      (if raw (ES:findsel-strip raw) nil)
    )
    ((or (= etype "TEXT") (= etype "ATTDEF"))
      (cdr (assoc 1 ed))
    )
    ((= etype "MULTILEADER")
      (setq raw (cdr (assoc 304 ed)))
      (if raw (ES:findsel-strip raw) nil)
    )
    ((= etype "DIMENSION")
      (setq raw (cdr (assoc 1 ed)))
      (if (and raw (/= raw "") (/= raw " ")) (ES:findsel-joinlines raw) nil)
    )
    (T nil)
  )
)

(defun ES:findsel-insert-matches-p (ename pattern / ed hasattribs sub subed subtype val found)
  (setq ed (entget ename))
  (setq hasattribs (= (cdr (assoc 66 (append ed '((66 . 0))))) 1))
  (setq found nil)
  (if hasattribs
    (progn
      (setq sub (entnext ename))
      (while (and sub (/= (cdr (assoc 0 (setq subed (entget sub)))) "SEQEND"))
        (setq subtype (cdr (assoc 0 subed)))
        (if (= subtype "ATTRIB")
          (progn
            (setq val (cdr (assoc 1 subed)))
            (if (and val (wcmatch (strcase val) (strcase pattern)))
              (progn (setq found T) (setq sub nil))
              (setq sub (entnext sub))
            )
          )
          (setq sub (entnext sub))
        )
      )
    )
  )
  found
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

(defun ES:fqs-blockdef-text-match-p (blkname pattern / cachekey cached blkrec ent edata etype txt found)
  (setq cachekey (cons blkname pattern))
  (setq cached (ES:assoc-equal cachekey *es:fqs-defcache*))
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
              (progn
                (setq txt (ES:findsel-text ent))
                (if (and txt (wcmatch (strcase txt) (strcase pattern)))
                  (setq found T)
                )
              )
            )
            (setq ent (entnext ent))
          )
        )
      )
      (setq *es:fqs-defcache* (cons (cons cachekey found) *es:fqs-defcache*))
      found
    )
  )
)

(defun ES:fqs-insert-matches-p (ename pattern / obj blkname)
  (setq obj (vlax-ename->vla-object ename))
  (setq blkname
    (if (= (vlax-get obj 'IsDynamicBlock) -1)
      (vla-get-EffectiveName obj)
      (vla-get-Name obj)
    )
  )
  (or (ES:findsel-insert-matches-p ename pattern)
      (ES:fqs-blockdef-text-match-p blkname pattern))
)

(defun ES:fqs-matches-p (ename pattern / etype txt)
  (setq etype (cdr (assoc 0 (entget ename))))
  (cond
    ((= etype "INSERT")
      (ES:fqs-insert-matches-p ename pattern)
    )
    (T
      (setq txt (ES:findsel-text ename))
      (if txt (wcmatch (strcase txt) (strcase pattern)) nil)
    )
  )
)

(defun c:FQS ( / pattern ss pre wk ssout n i ent etype total)
  (setq *es:fqs-defcache* nil)
  (setq pattern (getstring T "\nFind text (wildcard, e.g. REMOVE, *INSTALL*, INSTALL*): "))
  (if (= pattern "")
    (princ "\nFQS: No pattern given. Aborted.")
    (progn
      (if (not (vl-string-search "*" pattern))
        (setq pattern (strcat "*" pattern "*"))
      )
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
              ((= etype "INSERT")
                (if (and (not (ES:is-xref-p ent)) (ES:fqs-matches-p ent pattern))
                  (ssadd ent ssout)
                )
              )
              (T
                (if (ES:fqs-matches-p ent pattern)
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
          (command "_.ZOOM" "_Object" ssout "")
          (sssetfirst nil ssout)
          (princ (strcat "\nFQS: " (itoa total) " entity(ies) matched \"" pattern "\""
                         (if pre ", from pre-selection" "") " -- zoomed."))
        )
        (princ (strcat "\nFQS: No entities matched \"" pattern "\""
                       (if pre " in pre-selection." " in drawing.")))
      )
    )
  )
  (princ)
)

(defun c:FINDQSELECT () (c:FQS))

(princ "\nFQS loaded. Type FQS to run it.")
(princ)
