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

(defun EE:blockdef-contents (bn / btr ent ss)
  (setq btr (tblobjname "BLOCK" bn))
  (setq ss (ssadd))
  (if btr
    (progn
      (setq ent (entnext btr))
      (while ent
        (ssadd ent ss)
        (setq ent (entnext ent))
      )
    )
  )
  ss
)

(defun EE:cmd-DYNROTBLOCK ( / ss bn bp gp bpblk origin rawvec greplocal ssblk
                          blkref ssclip oldosmode pickosmode )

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

              (command "_.BEDIT" bn)
              (setq ssblk (EE:blockdef-contents bn))
              (command "_.CHPROP" ssblk "" "_LA" "0" "")
              (setq oldosmode (getvar "OSMODE"))
              (setvar "OSMODE" 0)
              (command "_.BPARAMETER" "Rotation" origin greplocal "" "" "")
              (command "_.BACTIONTOOL" "Rotate" greplocal ssblk "" greplocal)
              (setvar "OSMODE" oldosmode)
              (command "_.BSAVE" bn)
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
