;;; BLOCKCAPS.lsp
;;;
;;; Changes every block name in the drawing to capitals. Xrefs,
;;; layouts and unnamed blocks are skipped.
;;;
;;; Use it: Make block names consistent before sharing a library.
;;;
;;; Command: BLOCKCAPS   Aliases: BCAPS
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun c:BLOCKCAPS ( / blocks n up done skip)
  (vl-load-com)
  (setq blocks (vla-get-Blocks (vla-get-ActiveDocument (vlax-get-acad-object))) done 0 skip 0)
  (vlax-for b blocks
    (setq n (vla-get-Name b) up (strcase n))
    (if (and (/= (substr n 1 1) "*")
             (= :vlax-false (vla-get-IsXRef b))
             (= :vlax-false (vla-get-IsLayout b))
             (/= n up))
      (if (vl-catch-all-error-p (vl-catch-all-apply 'vla-put-Name (list b up)))
        (progn (setq skip (1+ skip)) (princ (strcat "\n  Skipped " n " (a block named " up " already exists).")))
        (setq done (1+ done)))))
  (princ (strcat "\nBLOCKCAPS: " (itoa done) " block name(s) changed to capitals"
                 (if (> skip 0) (strcat ", " (itoa skip) " skipped.") ".")))
  (princ)
)

(defun c:BCAPS () (c:BLOCKCAPS))

(princ "\nBLOCKCAPS loaded. Type BLOCKCAPS to run it.")
(princ)
