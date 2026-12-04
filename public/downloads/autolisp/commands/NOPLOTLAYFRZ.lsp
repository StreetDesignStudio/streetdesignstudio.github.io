;;; NOPLOTLAYFRZ.lsp
;;;
;;; Freezes and sets to no-plot every layer matching the freeze
;;; patterns in LAYCFG (by default names containing NOPLOT, NPLT,
;;; NOPLT, WORKING or FRZ). Layers matching the no-plot-only patterns
;;; (by default LAYOUT) are set to no-plot but never frozen.
;;;
;;; Use it: Make sure working layers never plot, run before every
;;; submittal.
;;;
;;; Command: NOPLOTLAYFRZ   Aliases: NPLF
;;; Settings: LAYCFG (included in this file)
;;; From the EASYLAYER suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun EL:alllayers (inc-xref / tbl nm lst)
  (setq lst nil)
  (setq tbl (tblnext "LAYER" T))
  (while tbl
    (setq nm (cdr (assoc 2 tbl)))
    (if (or inc-xref (not (vl-string-search "|" nm)))
      (setq lst (cons nm lst))
    )
    (setq tbl (tblnext "LAYER"))
  )
  (vl-sort lst '(lambda (a b) (< (strcase a) (strcase b))))
)

(defun EL:matchesany (ly patterns / p found)
  (setq found nil)
  (foreach p patterns
    (if (and (not found) (wcmatch (strcase ly) (strcase p)))
      (setq found T)
    )
  )
  found
)

(defun EL:frozenp (ly / tbl)
  (setq tbl (tblsearch "LAYER" ly))
  (if tbl (= 1 (logand 1 (cdr (assoc 70 tbl)))) nil)
)

(defun EL:joincsv (lst / s ly)
  (setq s "")
  (foreach ly lst
    (setq s (if (= s "") ly (strcat s "," ly)))
  )
  s
)

(defun EL:pad (s n / d)
  (setq d (- n (strlen s)))
  (if (< d 1) (setq d 1))
  (strcat s (EL:spaces d))
)

(defun EL:spaces (n / s)
  (setq s "")
  (repeat n (setq s (strcat s " ")))
  s
)

(defun NPLF:getnoplot (doc lname / lyr res val)
  (setq val nil)
  (setq res
    (vl-catch-all-apply
      '(lambda ()
         (setq lyr (vla-Item (vla-get-Layers doc) lname))
         (setq val (= (vla-get-Plottable lyr) :vlax-false))
       )
    )
  )
  (if (vl-catch-all-error-p res) nil val)
)

(defun NPLF:setnoplot (doc lname / lyr res)
  (setq res
    (vl-catch-all-apply
      '(lambda ()
         (setq lyr (vla-Item (vla-get-Layers doc) lname))
         (vla-put-Plottable lyr :vlax-false)
       )
    )
  )
  (if (vl-catch-all-error-p res)
    (princ (strcat "\n  ERROR setting NOPLOT on layer: " lname))
  )
)

(defun EL:cmd-NOPLOTLAYFRZ ( / doc all clyr freezepatterns freezelist noplotonlylist
                           skiplist noplotlist newlynoplot ly)

  (princ (strcat "\n[NOPLOTLAYFRZ -- FREEZE+NOPLOT: " (EL:cfg-text (EL:cfg-freeze)) "  |  NOPLOT ONLY: " (EL:cfg-text (EL:cfg-noplotonly)) "]"))

  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq all (EL:alllayers T))
  (setq clyr (getvar "CLAYER"))
  (setq freezepatterns (EL:std-global-freeze-patterns))

  (setq freezelist nil)
  (setq noplotonlylist nil)
  (setq skiplist nil)

  (foreach ly all
    (cond
      ((EL:matchesany ly (EL:cfg-noplotonly))
        (setq noplotonlylist (cons (cons ly "NOPLOT ONLY") noplotonlylist))
      )
      ((EL:matchesany ly freezepatterns)
        (cond
          ((= (strcase ly) (strcase clyr))
            (setq skiplist (cons (cons ly "CURRENT LAYER") skiplist))
          )
          ((EL:frozenp ly)
            (setq skiplist (cons (cons ly "ALREADY FROZEN") skiplist))
          )
          (T
            (setq freezelist (cons ly freezelist))
          )
        )
      )
    )
  )
  (setq freezelist (vl-sort freezelist '(lambda (a b) (< (strcase a) (strcase b)))))
  (setq noplotonlylist (vl-sort noplotonlylist '(lambda (a b) (< (strcase (car a)) (strcase (car b))))))
  (setq skiplist (reverse skiplist))

  (if (and (not freezelist) (not noplotonlylist) (not skiplist))
    (progn (princ "\n\nNO MATCHING LAYERS FOUND.") (exit))
  )

  (if freezelist
    (command "._-LAYER" "_F" (EL:joincsv freezelist) "")
  )

  (setq noplotlist (append freezelist (mapcar 'car skiplist) (mapcar 'car noplotonlylist)))
  (setq newlynoplot nil)
  (foreach ly noplotlist
    (if (not (NPLF:getnoplot doc ly))
      (progn
        (NPLF:setnoplot doc ly)
        (setq newlynoplot (cons ly newlynoplot))
      )
    )
  )
  (setq newlynoplot (reverse newlynoplot))

  (princ (strcat "\n\n" (itoa (length freezelist)) " LAYER(S) FROZEN + NOPLOT:"))
  (foreach ly freezelist (princ (strcat "\n  " ly)))
  (if skiplist
    (progn
      (princ (strcat "\n\n" (itoa (length skiplist)) " LAYER(S) NOPLOT ONLY (FREEZE SKIPPED):"))
      (foreach p skiplist
        (princ (strcat "\n  " (EL:pad (car p) 32) "[" (cdr p) "]"))
      )
    )
  )
  (if noplotonlylist
    (progn
      (princ (strcat "\n\n" (itoa (length noplotonlylist)) " LAYER(S) NOPLOT ONLY, NEVER FROZEN:"))
      (foreach p noplotonlylist
        (princ (strcat "\n  " (EL:pad (car p) 32) "[" (cdr p) "]"))
      )
    )
  )
  (if newlynoplot
    (princ (strcat "\n\n" (itoa (length newlynoplot)) " LAYER(S) NEWLY SET TO NOPLOT."))
    (princ "\n\nNO LAYERS NEWLY SET TO NOPLOT (ALL ALREADY NOPLOT).")
  )
  (if (> (length noplotlist) (length newlynoplot))
    (princ (strcat "  (" (itoa (- (length noplotlist) (length newlynoplot))) " already NOPLOT, unchanged.)"))
  )
  (princ)
)

(defun c:NOPLOTLAYFRZ () (EL:guard 'EL:cmd-NOPLOTLAYFRZ))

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

(defun EL:cfg-text (lst / s)
  (setq s "")
  (foreach p lst (setq s (if (= s "") p (strcat s "," p))))
  (if (= s "") "(none)" s)
)

(defun EL:std-global-freeze-patterns () (EL:cfg-freeze))

(defun EL:cfg-show ()
  (princ "\n---------------- EASYLAYER SETTINGS ----------------")
  (princ (strcat "\n  Freeze      : " (EL:cfg-text (EL:cfg-freeze))))
  (princ (strcat "\n  NoplotOnly  : " (EL:cfg-text (EL:cfg-noplotonly))))
  (princ "\n----------------------------------------------------")
)

(defun EL:cfg-ask (key label / s)
  (setq s (getstring T (strcat "\n  " label " (Enter = keep, . = clear): ")))
  (if (/= s "") (setenv key s))
)

(defun EL:cmd-LAYCFG ( / kw done)
  (setq done nil)
  (while (not done)
    (EL:cfg-show)
    (initget "Freeze Noplotonly Reset Done")
    (setq kw (getkword "\n  [Freeze/Noplotonly/Reset/Done] <Done>: "))
    (cond
      ((or (null kw) (= kw "Done")) (setq done T))
      ((= kw "Freeze")
       (EL:cfg-ask "EasyLayerFreeze" "Layer patterns to freeze and set no-plot, comma separated"))
      ((= kw "Noplotonly")
       (EL:cfg-ask "EasyLayerNoPlotOnly" "Layer patterns to set no-plot but never freeze"))
      ((= kw "Reset")
       (foreach k '("EasyLayerFreeze" "EasyLayerNoPlotOnly") (setenv k ""))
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

(defun c:NPLF () (c:NOPLOTLAYFRZ))

(princ "\nNOPLOTLAYFRZ loaded. Type NOPLOTLAYFRZ to run it.")
(princ)
