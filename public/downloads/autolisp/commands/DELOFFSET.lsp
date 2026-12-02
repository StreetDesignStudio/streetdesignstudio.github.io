;;; DELOFFSET.lsp
;;;
;;; Runs the standard OFFSET command with Erase source set to Yes.
;;;
;;; Use it: Move a line to a new offset position again and again.
;;; Native OFFSET has an Erase option; DELOFFSET just saves setting
;;; it.
;;;
;;; Command: DELOFFSET   Aliases: DOFF
;;; Also loads: DLOFFCFG (used by DELOFFSET)
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *DLOFF-CLAYER-MODE* nil)

(defun DLOFF:layer-fix (preent / e ed clyr n)
  (setq clyr (getvar "CLAYER")
        n    0
        e    (if preent (entnext preent) (entnext)))
  (while e
    (setq ed (entget e))
    (entmod
      (if (assoc 8 ed)
        (subst (cons 8 clyr) (assoc 8 ed) ed)
        (append ed (list (cons 8 clyr)))
      )
    )
    (entupd e)
    (setq n (1+ n))
    (setq e (entnext e))
  )
  n
)

(defun c:DLOFFCFG ( / kw)
  (princ "\n====================================")
  (princ "\n   DELOFFSET (DLOFF/DOFF) SETTINGS")
  (princ "\n====================================")
  (princ (strcat "\n  L  Final entity layer  ["
                 (if *DLOFF-CLAYER-MODE* "CURRENT (CLAYER)" "ORIGINAL (source layer, native default)")
                 "]"))
  (princ "\n------------------------------------")
  (princ "\n  Q  Done, return to command")
  (princ "\n====================================")
  (initget "L Q")
  (setq kw (getkword "\nOption [L/Q] <Q>: "))
  (cond
    ((= kw "L")
     (setq *DLOFF-CLAYER-MODE* (not *DLOFF-CLAYER-MODE*))
     (princ (strcat "\n  Final entity layer is now: "
                    (if *DLOFF-CLAYER-MODE* "CURRENT (CLAYER)" "ORIGINAL (source layer)")))
    )
  )
  (princ)
)

(defun c:DELOFFSET ( / *error* pk preent n)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*")))
      (princ (strcat "\nDELOFFSET error: " msg)))
    (princ))

  (initget "Settings")
  (setq pk (getpoint (strcat "\nDELOFFSET  [layer: "
                             (if *DLOFF-CLAYER-MODE* "CURRENT" "ORIGINAL")
                             "]  Enter to begin, or S for settings: ")))
  (while (and pk (= (type pk) 'STR) (= pk "Settings"))
    (c:DLOFFCFG)
    (initget "Settings")
    (setq pk (getpoint (strcat "\nDELOFFSET  [layer: "
                               (if *DLOFF-CLAYER-MODE* "CURRENT" "ORIGINAL")
                               "]  Enter to begin, or S for settings: ")))
  )

  (princ "\nDELOFFSET: native OFFSET with Erase=Yes -- source deleted after each offset.")
  (princ "\n  (Erase stays Yes for subsequent bare OFFSET commands this session -- toggle back via OFFSET's own Erase option if needed.)")

  (setq preent (entlast))
  (command "_.OFFSET" "_Erase" "_Yes")

  (if *DLOFF-CLAYER-MODE*
    (progn
      (setq n (DLOFF:layer-fix preent))
      (princ (strcat "\n  " (itoa n) " entity(ies) forced to CURRENT layer (" (getvar "CLAYER") ")."))
    )
  )
  (princ)
)

(defun c:DOFF () (c:DELOFFSET))

(princ "\nDELOFFSET loaded. Type DELOFFSET to run it.")
(princ)
