;;; LAYCFG.lsp
;;;
;;; Sets the freeze patterns, no-plot-only patterns, working-layer
;;; pattern and preferred keeper, and the standard prefix used by
;;; NOPLOTLAYFRZ and LAYCLN.
;;;
;;; Use it: Set your office layer patterns once so NOPLOTLAYFRZ and
;;; LAYCLN follow your standard.
;;;
;;; Command: LAYCFG
;;; From the EASYLAYER suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun EL:cfg-get (key default / v)
  (setq v (getenv key))
  (cond
    ((null v) default)
    ((= v "") default)
    ((= v ".") "")
    (T v)
  )
)

(defun EL:cfg-split (s / out cur i ch)
  (setq out nil cur "" i 1)
  (while (<= i (strlen s))
    (setq ch (substr s i 1))
    (if (= ch ",")
      (progn
        (setq cur (vl-string-trim " " cur))
        (if (/= cur "") (setq out (cons cur out)))
        (setq cur "")
      )
      (setq cur (strcat cur ch))
    )
    (setq i (1+ i))
  )
  (setq cur (vl-string-trim " " cur))
  (if (/= cur "") (setq out (cons cur out)))
  (reverse out)
)

(defun EL:cfg-freeze ()
  (EL:cfg-split (EL:cfg-get "EasyLayerFreeze" "*NOPLOT*,*NPLT*,*NOPLT*,*WORKING*,*FRZ*"))
)

(defun EL:cfg-noplotonly ()
  (EL:cfg-split (EL:cfg-get "EasyLayerNoPlotOnly" "*LAYOUT*"))
)

(defun EL:cfg-work ()   (EL:cfg-get "EasyLayerWorkPattern" ""))

(defun EL:cfg-keeper () (EL:cfg-get "EasyLayerWorkKeeper" ""))

(defun EL:cfg-prefix () (EL:cfg-get "EasyLayerPrefix" ""))

(defun EL:cfg-text (lst / s)
  (setq s "")
  (foreach p lst (setq s (if (= s "") p (strcat s "," p))))
  (if (= s "") "(none)" s)
)

(defun EL:cfg-show ()
  (princ "\n---------------- EASYLAYER SETTINGS ----------------")
  (princ (strcat "\n  Freeze      : " (EL:cfg-text (EL:cfg-freeze))))
  (princ (strcat "\n  NoplotOnly  : " (EL:cfg-text (EL:cfg-noplotonly))))
  (princ (strcat "\n  Work layers : " (if (= (EL:cfg-work) "") "(off)" (EL:cfg-work))))
  (princ (strcat "\n  Keeper      : " (if (= (EL:cfg-keeper) "") "(none)" (EL:cfg-keeper))))
  (princ (strcat "\n  Prefix      : " (if (= (EL:cfg-prefix) "") "(off)" (EL:cfg-prefix))))
  (princ "\n----------------------------------------------------")
)

(defun EL:cfg-ask (key label / s)
  (setq s (getstring T (strcat "\n  " label " (Enter = keep, . = clear): ")))
  (cond
    ((= s "") nil)
    (T (setenv key s))
  )
)

(defun EL:cmd-LAYCFG ( / kw done)
  (setq done nil)
  (while (not done)
    (EL:cfg-show)
    (initget "Freeze Noplotonly Work Keeper Prefix Reset Done")
    (setq kw (getkword "\n  [Freeze/Noplotonly/Work/Keeper/Prefix/Reset/Done] <Done>: "))
    (cond
      ((or (null kw) (= kw "Done")) (setq done T))
      ((= kw "Freeze")
       (EL:cfg-ask "EasyLayerFreeze" "Layer patterns to freeze and set no-plot, comma separated"))
      ((= kw "Noplotonly")
       (EL:cfg-ask "EasyLayerNoPlotOnly" "Layer patterns to set no-plot but never freeze"))
      ((= kw "Work")
       (EL:cfg-ask "EasyLayerWorkPattern" "Working-layer pattern merged by LAYCLN, for example *_WORK-*"))
      ((= kw "Keeper")
       (EL:cfg-ask "EasyLayerWorkKeeper" "Preferred working layer to merge into"))
      ((= kw "Prefix")
       (EL:cfg-ask "EasyLayerPrefix" "Standard prefix: merges NAME into PREFIX-NAME"))
      ((= kw "Reset")
       (foreach k '("EasyLayerFreeze" "EasyLayerNoPlotOnly" "EasyLayerWorkPattern"
                    "EasyLayerWorkKeeper" "EasyLayerPrefix")
         (setenv k "")
       )
       (princ "\n  Settings reset to defaults.")
      )
    )
  )
  (princ)
)

(defun c:LAYCFG () (EL:guard 'EL:cmd-LAYCFG))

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

(princ "\nLAYCFG loaded. Type LAYCFG to run it.")
(princ)
