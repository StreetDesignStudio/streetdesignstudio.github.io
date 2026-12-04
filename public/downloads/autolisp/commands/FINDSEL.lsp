;;; FINDSEL.lsp
;;;
;;; Selects any object whose text matches a wildcard pattern: TEXT,
;;; MTEXT, multileaders, dimensions, attribute definitions, and blocks
;;; whose attribute values match. Formatting codes are ignored and
;;; line breaks are joined, so a pattern can match text split over
;;; lines.
;;;
;;; Use it: Select every note, tag and attribute that mentions a
;;; keyword, then change or delete them together. Native FIND locates
;;; text but is clumsy at leaving every match selected across object
;;; types.
;;;
;;; Command: FINDSEL   Aliases: SELECTBYTEXT, FSEL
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

(defun ES:findsel-matches-p (ename pattern / etype txt)
  (setq etype (cdr (assoc 0 (entget ename))))
  (cond
    ((= etype "INSERT")
      (ES:findsel-insert-matches-p ename pattern)
    )
    (T
      (setq txt (ES:findsel-text ename))
      (if txt (wcmatch (strcase txt) (strcase pattern)) nil)
    )
  )
)

(defun c:FINDSEL ( / pattern wk ss pre ssout n i ent total)
  (setq pattern (getstring T "\nEnter wildcard pattern to search for (e.g. *REMOVE*, R-1?): "))
  (if (= pattern "")
    (princ "\nNo pattern given. Aborted.")
    (progn

      (if (not (or (vl-string-search "*" pattern) (vl-string-search "?" pattern)
                   (vl-string-search "#" pattern) (vl-string-search "@" pattern)
                   (vl-string-search "." pattern) (vl-string-search "~" pattern)
                   (vl-string-search "[" pattern) (vl-string-search "," pattern)
                   (vl-string-search "`" pattern)))
        (setq pattern (strcat "*" pattern "*"))
      )

      (setq wk (ES:qsel-source
                 '("TEXT" "MTEXT" "MULTILEADER" "DIMENSION" "ATTDEF" "INSERT")
                 '((-4 . "<OR")
                   (0 . "TEXT") (0 . "MTEXT") (0 . "MULTILEADER")
                   (0 . "DIMENSION") (0 . "ATTDEF") (0 . "INSERT")
                   (-4 . "OR>"))
               ))
      (setq ss (car wk) pre (cdr wk))
      (setq ssout (ssadd))
      (if ss
        (progn
          (setq n (sslength ss) i 0)
          (while (< i n)
            (setq ent (ssname ss i))
            (if (ES:findsel-matches-p ent pattern)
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
          (princ (strcat "\nFINDSEL: " (itoa total) " entity(ies) matched \"" pattern "\""
                         (if pre " (from pre-selection)." ".")))
        )
        (princ (strcat "\nFINDSEL: No entities found matching \"" pattern "\""
                       (if pre " in pre-selection." " in drawing.")))
      )
    )
  )
  (princ)
)

(defun c:SELECTBYTEXT () (c:FINDSEL))

(defun c:FSEL () (c:FINDSEL))

(princ "\nFINDSEL loaded. Type FINDSEL to run it.")
(princ)
