;;; DYNROTBLOCK.lsp
;;;
;;; Makes a named block with a rotation parameter so every insert has
;;; a rotation grip.
;;;
;;; Use it: Make blocks that can be turned with a grip after
;;; insertion, such as arrows or signs.
;;;
;;; Command: DYNROTBLOCK   Aliases: DRB
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun EE:space-ents (/ ss i out)
  (if (setq ss (ssget "_A"))
    (progn
      (setq i 0)
      (repeat (sslength ss) (setq out (cons (ssname ss i) out) i (1+ i)))
    )
  )
  out
)

(defun EE:finish-cmd (/ n)
  (setq n 0)
  (while (and (> (getvar "CMDACTIVE") 0) (< n 12))
    (command "")
    (setq n (1+ n))
  )
  ;; still waiting after 12 defaults: cancel it, or every later step would be typed into it
  (repeat 3 (if (> (getvar "CMDACTIVE") 0) (command)))
)

(defun EE:cmd-DYNROTBLOCK ( / ss bn bp gp bpblk origin rawvec greplocal ssblk
                          blkref ssclip oldosmode pickosmode before param )

  (setq origin (list 0.0 0.0 0.0))

  (setq ss (ssget (list (cons -4 "<NOT")
                        (cons 0 "TEXT,MTEXT,LEADER,MULTILEADER,DIMENSION")
                        (cons -4 "NOT>"))))
  (if (not ss)
    (princ "\nNo selection.")
    (progn

      (setq bn nil)
      (while (not bn)
        (setq bn (getstring T "\nBlock name: "))
        (cond
          ((= bn "")
           (princ "\nName required.")
           (setq bn nil)
          )
          ((tblsearch "BLOCK" bn)
           (princ (strcat "\n\"" bn "\" already exists."))
           (setq bn nil)
          )
        )
      )

      (setq pickosmode (getvar "OSMODE"))
      (setvar "OSMODE" 33)

      (setq bp (getpoint "\nSpecify base point (rotation center): "))
      (if (not bp)
        (progn
          (setvar "OSMODE" pickosmode)
          (princ "\nCancelled.")
        )
        (progn
          (setq gp (getpoint bp "\nSpecify rotation distance / grip point: "))
          (setvar "OSMODE" pickosmode)
          (if (not gp)
            (princ "\nCancelled.")
            (progn

              (setq bpblk bp)
              (setq greplocal (mapcar '- gp bp))

              (command "_.undo" "_begin")
              (command "_.-BLOCK" bn bpblk ss "")
              (command "_.-INSERT" bn bpblk "1" "" "0")
              (setq blkref (entlast))
              (command "_.CHPROP" blkref "" "_LA" "0" "")
              (command "_.undo" "_end")

              (command "_.-BEDIT" bn)
              (setq ssblk (ssget "_A"))
              (command "_.CHPROP" ssblk "" "_LA" "0" "")
              (setq oldosmode (getvar "OSMODE"))
              (setvar "OSMODE" 0)
              (setq before (EE:space-ents))
              (command "_.BPARAMETER" "_Rotation" origin greplocal "0" (mapcar '(lambda (v) (* 1.4 v)) greplocal))
              (EE:finish-cmd)
              (setq param nil)
              (foreach e (EE:space-ents)
                (if (and (not (member e before))
                         (wcmatch (strcase (cdr (assoc 0 (entget e)))) "*PARAMETER*"))
                  (setq param e)
                )
              )
              (if param
                (progn
                  (command "_.BACTIONTOOL" "_Rotate" param ssblk "")
                  (EE:finish-cmd)
                )
                (princ "\nThe rotation parameter was not created. The block was saved without it.")
              )
              (setvar "OSMODE" oldosmode)
              (command "_.BSAVE")
              (command "_.BCLOSE")

              (if blkref
                (progn
                  (setq ssclip (ssadd))
                  (setq ssclip (ssadd blkref ssclip))
                  (command "_.COPYBASE" bpblk ssclip "")
                  (command "_.ZOOM" "_Object" blkref "")
                )
              )
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun c:DYNROTBLOCK () (EE:guard 'EE:cmd-DYNROTBLOCK))

(defun EE:guard (fn / *error* saved)
  (setq saved (mapcar (function (lambda (v) (cons v (getvar v)))) '("CMDECHO" "EXPERT" "OSMODE")))
  (defun *error* (msg)
    (foreach p saved (setvar (car p) (cdr p)))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )
  (apply fn nil)
  (foreach p saved (setvar (car p) (cdr p)))
  (princ)
)

(defun c:DRB () (c:DYNROTBLOCK))

(princ "\nDYNROTBLOCK loaded. Type DYNROTBLOCK to run it.")
(princ)
