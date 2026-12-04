;;; BLKMRG.lsp
;;;
;;; Combines two or more block references into one new block, in
;;; place. Copy mode keeps the originals and Replace mode uses them
;;; up.
;;;
;;; Use it: Combine a sign assembly or furniture group into one block
;;; without moving anything.
;;;
;;; Command: BLKMRG   Aliases: BMRG
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (not *BLKMRG-MODE*) (setq *BLKMRG-MODE* "Copy"))

(defun BMG:explode (e / last new x)
  (setq last (entlast))
  (command "_.EXPLODE" e)
  (setq x (if last (entnext last) (entnext)) new '())
  (while x (setq new (cons x new) x (entnext x)))
  (reverse new)
)

(defun c:BLKMRG ( / *error* oldce ss k lst base nm parts e bad)
  (setq oldce (getvar "CMDECHO"))
  (defun *error* (msg)
    (if oldce (setvar "CMDECHO" oldce))
    (command "_.UNDO" "_End")
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*"))) (princ (strcat "\nBLKMRG: " msg)))
    (princ))
  (setvar "CMDECHO" 0)
  (setq ss (ssget "_I" '((0 . "INSERT"))))
  (while (not ss)
    (initget "Copy Replace")
    (setq k (getkword (strcat "\nEnter to select block references, or [Copy/Replace] <select> (now " *BLKMRG-MODE* "): ")))
    (if k
      (setq *BLKMRG-MODE* k)
      (if (not (setq ss (ssget '((0 . "INSERT"))))) (setq ss 'none))))
  (cond
    ((or (eq ss 'none) (< (sslength ss) 2)) (princ "\nBLKMRG: select two or more block references."))
    (T
     (setq lst '() k 0)
     (repeat (sslength ss) (setq lst (cons (ssname ss k) lst) k (1+ k)))
     (setq base (cdr (assoc 10 (entget (car lst)))))
     (foreach e lst (if (< (car (cdr (assoc 10 (entget e)))) (car base)) (setq base (cdr (assoc 10 (entget e))))))
     (while (or (null nm) (= nm "") (tblsearch "BLOCK" nm))
       (if (and nm (/= nm "")) (princ (strcat "\n  " nm " already exists.")))
       (setq nm (getstring T "\nName for the merged block: ")))
     (command "_.UNDO" "_Begin")
     (if (= *BLKMRG-MODE* "Copy") (command "_.COPY" ss "" "0,0,0" "0,0,0"))
     (setq parts (ssadd))
     (foreach e lst
       (setq k (BMG:explode e))
       (if k (foreach x k (ssadd x parts)) (setq bad T)))
     (if (or bad (= (sslength parts) 0))
       (princ "\nBLKMRG: a block could not be exploded. Use UNDO to restore the drawing.")
       (progn
         (command "_.-BLOCK" nm (trans base 0 1) parts "")
         (command "_.-INSERT" nm (trans base 0 1) 1.0 1.0 0.0)
         (princ (strcat "\nBLKMRG: block " nm " made from " (itoa (length lst)) " references and inserted in place"
                        (if (= *BLKMRG-MODE* "Copy") ". The originals are kept." ". The originals were replaced.")))))
     (command "_.UNDO" "_End")))
  (setvar "CMDECHO" oldce)
  (princ)
)

(defun c:BMRG () (c:BLKMRG))

(princ "\nBLKMRG loaded. Type BLKMRG to run it.")
(princ)
