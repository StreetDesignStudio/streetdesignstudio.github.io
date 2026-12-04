;;; GDL.lsp
;;;
;;; Places perpendicular cross-lines at set offsets along a two-point
;;; baseline, to the front, back or both, with optional markers at the
;;; picked points.
;;;
;;; Use it: Lay out cross-lines at a fixed spacing along a baseline,
;;; such as station ticks or stall lines.
;;;
;;; Command: GDL
;;; Settings: GDLCFG (included in this file)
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

(defun gdl:doline (start end clr / dxf normal wp1 wp2 elev)
  (setq normal (trans '(0.0 0.0 1.0) 1 0 T))
  (setq wp1 (trans start 1 0))
  (setq wp2 (trans end 1 0))
  (setq elev (+ (* (car normal) (car wp1)) (* (cadr normal) (cadr wp1)) (* (caddr normal) (caddr wp1))))
  (setq dxf
    (list
      (cons 0 "LWPOLYLINE")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbPolyline")
      (cons 90 2)
      (cons 70 0)
      (cons 38 elev)
      (cons 210 normal)
      (cons 10 (trans wp1 0 normal))
      (cons 10 (trans wp2 0 normal))
    )
  )
  (if (/= clr 256) (setq dxf (append dxf (list (cons 62 clr)))))
  (entmakex dxf)
)

(defun gdl:colorfor (k / n)
  (setq n (length *GDL:COLORS*))
  (if (= n 0)
    256
    (nth (rem (1- k) n) *GDL:COLORS*)
  )
)

(defun gdl:build-specs (pt1 pt2 / ang perpang specs k dist off-pt s1start s1end s2start s2end pm1start pm1end pm2start pm2end)
  (setq pt1 (list (car pt1) (cadr pt1) 0.0))
  (setq pt2 (list (car pt2) (cadr pt2) 0.0))
  (setq ang     (angle pt1 pt2))
  (setq perpang (+ ang (/ pi 2.0)))
  (setq specs '())
  (if *GDL:PICKMARK*
    (progn
      (setq pm1start (polar pt1 perpang (- *GDL:PICKLEN*)))
      (setq pm1end   (polar pt1 perpang *GDL:PICKLEN*))
      (setq specs (append specs (list (list pm1start pm1end 6))))
      (setq pm2start (polar pt2 perpang (- *GDL:PICKLEN*)))
      (setq pm2end   (polar pt2 perpang *GDL:PICKLEN*))
      (setq specs (append specs (list (list pm2start pm2end 6))))
    )
  )
  (if (member *GDL:MODE* (list "Back" "Both"))
    (progn
      (setq k 1)
      (while (<= k *GDL:COUNT*)
        (setq dist    (* k *GDL:DISTB*)
              off-pt  (polar pt1 (+ ang pi) dist)
              s1start (polar off-pt perpang (- *GDL:CROSSLEN*))
              s1end   (polar off-pt perpang *GDL:CROSSLEN*))
        (setq specs (append specs (list (list s1start s1end (gdl:colorfor k)))))
        (setq k (1+ k))
      )
    )
  )
  (if (member *GDL:MODE* (list "Front" "Both"))
    (progn
      (setq k 1)
      (while (<= k *GDL:COUNT*)
        (setq dist    (* k *GDL:DISTF*)
              off-pt  (polar pt2 ang dist)
              s2start (polar off-pt perpang (- *GDL:CROSSLEN*))
              s2end   (polar off-pt perpang *GDL:CROSSLEN*))
        (setq specs (append specs (list (list s2start s2end (gdl:colorfor k)))))
        (setq k (1+ k))
      )
    )
  )
  specs
)

(defun gdl:doone ( / pt1raw pt1 pt2 specs)

  (initget "G")
  (setq pt1raw (getpoint "PT1 (Enter to exit, G for settings): "))
  (cond
    ((and pt1raw (= (type pt1raw) 'STR) (= pt1raw "G"))
     'settings
    )
    ((not pt1raw) nil)
    (t
     (progn
       (setq pt1 pt1raw)
       (setq pt2 (getpoint pt1 "PT2: "))
       (if pt2
         (progn
           (setq specs (gdl:build-specs pt1 pt2))

           (setq *gdl-undo-open* t)
           (command-s "_.UNDO" "_BEGIN")

           (foreach spec specs
             (gdl:doline (nth 0 spec) (nth 1 spec) (nth 2 spec))
           )

           (command-s "_.UNDO" "_END")
           (setq *gdl-undo-open* nil)
           (princ (strcat "Placed " (itoa (length specs)) " cross-line(s)."))
           t
         )
         nil
       )
     )
    )
  )
)

(defun c:GDL (/ *error* saved-sc saved-osmode saved-cmdecho result)

  (defun *error* (msg)
    (if *gdl-undo-open* (progn (command-s "_.UNDO" "_END") (setq *gdl-undo-open* nil)))
    (if saved-osmode  (setvar "OSMODE" saved-osmode))
    (if saved-sc      (setvar "SELECTIONCYCLING" saved-sc))
    (if saved-cmdecho (setvar "CMDECHO" saved-cmdecho))
    (if (and msg (not (member msg '("Function cancelled" "quit / exit abort"))))
      (princ (strcat "GDL ERROR: " msg))
    )
    (princ)
  )

  (setq saved-sc      (getvar "SELECTIONCYCLING"))
  (setq saved-osmode  (getvar "OSMODE"))
  (setq saved-cmdecho (getvar "CMDECHO"))
  (setq *gdl-undo-open* nil)

  (setvar "SELECTIONCYCLING" 0)
  (setvar "CMDECHO" 0)
  (setvar "OSMODE" 1)

  (while
    (progn
      (setq result (gdl:doone))
      (if (equal result 'settings)
        (progn (gdl:show-settings) t)
        result
      )
    )
  )

  (setvar "OSMODE" saved-osmode)
  (setvar "SELECTIONCYCLING" saved-sc)
  (setvar "CMDECHO" saved-cmdecho)

  (princ)
)

(princ "\nGDL loaded. Type GDL to run it.")
(princ)
