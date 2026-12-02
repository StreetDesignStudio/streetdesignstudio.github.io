;;; XRESETLAYERS.lsp
;;;
;;; Reloads every attached xref so its layers take the color,
;;; linetype, freeze and plot settings of the xref drawing again. Open
;;; xref drawings with unsaved changes are saved first.
;;;
;;; Use it: Undo stray layer overrides on xrefs and match the source
;;; drawings again.
;;;
;;; Command: XRESETLAYERS   Aliases: XREFRESET
;;; From the EASYWORKFLOW suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun XRS:list ( / b out ss path)
  (setq b (tblnext "BLOCK" T) out '())
  (while b
    (if (= 4 (logand 4 (cdr (assoc 70 b))))
      (progn
        (setq path (cdr (assoc 1 b)))
        (if (and (setq ss (ssget "_X" (list '(0 . "INSERT") (cons 2 (cdr (assoc 2 b))))))
                 (not (member (strcase (cond ((vl-filename-extension path)) (""))) '(".JPG" ".JPEG" ".PNG" ".TIF" ".TIFF" ".BMP" ".GIF" ".SID" ".ECW"))))
          (setq out (cons (cdr (assoc 2 b)) out)))))
    (setq b (tblnext "BLOCK")))
  (reverse out)
)

(defun XRS:save-open (names / acad me docs i d p n)
  (setq acad (vlax-get-acad-object) me (strcase (vla-get-FullName (vla-get-ActiveDocument acad)))
        docs (vla-get-Documents acad) i 0 n 0 names (mapcar 'strcase names))
  (repeat (vla-get-Count docs)
    (setq d (vla-Item docs i) p (vl-catch-all-apply 'vla-get-FullName (list d)))
    (if (and (not (vl-catch-all-error-p p)) (/= (strcase p) me)
             (member (strcase (vl-filename-base p)) names)
             (= :vlax-false (vla-get-Saved d)))
      (if (not (vl-catch-all-error-p (vl-catch-all-apply 'vla-Save (list d)))) (setq n (1+ n))))
    (setq i (1+ i)))
  n
)

(defun c:XRESETLAYERS ( / *error* oldce oldvr xl n)
  (vl-load-com)
  (setq oldce (getvar "CMDECHO") oldvr (getvar "VISRETAIN"))
  (defun *error* (msg)
    (if oldce (setvar "CMDECHO" oldce))
    (if oldvr (setvar "VISRETAIN" oldvr))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*"))) (princ (strcat "\nXRESETLAYERS: " msg)))
    (princ))
  (setvar "CMDECHO" 0)
  (setq xl (XRS:list))
  (if (null xl)
    (princ "\nXRESETLAYERS: no attached xrefs to reload.")
    (progn
      (if (> (setq n (XRS:save-open xl)) 0) (princ (strcat "\n  Saved " (itoa n) " open xref drawing(s) first.")))
      (setvar "VISRETAIN" 0)
      (foreach x xl (command "._-XREF" "_Reload" x))
      (setvar "VISRETAIN" oldvr)
      (command "_.REGEN")
      (princ (strcat "\nXRESETLAYERS: " (itoa (length xl)) " xref(s) reloaded with their own layer settings (color, linetype, freeze, plot)."))))
  (setvar "CMDECHO" oldce)
  (princ)
)

(defun c:XREFRESET () (c:XRESETLAYERS))

(princ "\nXRESETLAYERS loaded. Type XRESETLAYERS to run it.")
(princ)
