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

;; What an object in the Block Editor is. A parameter or a grip there may have no readable data
(defun EE:kind (e / k)
  (cond
    ((setq k (cdr (assoc 0 (entget e)))) (strcase k))
    ((and (setq k (vl-catch-all-apply 'vla-get-ObjectName (list (vlax-ename->vla-object e)))) (= (type k) 'STR))
     (strcase k)
    )
    ("")
  )
)

;; the drawn objects of the open block, without its parameters and grips
(defun EE:drawn (/ ss)
  (setq ss (ssadd))
  (foreach e (EE:space-ents)
    (if (and (entget e) (not (wcmatch (EE:kind e) "*PARAMETER*,*GRIP*"))) (ssadd e ss))
  )
  ss
)

;; the parameter of the open block; n picks one when the drawing does not say which object it is
(defun EE:param (n / all named)
  (foreach e (EE:space-ents)
    (cond
      ((wcmatch (EE:kind e) "*PARAMETER*") (setq named e))
      ((wcmatch (EE:kind e) "*GRIP*"))
      ((not (entget e)) (setq all (cons e all)))
    )
  )
  (cond (named) ((nth (min n (max 0 (1- (length all)))) all)))
)

;; does the saved block have an action? Read from the data of the block itself
(defun EE:has-action (name / b found)
  (setq b (vla-item (vla-get-Blocks (vla-get-ActiveDocument (vlax-get-acad-object))) name))
  (if (= (vla-get-HasExtensionDictionary b) :vlax-true)
    (foreach g (dictsearch (vlax-vla-object->ename (vla-GetExtensionDictionary b)) "ACAD_ENHANCEDBLOCK")
      (if (and (= (car g) 360) (wcmatch (strcase (cond ((cdr (assoc 0 (entget (cdr g))))) (""))) "BLOCK*ACTION"))
        (setq found t)
      )
    )
  )
  found
)

(defun EE:cmd-DYNROTBLOCK ( / ss bn bp gp bpblk origin rawvec greplocal ssblk
                          blkref ssclip oldosmode pickosmode try param )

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

              ;; "Select parameter:" is a pick. Releases differ in what they take from a script, so the
              ;; saved block is looked at, and the next way is tried only when it has no rotate action
              (setq oldosmode (getvar "OSMODE") try 0)
              (while (and (< try 5) (not (EE:has-action bn)))
                (command "_.-BEDIT" bn)
                (setvar "OSMODE" 0)
                (setq ssblk (EE:drawn))
                (if (= try 0)
                  (progn
                    (command "_.CHPROP" ssblk "" "_LA" "0" "")
                    (EE:finish-cmd)
                    (command "_.BPARAMETER" "_Rotation" origin greplocal "0" (mapcar '(lambda (v) (* 1.4 v)) greplocal))
                    (EE:finish-cmd)
                  )
                )
                (setq param (EE:param (cdr (nth try '((0 . 0) (0 . 1) (1 . 0) (2 . 0) (2 . 1))))))
                (if param
                  (progn
                    (command "_.BACTIONTOOL" "_Rotate"
                      (nth (car (nth try '((0 . 0) (0 . 1) (1 . 0) (2 . 0) (2 . 1)))) (list (list param greplocal) greplocal param))
                      ssblk "")
                    (EE:finish-cmd)
                  )
                )
                (command "_.BSAVE")
                (EE:finish-cmd)
                (command "_.BCLOSE")
                (EE:finish-cmd)
                (setq try (1+ try))
              )
              (setvar "OSMODE" oldosmode)
              (if (not (EE:has-action bn))
                (princ "\nThe rotation grip could not be added. The block was saved without it.")
              )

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
