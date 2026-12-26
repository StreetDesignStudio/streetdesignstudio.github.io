;;; VP2NV.lsp
;;;
;;; Saves a named view, with a matching UCS, for every viewport on
;;; every layout, named after the layout and ordered top to bottom.
;;;
;;; Use it: Save every sheet's view and UCS as named views in one
;;; pass.
;;;
;;; Command: VP2NV
;;; From the EASYWORKFLOW suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun VP2NV:clean (s) (vl-string-translate "\\/<>?\":;*|,=`" "______________" s))

(defun VP2NV:sorted (lst)

  (mapcar '(lambda (k) (nth k lst))
    (vl-sort-i lst
      (function (lambda (a b / pa pb)
        (setq pa (cdr (assoc 10 (entget a))) pb (cdr (assoc 10 (entget b))))
        (if (equal (cadr pa) (cadr pb) 0.01) (< (car pa) (car pb)) (> (cadr pa) (cadr pb)))))))
)

(defun c:VP2NV ( / *error* doc oldtab oldce oldfol made over views ucss ss i lst n name uname vo locked num)
  (vl-load-com)
  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object))
        oldtab (getvar "CTAB") oldce (getvar "CMDECHO") oldfol (getvar "UCSFOLLOW") made 0 over 0)
  (defun *error* (msg)
    (if oldfol (setvar "UCSFOLLOW" oldfol))
    (if oldce (setvar "CMDECHO" oldce))
    (if (> (getvar "CVPORT") 1) (vl-catch-all-apply 'command-s (list "_.PSPACE")))
    (if oldtab (setvar "CTAB" oldtab))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*"))) (princ (strcat "\nVP2NV: " msg)))
    (princ))
  (setvar "CMDECHO" 0)
  (setvar "UCSFOLLOW" 0)
  (vlax-for v (vla-get-Views doc) (setq views (cons (strcase (vla-get-Name v)) views)))
  (vlax-for u (vla-get-UserCoordinateSystems doc) (setq ucss (cons (strcase (vla-get-Name u)) ucss)))
  (vlax-for lay (vla-get-Layouts doc)
    (if (/= (strcase (vla-get-Name lay)) "MODEL")
      (progn
        (setvar "CTAB" (vla-get-Name lay))
        (if (> (getvar "CVPORT") 1) (command "_.PSPACE"))
        (setq lst '())
        (if (setq ss (ssget "_X" (list '(0 . "VIEWPORT") (cons 410 (vla-get-Name lay)))))
          (progn
            (setq i 0)
            (repeat (sslength ss)
              (if (/= 1 (cdr (assoc 69 (entget (ssname ss i))))) (setq lst (cons (ssname ss i) lst)))
              (setq i (1+ i)))))
        (setq lst (VP2NV:sorted lst) n 1)
        (foreach vp lst
          (setq name (VP2NV:clean (if (= (length lst) 1) (vla-get-Name lay) (strcat (vla-get-Name lay) "-" (itoa n))))
                uname (VP2NV:clean (strcat "VP-" name)))
          (if (/= 0 (cond ((cdr (assoc 68 (entget vp)))) (1)))
            (progn
              (if (member (strcase name) views) (progn (command "_.-VIEW" "_D" name) (setq over (1+ over))))
              (if (member (strcase uname) ucss) (progn (command "_.UCS" "_W") (command "_.UCS" "_D" uname)))
              (setq vo (vlax-ename->vla-object vp) locked (= :vlax-true (vla-get-DisplayLocked vo)))
              (if locked (vl-catch-all-apply 'vla-put-DisplayLocked (list vo :vlax-false)))
              (setq num (cdr (assoc 69 (entget vp))))
              (command "_.MSPACE")
              (vl-catch-all-apply 'setvar (list "CVPORT" num))
              (if (= (getvar "CVPORT") num)
                (progn
                  (command "_.UCS" "_V")
                  (command "_.UCS" "_S" uname)
                  (command "_.-VIEW" "_S" name)
                  (setq views (cons (strcase name) views) ucss (cons (strcase uname) ucss) made (1+ made))
                  (princ (strcat "\n  " name)))
                (princ (strcat "\n  Skipped a viewport on " (vla-get-Name lay) " (could not be activated).")))
              (command "_.PSPACE")
              (if locked (vl-catch-all-apply 'vla-put-DisplayLocked (list vo :vlax-true)))))
          (setq n (1+ n))))))
  (setvar "CTAB" oldtab)
  (command "_.UCS" "_W")
  (setvar "UCSFOLLOW" oldfol)
  (setvar "CMDECHO" oldce)
  (princ (strcat "\nVP2NV: " (itoa made) " named view(s) saved, each with a matching UCS named VP-<view>"
                 (if (> over 0) (strcat ", " (itoa over) " replaced.") ".")))
  (princ)
)

(princ "\nVP2NV loaded. Type VP2NV to run it.")
(princ)
