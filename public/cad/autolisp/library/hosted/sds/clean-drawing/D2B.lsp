;;; D2B.lsp
;;;
;;; Sends selected objects to the back, keeping only the object types
;;; and xrefs set in D2BCFG. Type A for the whole drawing.
;;;
;;; Use it: Send hatches or images behind linework without picking
;;; them one by one.
;;;
;;; Command: D2B
;;; Settings: D2BCFG (included in this file)
;;; From the EASYWORKFLOW suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (not (boundp '*D2B-TYPES*)) (setq *D2B-TYPES* nil))

(if (not (boundp '*D2B-INCXREF*)) (setq *D2B-INCXREF* nil))

(if (not (boundp '*D2B-XWILD*)) (setq *D2B-XWILD* nil))

(defun D2B:xrefblock-p (nm / bd)
  (and (setq bd (tblsearch "BLOCK" nm)) (= 4 (logand 4 (cdr (assoc 70 bd)))))
)

(defun D2B:wild (nm wl / hit)
  (if (null wl) T
    (progn (foreach w wl (if (wcmatch (strcase nm) (strcase w)) (setq hit T))) hit))
)

(defun D2B:xref-hit (e / ed nm)
  (setq ed (entget e))
  (and (= (cdr (assoc 0 ed)) "INSERT") (setq nm (cdr (assoc 2 ed)))
       (D2B:xrefblock-p nm) (D2B:wild nm *D2B-XWILD*))
)

(defun D2B:passes (e / tp)
  (setq tp (cdr (assoc 0 (entget e))))
  (or (and (null *D2B-TYPES*) (not *D2B-INCXREF*))
      (and *D2B-TYPES* (member tp *D2B-TYPES*))
      (and *D2B-INCXREF* (D2B:xref-hit e)))
)

(defun D2B:filter (ss / i out e)
  (setq i 0 out (ssadd))
  (repeat (sslength ss)
    (setq e (ssname ss i))
    (if (D2B:passes e) (ssadd e out))
    (setq i (1+ i)))
  (if (> (sslength out) 0) out nil)
)

(defun D2B:join (l / s)
  (setq s "")
  (foreach x l (setq s (strcat s (if (= s "") "" ",") x)))
  s
)

(defun D2B:split (str / out cur ch i)
  (setq out '() cur "" i 1)
  (while (<= i (strlen str))
    (setq ch (substr str i 1))
    (if (= ch ",")
      (progn (if (/= (vl-string-trim " " cur) "") (setq out (cons (vl-string-trim " " cur) out))) (setq cur ""))
      (setq cur (strcat cur ch)))
    (setq i (1+ i)))
  (if (/= (vl-string-trim " " cur) "") (setq out (cons (vl-string-trim " " cur) out)))
  (reverse out)
)

(defun D2B:run (dir label / *error* oldce ss k done fss)
  (setq oldce (getvar "CMDECHO"))
  (defun *error* (msg)
    (if oldce (setvar "CMDECHO" oldce))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*"))) (princ (strcat "\n" label ": " msg)))
    (princ))
  (setvar "CMDECHO" 0)
  (princ (strcat "\n" label ": types [" (if *D2B-TYPES* (D2B:join *D2B-TYPES*) "ALL") "]  xrefs "
                 (if *D2B-INCXREF* (strcat "ON {" (if *D2B-XWILD* (D2B:join *D2B-XWILD*) "any") "}") "OFF")))
  (setq ss (ssget "_I"))
  (while (and (not ss) (not done))
    (initget "All Settings")
    (setq k (getkword "\nEnter to select objects, or [All/Settings] <select>: "))
    (cond
      ((= k "Settings") (c:D2BCFG))
      ((= k "All") (setq ss (ssget "_X") done T))
      (T (setq ss (ssget) done T)))
  )
  (cond
    ((null ss) (princ (strcat "\n" label ": nothing selected.")))
    ((null (setq fss (D2B:filter ss))) (princ (strcat "\n" label ": nothing in the selection matches the filter.")))
    (T (command "_.DRAWORDER" fss "" dir)
       (princ (strcat "\n" label ": " (itoa (sslength fss)) " object(s) to " (if (= dir "_Back") "back." "front.")))))
  (setvar "CMDECHO" oldce)
  (princ)
)

(defun c:D2B () (D2B:run "_Back" "D2B"))

(defun c:D2BCFG ( / pick s)
  (while
    (progn
      (princ "\n-- D2B and D2F filter --")
      (princ (strcat "\n  1  Object types   [" (if *D2B-TYPES* (D2B:join *D2B-TYPES*) "ALL") "]"))
      (princ (strcat "\n  2  Include xrefs  [" (if *D2B-INCXREF* "ON" "OFF") "]"))
      (princ (strcat "\n  3  Xref names     [" (if *D2B-XWILD* (D2B:join *D2B-XWILD*) "any") "]"))
      (setq pick (getint "\nEdit [1/2/3, -1 = reset, Enter = done]: "))
      (cond
        ((or (null pick) (= pick 0)) nil)
        ((= pick -1) (setq *D2B-TYPES* nil *D2B-INCXREF* nil *D2B-XWILD* nil) T)
        ((= pick 1)
         (setq s (getstring T "\n  Object types, comma separated, for example HATCH,IMAGE (blank = all): "))
         (setq *D2B-TYPES* (mapcar 'strcase (D2B:split s))) T)
        ((= pick 2) (setq *D2B-INCXREF* (not *D2B-INCXREF*)) T)
        ((= pick 3)
         (setq s (getstring T "\n  Xref name wildcards, comma separated (blank = any): "))
         (setq *D2B-XWILD* (D2B:split s)) T)
        (T T)))
  )
  (princ)
)

(princ "\nD2B loaded. Type D2B to run it.")
(princ)
