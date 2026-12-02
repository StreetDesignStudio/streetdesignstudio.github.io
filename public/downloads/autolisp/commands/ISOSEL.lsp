;;; ISOSEL.lsp
;;;
;;; Freezes or locks every layer except those of the objects you
;;; select. Choose Freeze, Unfreeze, Lock or Unlock.
;;;
;;; Use it: Work on one group of layers without clutter. Native LAYISO
;;; is similar; ISOSEL can freeze or lock, and UNISOSEL restores
;;; exactly what changed.
;;;
;;; Command: ISOSEL
;;; From the EASYLAYER suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun isosel:keep-layers-from-ss (ss / keeplyr ss_ct i ent edata lname)
  (setq keeplyr '())
  (setq ss_ct (sslength ss))
  (setq i 0)
  (while (< i ss_ct)
    (setq ent (ssname ss i))
    (setq edata (entget ent))
    (setq lname (cdr (assoc 8 edata)))
    (if (not (member lname keeplyr))
      (setq keeplyr (cons lname keeplyr))
    )
    (setq i (1+ i))
  )
  (setq lname (getvar "CLAYER"))
  (if (not (member lname keeplyr))
    (setq keeplyr (cons lname keeplyr))
  )
  (if (not (member "0" keeplyr))
    (setq keeplyr (cons "0" keeplyr))
  )
  keeplyr
)

(defun isosel:build-target-list (keeplyr / layertbl lname targetlist keepcount)
  (setq targetlist '())
  (setq keepcount 0)
  (setq layertbl (tblnext "LAYER" T))
  (while layertbl
    (setq lname (cdr (assoc 2 layertbl)))
    (if (member lname keeplyr)
      (setq keepcount (1+ keepcount))
      (setq targetlist (cons lname targetlist))
    )
    (setq layertbl (tblnext "LAYER"))
  )
  (cons targetlist keepcount)
)

(defun isosel:join-names (namelist / s)
  (setq s (car namelist))
  (foreach ln (cdr namelist)
    (setq s (strcat s "," ln))
  )
  s
)

(defun isosel:do-freeze ( / ss keeplyr result targetlist keepcount freezestr)
  (setq ss (ssget))
  (if (not ss)
    (princ "\nNo selection made. FREEZE cancelled.")
    (progn
      (setq keeplyr (isosel:keep-layers-from-ss ss))
      (setq result (isosel:build-target-list keeplyr))
      (setq targetlist (car result))
      (setq keepcount (cdr result))
      (if targetlist
        (progn
          (setq freezestr (isosel:join-names targetlist))
          (command "_.LAYER" "_F" freezestr "")
          (command "_.LAYER" "")
        )
      )
      (setq *isosel:frozen* targetlist)
      (princ (strcat "\nIsolated " (itoa keepcount) " layer(s), froze "
                      (itoa (length targetlist)) "."))
    )
  )
  (princ)
)

(defun isosel:do-unfreeze ( / freezestr)
  (cond
    ((not *isosel:frozen*)
      (princ "\nNo FREEZE record found, or last FREEZE froze 0 layers. Nothing to thaw.")
    )
    (T
      (setq freezestr (isosel:join-names *isosel:frozen*))
      (command "_.LAYER" "_T" freezestr "")
      (command "_.LAYER" "")
      (princ (strcat "\nThawed " (itoa (length *isosel:frozen*)) " layer(s)."))
      (setq *isosel:frozen* nil)
    )
  )
  (princ)
)

(defun isosel:do-lock ( / ss keeplyr result targetlist keepcount lockstr)
  (setq ss (ssget))
  (if (not ss)
    (princ "\nNo selection made. LOCK cancelled.")
    (progn
      (setq keeplyr (isosel:keep-layers-from-ss ss))
      (setq result (isosel:build-target-list keeplyr))
      (setq targetlist (car result))
      (setq keepcount (cdr result))
      (if targetlist
        (progn
          (setq lockstr (isosel:join-names targetlist))
          (command "_.LAYER" "_LOCK" lockstr "")
          (command "_.LAYER" "")
        )
      )
      (setq *isosel:locked* targetlist)
      (princ (strcat "\nIsolated " (itoa keepcount) " layer(s), locked "
                      (itoa (length targetlist)) "."))
    )
  )
  (princ)
)

(defun isosel:do-unlock ( / lockstr)
  (cond
    ((not *isosel:locked*)
      (princ "\nNo LOCK record found, or last LOCK locked 0 layers. Nothing to unlock.")
    )
    (T
      (setq lockstr (isosel:join-names *isosel:locked*))
      (command "_.LAYER" "_UNLOCK" lockstr "")
      (command "_.LAYER" "")
      (princ (strcat "\nUnlocked " (itoa (length *isosel:locked*)) " layer(s)."))
      (setq *isosel:locked* nil)
    )
  )
  (princ)
)

(defun EL:cmd-ISOSEL ( / kw)

  (if (not *isosel:lastmode*) (setq *isosel:lastmode* "Freeze"))

  (initget "Freeze Unfreeze Lock Unlock")
  (setq kw (getkword
    (strcat "\nIsolate layers by [Freeze/Unfreeze/Lock/Unlock] <"
            *isosel:lastmode* ">: ")))

  (if (not kw) (setq kw *isosel:lastmode*))
  (setq *isosel:lastmode* kw)

  (cond
    ((= kw "Freeze")   (isosel:do-freeze))
    ((= kw "Unfreeze") (isosel:do-unfreeze))
    ((= kw "Lock")     (isosel:do-lock))
    ((= kw "Unlock")   (isosel:do-unlock))
  )
  (princ)
)

(defun c:ISOSEL () (EL:guard 'EL:cmd-ISOSEL))

(defun EL:guard (fn / *error* saved)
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

(princ "\nISOSEL loaded. Type ISOSEL to run it.")
(princ)
