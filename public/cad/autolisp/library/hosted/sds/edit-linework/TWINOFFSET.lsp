;;; TWINOFFSET.lsp
;;;
;;; Draws lines parallel to a picked baseline, on one or both sides.
;;; Pre-selected lines are offset at once.
;;;
;;; Use it: Draw both edges of a path or median from its centerline.
;;;
;;; Command: TWINOFFSET   Aliases: TWOFF
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (not (boundp '*TWOFF:DIST*)) (setq *TWOFF:DIST* 5.0))

(if (not (boundp '*TWOFF:SIDE*)) (setq *TWOFF:SIDE* "Both"))

(defun twoff:print-settings ( / )
  (princ "\n--- TWINOFFSET SETTINGS ---")
  (princ (strcat "\n  D  Offset distance, each side : " (rtos *TWOFF:DIST* 2 2) "'"))
  (princ (strcat "\n  S  Side(s) to draw            : " *TWOFF:SIDE* "  (Left/Right/Both)"))
  (princ "\n  Q  Done")
)

(defun twoff:show-settings ( / kw done newval newside)
  (setq done nil)
  (while (not done)
    (twoff:print-settings)
    (initget "D S Q")
    (setq kw (getkword "\nOption [D/S/Q] <Q>: "))
    (cond
      ((= kw "D")
       (initget 6)
       (setq newval (getdist (strcat "\nOffset distance, each side <" (rtos *TWOFF:DIST* 2 2) "'>: ")))
       (if newval (setq *TWOFF:DIST* newval))
      )
      ((= kw "S")
       (initget "Left Right Both")
       (setq newside (getkword (strcat "\nSide(s) to draw [Left/Right/Both] <" *TWOFF:SIDE* ">: ")))
       (if newside (setq *TWOFF:SIDE* newside))
      )
      ((or (null kw) (= kw "Q")) (setq done T))
    )
  )
)

(defun twoff:build-specs (pt1 pt2 / ang perpang specs)
  (setq pt1 (list (car pt1) (cadr pt1) 0.0))
  (setq pt2 (list (car pt2) (cadr pt2) 0.0))
  (setq ang     (angle pt1 pt2))
  (setq perpang (+ ang (/ pi 2.0)))
  (setq specs '())
  (if (member *TWOFF:SIDE* (list "Left" "Both"))
    (setq specs (append specs (list (list (polar pt1 perpang *TWOFF:DIST*) (polar pt2 perpang *TWOFF:DIST*)))))
  )
  (if (member *TWOFF:SIDE* (list "Right" "Both"))
    (setq specs (append specs (list (list (polar pt1 perpang (- *TWOFF:DIST*)) (polar pt2 perpang (- *TWOFF:DIST*))))))
  )
  specs
)

(defun twoff:filter-lines (ss / out i n ent)
  (setq out nil)
  (if ss
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (if (= (cdr (assoc 0 (entget ent))) "LINE")
          (setq out (cons ent out))
        )
        (setq i (1+ i))
      )
    )
  )
  (reverse out)
)

(defun twoff:auto-from-lines (lines / ent edata p1 p2 specs cnt)
  (setq cnt 0)
  (command-s "_.UNDO" "_BEGIN")
  (foreach ent lines
    (setq edata (entget ent))
    (setq p1 (trans (cdr (assoc 10 edata)) 0 1))
    (setq p2 (trans (cdr (assoc 11 edata)) 0 1))
    (setq specs (twoff:build-specs p1 p2))
    (foreach spec specs
      (ee:doline (nth 0 spec) (nth 1 spec) 256)
    )
    (setq cnt (1+ cnt))
  )
  (command-s "_.UNDO" "_END")
  cnt
)

(defun twoff:doone ( / pt1raw pt1 pt2 specs)
  (initget "S")
  (setq pt1raw (getpoint (strcat "\nPT1 (Enter to exit, S=settings) <offset "
                                 (rtos *TWOFF:DIST* 2 2) "', " *TWOFF:SIDE* ">: ")))
  (cond
    ((and pt1raw (= (type pt1raw) 'STR) (= pt1raw "S"))
     'settings
    )
    ((not pt1raw) nil)
    (t
     (progn
       (setq pt1 pt1raw)
       (setq pt2 (getpoint pt1 "\nPT2: "))
       (if pt2
         (progn
           (setq specs (twoff:build-specs pt1 pt2))

           (setq *twoff-undo-open* t)
           (command-s "_.UNDO" "_BEGIN")

           (foreach spec specs
             (ee:doline (nth 0 spec) (nth 1 spec) 256)
           )

           (command-s "_.UNDO" "_END")
           (setq *twoff-undo-open* nil)
           (princ (strcat "\nPlaced " (itoa (length specs)) " offset line(s), "
                          (rtos *TWOFF:DIST* 2 2) "' (" *TWOFF:SIDE* ")."))
           t
         )
         nil
       )
     )
    )
  )
)

(defun c:TWINOFFSET ( / *error* saved-sc saved-osmode saved-cmdecho result
                        ss lines linecount)

  (defun *error* (msg)
    (if *twoff-undo-open* (progn (command-s "_.UNDO" "_END") (setq *twoff-undo-open* nil)))
    (if saved-osmode  (setvar "OSMODE" saved-osmode))
    (if saved-sc      (setvar "SELECTIONCYCLING" saved-sc))
    (if saved-cmdecho (setvar "CMDECHO" saved-cmdecho))
    (if (and msg (not (member msg '("Function cancelled" "quit / exit abort"))))
      (princ (strcat "TWINOFFSET ERROR: " msg))
    )
    (princ)
  )

  (setq saved-sc      (getvar "SELECTIONCYCLING"))
  (setq saved-osmode  (getvar "OSMODE"))
  (setq saved-cmdecho (getvar "CMDECHO"))
  (setq *twoff-undo-open* nil)

  (setq ss (ssget "_I"))
  (if ss (sssetfirst nil nil))
  (setq lines (if ss (twoff:filter-lines ss) nil))

  (if lines
    (progn
      (setq linecount (twoff:auto-from-lines lines))
      (princ (strcat "\nTWINOFFSET: " (itoa linecount) " pre-selected LINE(s) auto-offset at "
                     (rtos *TWOFF:DIST* 2 2) "' (" *TWOFF:SIDE* ")."))
    )
    (progn
      (setvar "SELECTIONCYCLING" 0)
      (setvar "CMDECHO" 0)
      (setvar "OSMODE" 1)

      (while
        (progn
          (setq result (twoff:doone))
          (if (equal result 'settings)
            (progn (twoff:show-settings) t)
            result
          )
        )
      )

      (setvar "OSMODE" saved-osmode)
      (setvar "SELECTIONCYCLING" saved-sc)
      (setvar "CMDECHO" saved-cmdecho)
    )
  )

  (princ)
)

(defun ee:doline (start end clr / dxf normal wp1 wp2 elev)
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

(defun c:TWOFF () (c:TWINOFFSET))

(princ "\nTWINOFFSET loaded. Type TWINOFFSET to run it.")
(princ)
