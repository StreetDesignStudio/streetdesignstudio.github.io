;;; IMGD2B.lsp
;;;
;;; Sends every raster image, PDF, DWF and DGN underlay and OLE object
;;; in the drawing to the back in one step, plus xrefs when D2BCFG
;;; includes them.
;;;
;;; Use it: Put aerials and PDF underlays behind the drawing in one
;;; step.
;;;
;;; Command: IMGD2B
;;; From the EASYWORKFLOW suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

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

(defun c:IMGD2B ( / *error* oldce ss i e tp out)
  (setq oldce (getvar "CMDECHO"))
  (defun *error* (msg) (if oldce (setvar "CMDECHO" oldce)) (princ))
  (setvar "CMDECHO" 0)
  (setq out (ssadd))
  (if (setq ss (ssget "_X" '((0 . "IMAGE,OLE2FRAME,PDFUNDERLAY,DWFUNDERLAY,DGNUNDERLAY,INSERT"))))
    (progn
      (setq i 0)
      (repeat (sslength ss)
        (setq e (ssname ss i) tp (cdr (assoc 0 (entget e))))
        (if (or (/= tp "INSERT") (and *D2B-INCXREF* (D2B:xref-hit e))) (ssadd e out))
        (setq i (1+ i)))))
  (if (> (sslength out) 0)
    (progn (command "_.DRAWORDER" out "" "_Back")
           (princ (strcat "\nIMGD2B: " (itoa (sslength out)) " image(s), underlay(s) and OLE object(s) sent to back.")))
    (princ "\nIMGD2B: no images, underlays or OLE objects found."))
  (setvar "CMDECHO" oldce)
  (princ)
)

(princ "\nIMGD2B loaded. Type IMGD2B to run it.")
(princ)
