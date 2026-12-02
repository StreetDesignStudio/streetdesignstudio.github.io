;;; GDLCFG.lsp
;;;
;;; Sets GDL direction, count, spacing, cross-line length, colors and
;;; markers.
;;;
;;; Use it: Set once for your usual spacing, count and length.
;;;
;;; Command: GDLCFG
;;; From the EASYCREATE suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (null *GDL:DISTF*)  (setq *GDL:DISTF*  10.0))

(if (null *GDL:DISTB*)  (setq *GDL:DISTB*  10.0))

(if (null *GDL:CROSSLEN*) (setq *GDL:CROSSLEN* 10.0))

(if (null *GDL:COUNT*)  (setq *GDL:COUNT*  1))

(if (null *GDL:MODE*)   (setq *GDL:MODE*   "Both"))

(if (null *GDL:COLORS*) (setq *GDL:COLORS* (list 4 6 3 2)))

(if (null *GDL:PICKLEN*) (setq *GDL:PICKLEN* 5.0))

(if (null *GDL:PICKMARK*) (setq *GDL:PICKMARK* T))

(defun gdl:colorliststr ( / s)
  (setq s "")
  (foreach c *GDL:COLORS* (setq s (strcat s (itoa c) " ")))
  (vl-string-right-trim " " s)
)

(defun gdl:print-settings ( / )
  (princ "\n==== GDL SETTINGS ====")
  (princ (strcat "\n  DF Front offset increment: " (rtos *GDL:DISTF* 2 2) "'"))
  (princ (strcat "\n  DB Back  offset increment: " (rtos *GDL:DISTB* 2 2) "'"))
  (princ (strcat "\n  L  Cross-line half-length (joint, Front+Back): " (rtos *GDL:CROSSLEN* 2 2) "'"))
  (princ (strcat "\n  N  Offset positions per side (0=none): " (itoa *GDL:COUNT*)))
  (princ (strcat "\n  M  Direction mode               : " *GDL:MODE* "  (Front/Back/Both)"))
  (princ (strcat "\n  C  Offset-line color cycle (ACI): " (gdl:colorliststr)))
  (princ (strcat "\n  P  Pick-point marker half-length (fixed, magenta): " (rtos *GDL:PICKLEN* 2 2) "'"))
  (princ (strcat "\n  K  Pick-point markers on/off: " (if *GDL:PICKMARK* "ON" "OFF")))
  (princ "\n  Q  Done")
)

(defun gdl:parse-colorlist (s / cur i ch out n)
  (setq out '() cur "" i 1 n (strlen s))
  (while (<= i n)
    (setq ch (substr s i 1))
    (if (= ch " ")
      (progn
        (if (> (strlen cur) 0) (setq out (append out (list (atoi cur)))))
        (setq cur "")
      )
      (setq cur (strcat cur ch))
    )
    (setq i (1+ i))
  )
  (if (> (strlen cur) 0) (setq out (append out (list (atoi cur)))))
  out
)

(defun gdl:show-settings ( / kw done newval newstr newlist)
  (setq done nil)
  (while (not done)
    (gdl:print-settings)
    (initget "DF DB L N M C P K Q")
    (setq kw (getkword "Option [DF/DB/L/N/M/C/P/K/Q] <Q>: "))
    (cond
      ((= kw "DF")
       (initget 6)
       (setq newval (getdist (strcat "Front offset increment <"
                                    (rtos *GDL:DISTF* 2 2) "'>: ")))
       (if newval (setq *GDL:DISTF* newval))
      )
      ((= kw "DB")
       (initget 6)
       (setq newval (getdist (strcat "Back offset increment <"
                                    (rtos *GDL:DISTB* 2 2) "'>: ")))
       (if newval (setq *GDL:DISTB* newval))
      )
      ((= kw "L")
       (initget 6)
       (setq newval (getdist (strcat "Cross-line half-length (joint, Front+Back) <"
                                    (rtos *GDL:CROSSLEN* 2 2) "'>: ")))
       (if newval (setq *GDL:CROSSLEN* newval))
      )
      ((= kw "N")
       (initget 4)
       (setq newval (getint (strcat "Offset positions per side (0 = none) <" (itoa *GDL:COUNT*) ">: ")))
       (if newval (setq *GDL:COUNT* newval))
      )
      ((= kw "M")
       (initget "Front Back Both")
       (setq newstr (getkword (strcat "Direction mode [Front/Back/Both] <" *GDL:MODE* ">: ")))
       (if newstr (setq *GDL:MODE* newstr))
      )
      ((= kw "C")
       (setq newstr (getstring t (strcat "Color cycle, space-separated ACI values <"
                                         (gdl:colorliststr) ">: ")))
       (if (/= newstr "")
         (progn
           (setq newlist (gdl:parse-colorlist newstr))
           (if newlist (setq *GDL:COLORS* newlist))
         )
       )
      )
      ((= kw "P")
       (initget 6)
       (setq newval (getdist (strcat "Pick-point marker half-length <"
                                    (rtos *GDL:PICKLEN* 2 2) "'>: ")))
       (if newval (setq *GDL:PICKLEN* newval))
      )
      ((= kw "K")
       (setq *GDL:PICKMARK* (not *GDL:PICKMARK*))
      )
      ((or (null kw) (= kw "Q")) (setq done T))
    )
  )
)

(defun c:GDLCFG ( / )
  (gdl:show-settings)
  (princ)
)

(princ "\nGDLCFG loaded. Type GDLCFG to run it.")
(princ)
