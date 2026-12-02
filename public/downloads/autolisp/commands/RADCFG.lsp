;;; RADCFG.lsp
;;;
;;; Settings for RADTAG, RADPICK and XRADPICK.
;;;
;;; Use it: Set once to your label format and filters.
;;;
;;; Command: RADCFG
;;; From the EASYANNO suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *RTG-MAX-RADIUS* nil)

(setq *RTG-OMIT-RADII* nil)

(setq *RTG-PLACEMODE*  "Auto")

(setq *RTG-AUTO-LOGIC* "OR")

(setq *RADCFG-TABLE*
  (list
    '(*RTG-MIN-RADIUS*        3.0   "Min radius (skip <)")
    '(*RTG-MIN-LENGTH*        0.1   "Min arc segment length")
    '(*RTG-OFFSET-DIST*       0.5   "Offset distance (used when Offset-style)")
    '(*RTG-AUTO-LEN-THRESH*  20.0   "Auto: offset if segment length <")
    '(*RTG-AUTO-RAD-THRESH*  30.0   "Auto: offset if radius <")
    '(*RTG-LARGE-R-THRESH*  200.0   "Large-radius flip threshold (offset toward center above)")
  )
)

(setq *RTG-MIN-RADIUS* 3.0)

(setq *RTG-MIN-LENGTH* 0.1)

(setq *RTG-OFFSET-DIST* 0.5)

(setq *RTG-AUTO-LEN-THRESH* 20.0)

(setq *RTG-AUTO-RAD-THRESH* 30.0)

(setq *RTG-LARGE-R-THRESH* 200.0)

(defun _RTG:omitstr ( / s)
  (setq s "")
  (foreach v *RTG-OMIT-RADII*
    (setq s (strcat s (if (= s "") "" ",") (rtos v 2 0))))
  s
)

(defun _RTG:parselist (str / parts cur out ch)
  (setq out '() cur "" parts '())
  (setq str (strcat str ","))
  (setq ch 1)
  (while (<= ch (strlen str))
    (setq parts (cons (substr str ch 1) parts))
    (setq ch (1+ ch)))
  (setq parts (reverse parts))
  (foreach c parts
    (if (= c ",")
      (progn
        (if (/= cur "") (setq out (cons (atof cur) out)))
        (setq cur ""))
      (setq cur (strcat cur c))))
  (reverse out)
)

(defun _RADCFG:show ( / i)
  (setq i 1)
  (princ "\n  -- RADTAG config --")
  (foreach row *RADCFG-TABLE*
    (princ (strcat "\n  " (itoa i) ". " (caddr row)
                   "  =  " (rtos (eval (car row)) 2 3)))
    (setq i (1+ i)))
  (princ (strcat "\n  " (itoa i) ". Max radius (skip >)  =  "
                 (if *RTG-MAX-RADIUS* (rtos *RTG-MAX-RADIUS* 2 0) "none")))
  (setq i (1+ i))
  (princ (strcat "\n  " (itoa i) ". Omit set  =  {" (_RTG:omitstr) "}"))
  (setq i (1+ i))
  (princ (strcat "\n  " (itoa i) ". Placement mode  =  " *RTG-PLACEMODE*
                 "  (Auto / OnLine / Offset)"))
  (setq i (1+ i))
  (princ (strcat "\n  " (itoa i) ". Auto combine logic  =  " *RTG-AUTO-LOGIC*
                 "  (AND / OR)"))
  (princ "\n  (0 = done,  -1 = reset all)")
)

(defun c:RADCFG ( / done pick n row cur new kw instr maxrow omitrow moderow logicrow)
  (setq done nil n (length *RADCFG-TABLE*)
        maxrow   (+ n 1)
        omitrow  (+ n 2)
        moderow  (+ n 3)
        logicrow (+ n 4))
  (while (not done)
    (_RADCFG:show)
    (setq pick (getint (strcat "\nEdit which [1-" (itoa logicrow)
                               ", -1=reset, 0=done]: ")))
    (cond
      ((or (null pick) (= pick 0)) (setq done T))
      ((= pick -1)
       (foreach row *RADCFG-TABLE* (set (car row) (cadr row)))
       (setq *RTG-MAX-RADIUS*  nil
             *RTG-OMIT-RADII*  nil
             *RTG-PLACEMODE*   "Auto"
             *RTG-AUTO-LOGIC*  "OR")
       (princ "\n  All values reset to defaults."))
      ((= pick maxrow)
       (initget 4)
       (setq instr (getdist (strcat "\n  Max radius, blank=unchanged, 0=clear to none <"
                                    (if *RTG-MAX-RADIUS* (rtos *RTG-MAX-RADIUS* 2 0) "none")
                                    ">: ")))
       (cond
         ((null instr) (princ "\n  Unchanged."))
         ((= instr 0.0) (setq *RTG-MAX-RADIUS* nil) (princ "\n  Cleared to none."))
         (T (setq *RTG-MAX-RADIUS* instr) (princ (strcat "\n  Set to " (rtos instr 2 0) ".")))
       ))
      ((= pick omitrow)
       (setq instr (getstring T (strcat "\n  Omit set, comma-separated <"
                                        (_RTG:omitstr) ">: ")))
       (setq *RTG-OMIT-RADII* (_RTG:parselist instr))
       (princ (strcat "\n  Set to {" (_RTG:omitstr) "}.")))
      ((= pick moderow)
       (initget "Auto OnLine Offset")
       (setq kw (getkword (strcat "\n  Placement mode [Auto/OnLine/Offset] <"
                                  *RTG-PLACEMODE* ">: ")))
       (if kw (setq *RTG-PLACEMODE* kw)))
      ((= pick logicrow)
       (initget "AND OR")
       (setq kw (getkword (strcat "\n  Auto combine logic [AND/OR] <"
                                  *RTG-AUTO-LOGIC* ">: ")))
       (if kw (setq *RTG-AUTO-LOGIC* kw)))
      ((and (>= pick 1) (<= pick n))
       (setq row (nth (1- pick) *RADCFG-TABLE*)
             cur (eval (car row))
             new (getreal (strcat "\n  " (caddr row)
                                  "  <" (rtos cur 2 3) ">: ")))
       (if new
         (progn (set (car row) new)
                (princ (strcat "\n  Set to " (rtos (eval (car row)) 2 3) ".")))
         (princ "\n  Unchanged.")))
      (T (princ "\n  Out of range."))
    )
  )
  (princ "\n  Config closed.")
  (princ)
)

(princ "\nRADCFG loaded. Type RADCFG to run it.")
(princ)
