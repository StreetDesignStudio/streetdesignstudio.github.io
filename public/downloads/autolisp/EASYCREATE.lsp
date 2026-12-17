;;; EASYCREATE.lsp
;;;
;;; Draw guidelines and cross-lines, diagonal hatch marks, dashed
;;; pieces and reverse curves as real linework.
;;;
;;; COMMANDS (aliases in brackets)
;;;   LINES
;;;     GDL - Cross-lines along a baseline
;;;     GDLCFG - GDL settings
;;;     GORE - Diagonal hatch marks
;;;     GORECFG - GORE settings
;;;     PLDASH - Polyline to dashes
;;;     PLDASHCFG - PLDASH settings
;;;     DWY - Connect edge pairs with an X
;;;   CURVES
;;;     RCURVE - Reverse curve between two points
;;;
;;; Type EASYCREATE (or EASYCR) for a numbered menu of every command.
;;; Load with APPLOAD, or add this file to the Startup Suite.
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

(if (null *GORE:ANGLE*)   (setq *GORE:ANGLE*   45.0))

(if (null *GORE:LENGTH*)  (setq *GORE:LENGTH*  2.0))

(if (null *GORE:OFFSET*)  (setq *GORE:OFFSET*  20.0))

(if (null *GORE:EXTEND*)  (setq *GORE:EXTEND*  T))

(if (null *GORE:EXTEND-MINDIST*) (setq *GORE:EXTEND-MINDIST* 10.0))

(defun gore:print-settings ( / )
  (princ "\n==== GORE SETTINGS ====")
  (princ (strcat "\n  A  Angle (deg, CCW off baseline) : " (rtos *GORE:ANGLE* 2 1)))
  (princ (strcat "\n  L  Diagonal length (ft, total)   : " (rtos *GORE:LENGTH* 2 2) "'"))
  (princ (strcat "\n  O  Offset (midpt-to-midpt, ft)   : " (rtos *GORE:OFFSET* 2 2) "'"))
  (princ (strcat "\n  E  Extend ticks to nearest boundary after creation: " (if *GORE:EXTEND* "ON" "OFF")))
  (princ (strcat "\n  M  Min extend distance to keep (ft, else reverted) : " (rtos *GORE:EXTEND-MINDIST* 2 1) "'"))
  (princ "\n  Q  Done")
)

(defun gore:show-settings ( / kw newval)
  (setq kw nil)
  (while (/= kw "Q")
    (gore:print-settings)
    (initget "A L O E M Q")
    (setq kw (getkword "Option [A/L/O/E/M/Q] <Q>: "))
    (if (null kw) (setq kw "Q"))
    (cond
      ((= kw "A")
       (setq newval (getreal (strcat "Angle, degrees CCW off baseline <"
                                    (rtos *GORE:ANGLE* 2 1) ">: ")))
       (if newval (setq *GORE:ANGLE* newval))
      )
      ((= kw "L")
       (initget 6)
       (setq newval (getdist (strcat "Diagonal length (total) <"
                                    (rtos *GORE:LENGTH* 2 2) "'>: ")))
       (if newval (setq *GORE:LENGTH* newval))
      )
      ((= kw "O")
       (initget 6)
       (setq newval (getdist (strcat "Offset, midpoint-to-midpoint <"
                                    (rtos *GORE:OFFSET* 2 2) "'>: ")))
       (if newval (setq *GORE:OFFSET* newval))
      )
      ((= kw "E")
       (setq *GORE:EXTEND* (not *GORE:EXTEND*))
      )
      ((= kw "M")
       (initget 4)
       (setq newval (getdist (strcat "Min extend distance to keep <"
                                    (rtos *GORE:EXTEND-MINDIST* 2 1) "'>: ")))
       (if newval (setq *GORE:EXTEND-MINDIST* newval))
      )
    )
  )
)

(defun c:GORECFG ( / )
  (gore:show-settings)
  (princ)
)

(defun gore:build-specs (pt1 pt2 / ang tickang halflen total n k d midpt a b specs)
  (setq total (distance pt1 pt2))
  (if (< total 1e-6)
    '()
    (progn
      (setq ang     (angle pt1 pt2)
            tickang (+ ang (* (/ pi 180.0) *GORE:ANGLE*))
            halflen (/ *GORE:LENGTH* 2.0)
            n       (1+ (fix (+ (/ total *GORE:OFFSET*) 1e-6)))
            specs   '()
            k       0
      )
      (while (< k n)
        (setq d     (* k *GORE:OFFSET*)
              midpt (polar pt1 ang d)
              a     (polar midpt tickang (- halflen))
              b     (polar midpt tickang halflen)
        )
        (setq specs (append specs (list (list a b))))
        (setq k (1+ k))
      )
      specs
    )
  )
)

(defun gore:vecs (pt1 pt2 specs / vl spec)
  (setq vl (list 256 pt1 pt2))
  (foreach spec specs
    (setq vl (append vl (list 256 (nth 0 spec) (nth 1 spec))))
  )
  vl
)

(defun gore:dopick (pt1 / grdata curpt prevvecs curvecs result)
  (setq prevvecs nil result nil)
  (princ "\nGORE PT2 (drag to preview, click to place): ")
  (while
    (progn
      (setq grdata (grread t 15 0))
      (cond
        ((= (car grdata) 5)
         (setq curpt (cadr grdata))
         (if prevvecs (grvecs prevvecs))
         (setq curvecs (gore:vecs pt1 curpt (gore:build-specs pt1 curpt)))
         (grvecs curvecs)
         (setq prevvecs curvecs)
         t
        )
        ((= (car grdata) 3)
         (setq curpt (cadr grdata))
         (if prevvecs (grvecs prevvecs))
         (setq result curpt)
         nil
        )
        (t t)
      )
    )
  )
  result
)

(defun gore:revert-vertex (ent vidx origwcspt / edata norm ocspt newdata idx pair)
  (setq edata (entget ent))
  (setq norm (cdr (assoc 210 edata)))
  (if (not norm) (setq norm '(0.0 0.0 1.0)))
  (setq ocspt (trans origwcspt 0 norm))
  (setq newdata nil idx -1)
  (foreach pair edata
    (if (= (car pair) 10)
      (progn
        (setq idx (1+ idx))
        (if (= idx vidx)
          (setq newdata (cons (cons 10 (list (car ocspt) (cadr ocspt))) newdata))
          (setq newdata (cons pair newdata))
        )
      )
      (setq newdata (cons pair newdata))
    )
  )
  (entmod (reverse newdata))
  (entupd ent)
)

(defun gore:extend-to-boundary (ent / origp1 origp2 p1 p2 newp1 newp2 reverted)
  (setq reverted 0)
  (if (and ent (entget ent))
    (progn
      (setq origp1 (vlax-curve-getStartPoint ent))
      (setq origp2 (vlax-curve-getEndPoint ent))
      (setq p1 (trans origp1 0 1))
      (setq p2 (trans origp2 0 1))
      (command "_.EXTEND" "" p1 p2 "")
      (if (entget ent)
        (progn
          (setq newp1 (vlax-curve-getStartPoint ent))
          (setq newp2 (vlax-curve-getEndPoint ent))
          (if (< (distance origp1 newp1) *GORE:EXTEND-MINDIST*)
            (progn (gore:revert-vertex ent 0 origp1) (setq reverted (1+ reverted)))
          )
          (if (< (distance origp2 newp2) *GORE:EXTEND-MINDIST*)
            (progn (gore:revert-vertex ent 1 origp2) (setq reverted (1+ reverted)))
          )
        )
      )
    )
  )
  reverted
)

(defun gore:doone ( / pt1raw pt1 pt2 specs newent newents revertcount)
  (initget "G")
  (setq pt1raw (getpoint "\nGORE PT1 (Enter to exit, G for settings): "))
  (cond
    ((and pt1raw (= (type pt1raw) 'STR) (= pt1raw "G"))
     'settings
    )
    ((not pt1raw) nil)
    (t
     (progn
       (setq pt1 pt1raw)
       (setq pt2 (gore:dopick pt1))
       (if pt2
         (progn
           (setq specs (gore:build-specs pt1 pt2))
           (setq *gore-undo-open* t)
           (command-s "_.UNDO" "_BEGIN")
           (setq newents nil)
           (foreach spec specs
             (setq newent (gdl:doline (nth 0 spec) (nth 1 spec) 256))
             (if newent (setq newents (cons newent newents)))
           )
           (setq revertcount 0)
           (if *GORE:EXTEND*
             (foreach newent newents
               (setq revertcount (+ revertcount (gore:extend-to-boundary newent)))
             )
           )
           (command-s "_.UNDO" "_END")
           (setq *gore-undo-open* nil)
           (princ (strcat "\nPlaced " (itoa (length specs)) " diagonal(s)."
                          (if (and *GORE:EXTEND* (> revertcount 0))
                            (strcat "  " (itoa revertcount)
                                    " end(s) left at drawn length (nearest boundary < "
                                    (rtos *GORE:EXTEND-MINDIST* 2 1) "' -- treated as noise).")
                            ""
                          )
                   )
           )
           t
         )
         nil
       )
     )
    )
  )
)

(defun c:GORE (/ *error* saved-sc saved-cmdecho result)

  (defun *error* (msg)
    (if *gore-undo-open* (progn (command-s "_.UNDO" "_END") (setq *gore-undo-open* nil)))
    (if saved-sc      (setvar "SELECTIONCYCLING" saved-sc))
    (if saved-cmdecho (setvar "CMDECHO" saved-cmdecho))
    (if (and msg (not (member msg '("Function cancelled" "quit / exit abort"))))
      (princ (strcat "GORE ERROR: " msg))
    )
    (princ)
  )

  (setq saved-sc      (getvar "SELECTIONCYCLING"))
  (setq saved-cmdecho (getvar "CMDECHO"))
  (setq *gore-undo-open* nil)

  (setvar "SELECTIONCYCLING" 0)
  (setvar "CMDECHO" 0)

  (while
    (progn
      (setq result (gore:doone))
      (if (equal result 'settings)
        (progn (gore:show-settings) t)
        result
      )
    )
  )

  (setvar "SELECTIONCYCLING" saved-sc)
  (setvar "CMDECHO" saved-cmdecho)

  (princ)
)

(defun _DWY:o2w (pt norm)
  (trans pt norm 0)
)

(defun _DWY:analyze (en / edata etype norm p1 p2 vlist n)
  (setq edata (entget en))
  (setq etype (cdr (assoc 0 edata)))
  (setq norm  (cdr (assoc 210 edata)))
  (if (null norm) (setq norm '(0.0 0.0 1.0)))

  (cond
    ((= etype "LINE")
      (setq p1 (_DWY:o2w (cdr (assoc 10 edata)) norm))
      (setq p2 (_DWY:o2w (cdr (assoc 11 edata)) norm))
    )
    ((= etype "LWPOLYLINE")
      (setq vlist nil)
      (foreach pair edata
        (if (= (car pair) 10)
          (setq vlist (cons (cdr pair) vlist))
        )
      )
      (setq vlist (reverse vlist))
      (if (< (length vlist) 2)
        (setq p1 nil p2 nil)
        (progn
          (setq p1 (_DWY:o2w (car vlist) norm))
          (setq p2 (_DWY:o2w (car (reverse vlist)) norm))
        )
      )
    )
    (T (setq p1 nil p2 nil))
  )

  (if (and p1 p2)
    (list en
          p1
          p2
          (list (/ (+ (car p1) (car p2)) 2.0)
                (/ (+ (cadr p1) (cadr p2)) 2.0)
                0.0)
          (distance p1 p2)
          (_DWY:bearing p1 p2)
    )
    nil
  )
)

(defun _DWY:bearing (p1 p2 / a)
  (setq a (angle p1 p2))
  (setq a (* a (/ 180.0 pi)))
  (setq a (rem a 180.0))
  (if (< a 0.0) (setq a (+ a 180.0)))
  a
)

(defun _DWY:beardiff (b1 b2 / d)
  (setq d (abs (- b1 b2)))
  (if (> d 90.0) (setq d (- 180.0 d)))
  d
)

(defun _DWY:classify (r1 r2 / dc bd ld)
  (setq dc (distance (nth 3 r1) (nth 3 r2)))
  (setq bd (_DWY:beardiff (nth 5 r1) (nth 5 r2)))
  (setq ld (abs (- (nth 4 r1) (nth 4 r2))))
  (cond
    ((and (<= bd 0.1) (>= dc 7.0) (<= dc 50.0))
      (cons 1 (abs (- dc 20.0)))
    )
    ((and (<= bd 8.0) (>= dc 7.0) (<= dc 50.0) (<= ld 5.0))
      (cons 2 (abs (- dc 20.0)))
    )
    (T nil)
  )
)

(defun _DWY:outranks (cA cB)
  (cond
    ((< (car cA) (car cB)) T)
    ((> (car cA) (car cB)) nil)
    (T (< (cdr cA) (cdr cB)))
  )
)

(defun c:DWY (/ *error* ss n i rec recs pairs used
              e1 e2 rec1 rec2 cls
              best bestclass bestpair bestidx1 bestidx2
              p1a p1b p2a p2b dA dB pA pB pC pD
              pairedcount skippedcount total
              old-cmdecho)

  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if (and msg (not (member msg '("Function cancelled" "quit / exit abort"))))
      (princ (strcat "\nDWY error: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (princ "\nDWY - select broad window of candidate driveway edge-line LINE/LWPOLYLINE entities: ")
  (setq ss (ssget (list (cons 0 "LINE,LWPOLYLINE"))))

  (if (not ss)
    (progn (princ "\nNo qualifying entities selected.") (setvar "CMDECHO" old-cmdecho) (princ))
    (progn
      (setq recs nil)
      (setq n (sslength ss))
      (setq i 0)
      (while (< i n)
        (setq rec (_DWY:analyze (ssname ss i)))
        (if rec (setq recs (cons rec recs)))
        (setq i (1+ i))
      )
      (setq total (length recs))

      (setq used nil)
      (setq pairs nil)

      (setq best T)
      (while best
        (setq best nil bestpair nil bestclass nil)
        (setq recs (vl-remove-if '(lambda (r) (member (car r) used)) recs))

        (foreach r1 recs
          (if (not (member (car r1) used))
            (foreach r2 recs
              (if (and (not (eq r1 r2))
                       (not (member (car r2) used)))
                (progn
                  (setq cls (_DWY:classify r1 r2))
                  (if (and cls
                           (or (null bestclass) (_DWY:outranks cls bestclass)))
                    (progn
                      (setq bestclass cls)
                      (setq best T)
                      (setq bestpair (cons r1 r2))
                    )
                  )
                )
              )
            )
          )
        )

        (if bestpair
          (progn
            (setq pairs (cons bestpair pairs))
            (setq used (cons (car (car bestpair)) used))
            (setq used (cons (car (cdr bestpair)) used))
          )
          (setq best nil)
        )
      )

      (setq pairedcount 0)
      (foreach pr pairs
        (setq rec1 (car pr) rec2 (cdr pr))
        (setq p1a (nth 1 rec1) p1b (nth 2 rec1))
        (setq p2a (nth 1 rec2) p2b (nth 2 rec2))

        (setq dA (distance p1a p2a))
        (setq dB (distance p1a p2b))

        (if (< dA dB)
          (progn (setq pA p1a pB p2a) (setq pC p1b pD p2b))
          (progn (setq pA p1a pB p2b) (setq pC p1b pD p2a))
        )

        (entmakex (list (cons 0 "LWPOLYLINE") (cons 100 "AcDbEntity") (cons 100 "AcDbPolyline")
                        (cons 90 2) (cons 70 0)
                        (cons 10 (list (car pA) (cadr pA)))
                        (cons 10 (list (car pD) (cadr pD)))
        ))
        (entmakex (list (cons 0 "LWPOLYLINE") (cons 100 "AcDbEntity") (cons 100 "AcDbPolyline")
                        (cons 90 2) (cons 70 0)
                        (cons 10 (list (car pB) (cadr pB)))
                        (cons 10 (list (car pC) (cadr pC)))
        ))

        (setq pairedcount (1+ pairedcount))
      )

      (setq skippedcount (- total (* 2 pairedcount)))
      (princ (strcat "\nDWY complete: " (itoa total) " candidate(s) analyzed, "
                     (itoa pairedcount) " pair(s) connected, "
                     (itoa skippedcount) " unmatched."))
    )
  )

  (setvar "CMDECHO" old-cmdecho)
  (princ)
)

(if (null *PLDASH:DASH*) (setq *PLDASH:DASH* 2.0))

(if (null *PLDASH:GAP*)  (setq *PLDASH:GAP*  3.0))

(defun pldash:print-settings ( / )
  (princ "\n==== PLDASH SETTINGS ====")
  (princ (strcat "\n  D  Dash length : " (rtos *PLDASH:DASH* 2 2) "'"))
  (princ (strcat "\n  G  Gap length  : " (rtos *PLDASH:GAP* 2 2) "'"))
  (princ "\n  Q  Done")
)

(defun pldash:show-settings ( / kw newval)
  (setq kw nil)
  (while (/= kw "Q")
    (pldash:print-settings)
    (initget "D G Q")
    (setq kw (getkword "Option [D/G/Q] <Q>: "))
    (if (null kw) (setq kw "Q"))
    (cond
      ((= kw "D")
       (initget 6)
       (setq newval (getdist (strcat "Dash length <" (rtos *PLDASH:DASH* 2 2) "'>: ")))
       (if newval (setq *PLDASH:DASH* newval))
      )
      ((= kw "G")
       (initget 6)
       (setq newval (getdist (strcat "Gap length <" (rtos *PLDASH:GAP* 2 2) "'>: ")))
       (if newval (setq *PLDASH:GAP* newval))
      )
    )
  )
)

(defun c:PLDASHCFG ( / )
  (pldash:show-settings)
  (princ)
)

(defun pldash:process-one (ent / eps total period k slack pad i
                             startdist enddist ptstart ptend cp sp ep count)
  (setq eps 1e-6)
  (setq total (vlax-curve-getDistAtParam ent (vlax-curve-getEndParam ent)))
  (setq period (+ *PLDASH:DASH* *PLDASH:GAP*))
  (if (< total (- *PLDASH:DASH* eps))
    (progn
      (princ (strcat "\n  Skipped (length " (rtos total 2 2)
                     "' shorter than dash length " (rtos *PLDASH:DASH* 2 2)
                     "')  handle=" (cdr (assoc 5 (entget ent)))))
      0
    )
    (progn
      (setq k (fix (+ (/ (+ total *PLDASH:GAP*) period) eps)))
      (if (< k 1) (setq k 1))
      (setq slack (- total (+ (* k *PLDASH:DASH*) (* (1- k) *PLDASH:GAP*))))
      (setq pad (/ slack 2.0))
      (setq count 0 i 0)
      (while (< i k)
        (setq startdist (+ pad (* i period)))
        (setq enddist   (+ startdist *PLDASH:DASH*))
        (setq ptstart (vlax-curve-getPointAtDist ent startdist))
        (setq ptend   (vlax-curve-getPointAtDist ent enddist))
        (command "_.COPY" ent "" '(0.0 0.0 0.0) '(0.0 0.0 0.0))
        (setq cp (entlast))
        (setq sp (vlax-curve-getStartPoint cp))
        (setq ep (vlax-curve-getEndPoint cp))
        (if (> (- total enddist) eps)
          (command "_.BREAK" cp "_F" ptend ep)
        )
        (if (> startdist eps)
          (command "_.BREAK" cp "_F" sp ptstart)
        )
        (setq count (1+ count))
        (setq i (1+ i))
      )
      (entdel ent)
      count
    )
  )
)

(defun c:PLDASH ( / *error* kw ss done old-cmdecho old-selcycle n i ent placed skipped)
  (defun *error* (msg)
    (if old-selcycle (setvar "SELECTIONCYCLING" old-selcycle))
    (if old-cmdecho  (setvar "CMDECHO" old-cmdecho))
    (if (and msg (not (member msg '("Function cancelled" "quit / exit abort"))))
      (princ (strcat "\nPLDASH ERROR: " msg))
    )
    (princ)
  )

  (setq ss (ssget "_I" '((0 . "LWPOLYLINE"))))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect polyline(s) to dash: ")
      (setq ss (ssget '((0 . "LWPOLYLINE"))))
    )
  )

  (if (or (null ss) (= (sslength ss) 0))
    (princ "\nPLDASH: nothing selected.")
    (progn
      (setq done nil)
      (while (not done)
        (initget "S")
        (setq kw (getkword (strcat "\nPattern: dash=" (rtos *PLDASH:DASH* 2 2)
                                    "'  gap=" (rtos *PLDASH:GAP* 2 2)
                                    "'.  Enter to confirm, or S for settings: ")))
        (if (= kw "S")
          (pldash:show-settings)
          (setq done T)
        )
      )

      (setq old-cmdecho  (getvar "CMDECHO"))
      (setq old-selcycle (getvar "SELECTIONCYCLING"))
      (setvar "CMDECHO" 0)
      (setvar "SELECTIONCYCLING" 0)

      (setq n (sslength ss) placed 0 skipped 0 i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (if (> (pldash:process-one ent) 0)
          (setq placed (1+ placed))
          (setq skipped (1+ skipped))
        )
        (setq i (1+ i))
      )

      (setvar "CMDECHO" old-cmdecho)
      (setvar "SELECTIONCYCLING" old-selcycle)

      (princ (strcat "\nPLDASH done.  " (itoa placed) " polyline(s) converted, "
                     (itoa skipped) " skipped (too short)."))
    )
  )
  (princ)
)

(defun c:RCURVE ( / old-error old-selcycle old-cmdecho undo-open
                    rc-sp rc-ep rc-xdir rc-tanang rc-raw-dx rc-raw-dy
                    rc-dx rc-dy rc-hx rc-hy rc-R rc-sign
                    rc-c1 rc-c2 rc-prc
                    rc-a1-s rc-a1-e rc-a2-s rc-a2-e
                    rc-ang1a rc-ang1b rc-ang2a rc-ang2b
                    rc-arc1-end rc-arc2-start rc-gap rc-joinset
                    arc1-ent arc2-ent rc-join-ok)

  (setq old-error    *error*
        old-cmdecho  (getvar "CMDECHO")
        old-selcycle (getvar "SELECTIONCYCLING")
        undo-open     nil)
  (defun *error* (msg)
    (if undo-open
      (progn
        (vl-catch-all-apply 'command-s (list "_.UNDO" "_END"))
        (setq undo-open nil)))
    (setvar "SELECTIONCYCLING" old-selcycle)
    (setvar "CMDECHO" old-cmdecho)
    (setq *error* old-error)
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nRCURVE error: " msg))
    )
    (princ)
  )

  (setq rc-sp (getpoint "\nReverse curve start point (tangent = current UCS X-axis): "))
  (if (not rc-sp)
    (progn (princ "\nCancelled.") (exit))
  )
  (setq rc-ep (getpoint rc-sp "\nReverse curve end point: "))
  (if (not rc-ep)
    (progn (princ "\nCancelled.") (exit))
  )

  (setq rc-sp (trans rc-sp 1 0)
        rc-ep (trans rc-ep 1 0)
  )

  (setq rc-xdir (trans '(1.0 0.0 0.0) 1 0 t))
  (setq rc-tanang (atan (cadr rc-xdir) (car rc-xdir)))

  (setq rc-raw-dx (- (car rc-ep) (car rc-sp))
        rc-raw-dy (- (cadr rc-ep) (cadr rc-sp))
        rc-dx ( + (* rc-raw-dx (cos (- rc-tanang))) (* (- rc-raw-dy) (sin (- rc-tanang))))
        rc-dy ( + (* rc-raw-dx (sin (- rc-tanang))) (* rc-raw-dy (cos (- rc-tanang))))
  )

  (if (equal rc-dy 0.0 1e-8)
    (progn
      (princ "\nEnd point has zero perpendicular offset from start along the UCS X-axis - not a curve (straight line). Aborted.")
      (setq *error* old-error)
      (exit)
    )
  )

  (setq rc-hx  (/ rc-dx 2.0)
        rc-hy  (/ rc-dy 2.0)
        rc-R   (abs (/ (+ (* rc-hx rc-hx) (* rc-hy rc-hy)) (* 2.0 rc-hy)))
        rc-sign (if (> rc-dy 0.0) 1.0 -1.0)
  )

  (setq rc-c1  (dc-rc:local-to-wcs 0.0 (* rc-sign rc-R) rc-sp rc-tanang)
        rc-c2  (dc-rc:local-to-wcs rc-dx (- rc-dy (* rc-sign rc-R)) rc-sp rc-tanang)
        rc-prc (dc-rc:local-to-wcs rc-hx rc-hy rc-sp rc-tanang)
  )

  (setq rc-a1-s (angle (list (car rc-c1) (cadr rc-c1)) (list (car rc-sp) (cadr rc-sp)))
        rc-a1-e (angle (list (car rc-c1) (cadr rc-c1)) (list (car rc-prc) (cadr rc-prc)))
        rc-a2-s (angle (list (car rc-c2) (cadr rc-c2)) (list (car rc-prc) (cadr rc-prc)))
        rc-a2-e (angle (list (car rc-c2) (cadr rc-c2)) (list (car rc-ep) (cadr rc-ep)))
  )

  (setq rc-ang1a (min rc-a1-s rc-a1-e)  rc-ang1b (max rc-a1-s rc-a1-e)
        rc-ang2a (min rc-a2-s rc-a2-e)  rc-ang2b (max rc-a2-s rc-a2-e)
  )

  (setvar "CMDECHO" 0)
  (command "_.UNDO" "_BEGIN")
  (setq undo-open t)

  (setq arc1-ent
    (entmakex
      (list
        (cons 0 "ARC")
        (cons 8 (getvar "CLAYER"))
        (cons 10 rc-c1)
        (cons 40 rc-R)
        (cons 50 rc-ang1a)
        (cons 51 rc-ang1b)
        (cons 210 '(0.0 0.0 1.0))
      )
    )
  )
  (setq arc2-ent
    (entmakex
      (list
        (cons 0 "ARC")
        (cons 8 (getvar "CLAYER"))
        (cons 10 rc-c2)
        (cons 40 rc-R)
        (cons 50 rc-ang2a)
        (cons 51 rc-ang2b)
        (cons 210 '(0.0 0.0 1.0))
      )
    )
  )

  (if (and arc1-ent arc2-ent)
    (progn

      (setq rc-arc1-end
        (list (+ (car rc-c1) (* rc-R (cos rc-a1-e)))
              (+ (cadr rc-c1) (* rc-R (sin rc-a1-e))))
        rc-arc2-start
        (list (+ (car rc-c2) (* rc-R (cos rc-a2-s)))
              (+ (cadr rc-c2) (* rc-R (sin rc-a2-s))))
        rc-gap (distance rc-arc1-end rc-arc2-start)
      )
      (if (> rc-gap 1e-6)
        (princ (strcat "\n  WARNING: arc endpoints " (rtos rc-gap 2 8)
                       " apart at the PRC - construction error, join may fail or leave a gap."))
      )
      (setq rc-joinset (ssadd))
      (ssadd arc2-ent rc-joinset)
      (setvar "SELECTIONCYCLING" 0)

      (command "_.PEDIT" arc1-ent "" "_J" rc-joinset "" "")
      (setvar "SELECTIONCYCLING" old-selcycle)

      (setq rc-join-ok
        (and (entget arc1-ent)
             (= (cdr (assoc 0 (entget arc1-ent))) "LWPOLYLINE")
             (not (entget arc2-ent))
        )
      )
      (if rc-join-ok
        (princ (strcat "\n  R = " (rtos rc-R 2 4) "   Sweep (each arc) = "
                       (rtos (* (/ (abs (- rc-a1-e rc-a1-s)) pi) 180.0) 2 2) " deg"
                       "\n  RCURVE complete - reverse curve joined into a single polyline."))
        (princ "\n  WARNING: JOIN did not produce a single polyline -- arc1/arc2 left as drawn, verify and join manually.")
      )
    )
    (princ "\nArc creation failed (degenerate geometry) - nothing drawn.")
  )

  (command "_.UNDO" "_END")
  (setq undo-open nil)

  (setvar "SELECTIONCYCLING" old-selcycle)
  (setvar "CMDECHO" old-cmdecho)
  (setq *error* old-error)
  (princ)
)

(defun dc-rc:local-to-wcs (lx ly sp tanang)
  (list (+ (car sp) (- (* lx (cos tanang)) (* ly (sin tanang))))
        (+ (cadr sp) (+ (* lx (sin tanang)) (* ly (cos tanang))))
        0.0)
)

(defun c:EASYCREATE ( / cmds aliases kw n hit)
  (setq cmds '("GDL" "GDLCFG" "GORE" "GORECFG" "PLDASH" "PLDASHCFG" "DWY" "RCURVE"))
  (setq aliases '())
  (princ "\n==================================================================")
  (princ "\n EASYCREATE  |  GEOMETRY CREATION")
  (princ "\n==================================================================")
  (princ "\n LINES")
  (princ "\n    1  GDL ........ Cross-lines along a baseline")
  (princ "\n    2  GDLCFG ..... GDL settings")
  (princ "\n    3  GORE ....... Diagonal hatch marks")
  (princ "\n    4  GORECFG .... GORE settings")
  (princ "\n    5  PLDASH ..... Polyline to dashes")
  (princ "\n    6  PLDASHCFG .. PLDASH settings")
  (princ "\n    7  DWY ........ Connect edge pairs with an X")
  (princ "\n CURVES")
  (princ "\n    8  RCURVE ..... Reverse curve between two points")
  (princ "\n------------------------------------------------------------------")
  (setq kw (strcase (vl-string-trim " " (getstring "\nNumber or command name <exit>: "))))
  (cond
    ((= kw "") (setq hit nil))
    ((and (= kw (itoa (setq n (atoi kw)))) (> n 0) (<= n (length cmds)))
     (setq hit (nth (1- n) cmds)))
    ((member kw cmds) (setq hit kw))
    ((assoc kw aliases) (setq hit (cdr (assoc kw aliases))))
    (T (princ (strcat "\n" kw " is not on the EASYCREATE menu.")))
  )
  (if hit
    (progn
      (princ (strcat "\n" hit))
      (eval (list (read (strcat "C:" hit))))
    )
  )
  (princ)
)

(defun c:EASYCR () (c:EASYCREATE))

(princ "\nEASYCREATE loaded. Type EASYCREATE for the menu.")
(princ)
