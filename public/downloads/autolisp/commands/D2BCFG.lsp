;;; D2BCFG.lsp
;;;
;;; Sets the object types and xref names that D2B, D2F and IMGD2B act
;;; on. Settings last for the AutoCAD session.
;;;
;;; Use it: Set the object types D2B and D2F act on.
;;;
;;; Command: D2BCFG
;;; From the EASYWORKFLOW suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (not (boundp '*D2B-TYPES*)) (setq *D2B-TYPES* nil))

(if (not (boundp '*D2B-INCXREF*)) (setq *D2B-INCXREF* nil))

(if (not (boundp '*D2B-XWILD*)) (setq *D2B-XWILD* nil))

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

(princ "\nD2BCFG loaded. Type D2BCFG to run it.")
(princ)
