;;; BLKXP.lsp
;;;
;;; Explodes blocks and nested blocks, deletes outline curves, and
;;; converts hatches to solid fill.
;;;
;;; Use it: Turn a supplier block into plain linework and solid fills.
;;;
;;; Command: BLKXP
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *BXP:MAXITER* 10000)

(setq *BXP:KILL-ALWAYS* '("SPLINE" "ELLIPSE"))

(setq *BXP:KILL-TYPES* '("ARC" "CIRCLE"))

(setq *BXP:KILL-IN-SUBBLOCKS* nil)

(defun BXP:zero-width-p (en ed / ty ok e ed2 pr)
  (setq ty (cdr (assoc 0 ed)) ok T)
  (foreach pr ed
    (if (and (member (car pr) '(40 41 43)) (> (abs (cdr pr)) 1.0e-9))
      (setq ok nil)))
  (if (and ok (= ty "POLYLINE"))
    (progn
      (setq e (entnext en))
      (while (and e ok)
        (setq ed2 (entget e))
        (if (= (cdr (assoc 0 ed2)) "SEQEND")
          (setq e nil)
          (progn
            (foreach pr ed2
              (if (and (member (car pr) '(40 41)) (> (abs (cdr pr)) 1.0e-9))
                (setq ok nil)))
            (setq e (entnext e))
          )
        )
      )
    )
  )
  ok
)

(defun BXP:xref-p (ed / tb)
  (setq tb (tblsearch "BLOCK" (cdr (assoc 2 ed))))
  (and tb (/= 0 (logand 4 (cdr (assoc 70 tb)))))
)

(defun BXP:explode-one (en / before e ty ents n)
  (setq before (entlast) ents nil)
  (command "_.EXPLODE" en)
  (setq n 0)
  (while (and (> (getvar "CMDACTIVE") 0) (< n 12)) (command "") (setq n (1+ n)))
  (repeat 3 (if (> (getvar "CMDACTIVE") 0) (command)))
  (if (equal (entlast) before)
    nil
    (progn
      (setq e (if before (entnext before) (entnext)))
      (while e
        (setq ty (cdr (assoc 0 (entget e))))
        (if (not (member ty '("VERTEX" "SEQEND" "ATTRIB")))
          (setq ents (cons e ents)))
        (setq e (entnext e))
      )
      (reverse ents)
    )
  )
)

(defun BXP:solidify (en / ed obj r issolid)
  (setq ed (entget en))
  (setq issolid (and (= 1 (cdr (assoc 70 ed)))
                     (member (cdr (assoc 450 ed)) '(nil 0))))
  (setq obj (vlax-ename->vla-object en))
  (if issolid
    (setq r 0)
    (progn
      (setq r (vl-catch-all-apply
                (function (lambda ()
                  (vla-put-HatchObjectType obj 0)
                  (vla-SetPattern obj 1 "SOLID")))
                nil))
      (setq r (if (vl-catch-all-error-p r) -1 1))
    )
  )

  (vl-catch-all-apply
    (function (lambda () (vla-put-PatternScale obj 1.0)))
    nil)
  r
)

(defun BXP:disassoc (en)
  (if (= "HATCH" (cdr (assoc 0 (entget en))))
    (vl-catch-all-apply
      (function (lambda ()
        (vla-put-AssociativeHatch (vlax-ename->vla-object en) :vlax-false))))
  )
)

(defun BXP:process-block (top / pending results nexp failed e ed new cnt own
                                 r nsol nsf nkill keep ty)
  (setq pending (list top) results nil nexp 0 failed nil cnt 0 own nil)

  (while (and pending (< cnt *BXP:MAXITER*))
    (setq e (car pending) pending (cdr pending) cnt (1+ cnt) ed (entget e))
    (if (and (= "INSERT" (cdr (assoc 0 ed))) (not (BXP:xref-p ed)))
      (progn
        (setq new (BXP:explode-one e))
        (if new
          (progn
            (setq nexp (1+ nexp))
            (foreach n new (BXP:disassoc n))
            (foreach n new
              (if (= "INSERT" (cdr (assoc 0 (entget n))))
                (setq pending (append pending (list n)))
                (progn
                  (setq results (cons n results))
                  (if (equal e top) (setq own (cons n own)))
                )
              )
            )
          )
          (setq failed (cons (cdr (assoc 5 ed)) failed)
                results (cons e results))
        )
      )
      (setq results (cons e results))
    )
  )
  (setq results (reverse results))

  (foreach e results (BXP:disassoc e))

  (setq nkill 0 keep nil)
  (foreach e results
    (setq ed (entget e) ty (cdr (assoc 0 ed)))
    (if (or (member ty *BXP:KILL-ALWAYS*)
            (and (or *BXP:KILL-IN-SUBBLOCKS* (member e own))
                 (or (member ty *BXP:KILL-TYPES*)
                     (and (member ty '("LWPOLYLINE" "POLYLINE")) (BXP:zero-width-p e ed)))))
      (progn (entdel e) (setq nkill (1+ nkill)))
      (setq keep (cons e keep))
    )
  )
  (setq results (reverse keep))

  (setq nsol 0 nsf 0)
  (foreach e results
    (if (= "HATCH" (cdr (assoc 0 (entget e))))
      (progn
        (setq r (BXP:solidify e))
        (cond ((= r 1) (setq nsol (1+ nsol)))
              ((= r -1) (setq nsf (1+ nsf))))
      )
    )
  )

  (list nexp nkill nsol nsf failed)
)

(defun BXP:set-layer-lock (lname lock / en rec flags newf r)
  (setq en (tblobjname "LAYER" lname))
  (if (null en)
    nil
    (progn
      (setq rec (entget en) flags (cdr (assoc 70 rec)))
      (setq newf (if lock (logior flags 4) (logand flags (~ 4))))
      (if (/= newf flags)
        (progn
          (setq r (vl-catch-all-apply 'entmod (list (subst (cons 70 newf) (assoc 70 rec) rec))))
          (if (or (vl-catch-all-error-p r) (null r))
            (vl-catch-all-apply
              (function (lambda ()
                (vla-put-Lock
                  (vla-item (vla-get-Layers (vla-get-ActiveDocument (vlax-get-acad-object))) lname)
                  (if lock :vlax-true :vlax-false))))
              nil)
          )
        )
      )
      (eq (/= 0 (logand 4 (cdr (assoc 70 (tblsearch "LAYER" lname))))) (if lock T nil))
    )
  )
)

(defun BXP:unlock-all ( / rec names done ln)
  (setq names nil rec (tblnext "LAYER" T))
  (while rec
    (if (and (/= 0 (logand 4 (cdr (assoc 70 rec))))
             (not (vl-string-search "|" (cdr (assoc 2 rec)))))
      (setq names (cons (cdr (assoc 2 rec)) names))
    )
    (setq rec (tblnext "LAYER"))
  )
  (setq done nil)
  (foreach ln names
    (if (BXP:set-layer-lock ln nil) (setq done (cons ln done)))
  )
  done
)

(defun BXP:cleanup (oldecho uopen unlocked / ln)
  (foreach ln unlocked (BXP:set-layer-lock ln T))
  (repeat 3
    (if (> (getvar "CMDACTIVE") 0) (vl-catch-all-apply 'command-s (list "")))
  )
  (if uopen (vl-catch-all-apply 'command-s (list "_.UNDO" "_E")))
  (if oldecho (setvar "CMDECHO" oldecho))
)

(defun c:BLKXP ( / *error* oldecho uopen unlocked nlock ss pss ent lst i top r nblk
                   tot-b tot-x tot-s tot-sf allfail)
  (defun *error* (m)
    (BXP:cleanup oldecho uopen unlocked)
    (if (and m (not (wcmatch (strcase m) "*CANCEL*,*QUIT*,*EXIT*")))
      (princ (strcat "\nBLKXP error: " m)))
    (princ)
  )

  (setq pss (ssget "_I"))
  (setq ss nil)
  (if (and pss (> (sslength pss) 0))
    (progn
      (sssetfirst nil nil)
      (setq ss (ssadd) i 0)
      (repeat (sslength pss)
        (setq ent (ssname pss i))
        (if (= (cdr (assoc 0 (entget ent))) "INSERT") (ssadd ent ss))
        (setq i (1+ i))
      )
      (if (= (sslength ss) 0) (setq ss nil))
    )
  )

  (setq oldecho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (command "_.UNDO" "_BE")
  (setq uopen T)
  (setq unlocked (BXP:unlock-all))
  (setq nlock (length unlocked))
  (if (null ss)
    (progn
      (princ "\nSelect block references: ")
      (setq ss (ssget '((0 . "INSERT"))))
    )
  )

  (if (null ss)
    (progn
      (BXP:cleanup oldecho uopen unlocked)
      (setq uopen nil unlocked nil)
      (princ "\nNothing selected.")
    )
    (progn

      (setq lst nil i 0 nblk (sslength ss))
      (repeat nblk
        (setq lst (cons (ssname ss i) lst) i (1+ i)))
      (setq lst (reverse lst))

      (setq tot-b 0 tot-x 0 tot-s 0 tot-sf 0 allfail nil)
      (foreach top lst
        (setq r (vl-catch-all-apply 'BXP:process-block (list top)))
        (if (vl-catch-all-error-p r)
          (setq allfail (cons (strcat "ERR:" (vl-catch-all-error-message r)) allfail))
          (setq tot-b  (+ tot-b  (nth 0 r))
                tot-x  (+ tot-x  (nth 1 r))
                tot-s  (+ tot-s  (nth 2 r))
                tot-sf (+ tot-sf (nth 3 r))
                allfail (append (nth 4 r) allfail))
        )
      )

      (BXP:cleanup oldecho uopen unlocked)
      (setq uopen nil unlocked nil)

      (princ (strcat "\nBLKXP: " (itoa nblk) " selected | "
                     (itoa tot-b) " block refs exploded (incl. nested) | "
                     (itoa tot-x) " outline entit(ies) deleted (spline/ellipse/arc/circle/0-width pline) | "
                     (itoa tot-s) " hatch(es) set SOLID"
                     (if (> nlock 0)
                       (strcat " | " (itoa nlock) " locked layer(s) overridden and relocked")
                       "")))
      (if (> tot-sf 0)
        (princ (strcat "\n  WARNING: " (itoa tot-sf) " hatch(es) could not be set SOLID.")))
      (if allfail
        (princ (strcat "\n  NOT EXPLODED (handle/err): " (vl-princ-to-string allfail))))
    )
  )
  (princ)
)

(princ "\nBLKXP loaded. Type BLKXP to run it.")
(princ)
