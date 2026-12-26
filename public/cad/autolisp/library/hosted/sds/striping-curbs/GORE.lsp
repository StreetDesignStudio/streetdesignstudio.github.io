;;; GORE.lsp
;;;
;;; Places diagonal marks at a set spacing along a two-point baseline,
;;; with a live preview. Marks can extend to the nearest edges.
;;;
;;; Use it: Hatch a painted median or gore area with diagonal lines
;;; that reach its edges.
;;;
;;; Command: GORE
;;; Settings: GORECFG (included in this file)
;;; From the EASYCREATE suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (null *GORE:ANGLE*)   (setq *GORE:ANGLE*   45.0))

(if (null *GORE:LENGTH*)  (setq *GORE:LENGTH*  2.0))

(if (null *GORE:OFFSET*)  (setq *GORE:OFFSET*  20.0))

(if (null *GORE:EXTEND*)  (setq *GORE:EXTEND*  T))

(if (null *GORE:EXTEND-MINDIST*) (setq *GORE:EXTEND-MINDIST* 10.0))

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

(princ "\nGORE loaded. Type GORE to run it.")
(princ)
