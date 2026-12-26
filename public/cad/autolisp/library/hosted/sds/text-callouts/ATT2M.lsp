;;; ATT2M.lsp
;;;
;;; Copies block attribute values into new MText objects. The block is
;;; not changed. One value lets you place it with a preview; several
;;; are placed at their own positions.
;;;
;;; Use it: Pull an attribute value out as plain text, such as a code
;;; on a tag, without exploding the block.
;;;
;;; Command: ATT2M
;;; From the EASYTEXT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun RC:defaults ()
  (if (null *rc:removecol*)     (setq *rc:removecol* 3))
  (if (null *rc:installcol*)    (setq *rc:installcol* 3))
  (if (null *rc:mask*)          (setq *rc:mask* T))
  (if (null *rc:outtype*)       (setq *rc:outtype* "Mleader"))
  (if (null *rc:skiprotate*)    (setq *rc:skiprotate* T))
  (if (null *rc:preview*)       (setq *rc:preview* T))
  (if (null *rc:mtextjust*)     (setq *rc:mtextjust* 5))
  (if (null *rc:deletesource*)  (setq *rc:deletesource* T))
  (if (null *rc:height*)        (setq *rc:height* (getvar "TEXTSIZE")))
  (if (null *rc:style*)         (setq *rc:style* (getvar "TEXTSTYLE")))
  (if (null *rc:maskoffset*)    (setq *rc:maskoffset* 1.33))
  (princ)
)

(defun RC:maskoffset ()
  *rc:maskoffset*
)

(defun ATT2M:defaults ()
  (if (null *att2m:ht*)    (setq *att2m:ht* 3.5))
  (if (null *att2m:style*) (setq *att2m:style* (getvar "TEXTSTYLE")))
  (if (null *att2m:just*)  (setq *att2m:just* 5))
  (if (null *att2m:mask*)  (setq *att2m:mask* T))
  (princ)
)

(defun att2m:readone (ad / s p)
  (setq s (cdr (assoc 1 ad)))
  (setq p (cdr (assoc 10 ad)))
  (if (and s (/= s "") p) (cons s (trans p 0 0)) nil)
)

(defun att2m:collect ( / ss)
  (setq ss (ssget "_I" '((0 . "INSERT,ATTRIB"))))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect blocks with attributes, or individual ATTRIB entities, then Enter: ")
      (setq ss (ssget '((0 . "INSERT,ATTRIB"))))
    )
  )
  ss
)

(defun att2m:collectpairs (ss / i n ent ed etype e pairs pr)
  (setq pairs '() n (sslength ss) i 0)
  (while (< i n)
    (setq ent (ssname ss i) ed (entget ent) etype (cdr (assoc 0 ed)))
    (cond
      ((= etype "INSERT")
       (if (= 1 (cdr (assoc 66 ed)))
         (progn
           (setq e (entnext ent))
           (while (and e (= "ATTRIB" (cdr (assoc 0 (entget e)))))
             (setq pr (att2m:readone (entget e)))
             (if pr (setq pairs (append pairs (list pr)))
               (princ "\nATT2M: one attribute blank -- skipped."))
             (setq e (entnext e))
           )
         )
       ))
      ((= etype "ATTRIB")
       (setq pr (att2m:readone ed))
       (if pr (setq pairs (append pairs (list pr)))
         (princ "\nATT2M: one attribute blank -- skipped.")))
      (t
       (princ (strcat "\nATT2M: skipped non-block/non-attribute entity (" etype ").")))
    )
    (setq i (1+ i))
  )
  pairs
)

(defun att2m:textwidth (str ht stylename / p1p2)
  (setq p1p2
    (textbox
      (list
        (cons 0 "TEXT")
        (cons 1 str)
        (cons 40 ht)
        (cons 7 stylename)
      )
    )
  )
  (- (car (cadr p1p2)) (car (car p1p2)))
)

(defun att2m:makemtext (inswcs str ht stylename mask just / w refpad refW dxf ename eobj)
  (setq w (att2m:textwidth str ht stylename))
  (setq refpad (* ht 0.3))
  (setq refW (+ w refpad))
  (setq dxf
    (list
      (cons 0   "MTEXT")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbMText")
      (cons 10  inswcs)
      (cons 40  ht)
      (cons 41  refW)
      (cons 71  just)
      (cons 50  0.0)
      (cons 7   stylename)
      (cons 1   str)
    )
  )
  (if mask
    (setq dxf (append dxf (list (cons 90 3) (cons 45 (RC:maskoffset)))))
  )
  (setq ename (entmakex dxf))
  (if (and ename mask)
    (progn
      (setq eobj (vlax-ename->vla-object ename))
      (vla-put-BackgroundFill eobj :vlax-true)
    )
  )
  ename
)

(defun att2m:pickwithpreview (prompt str ht stylename just / grdata curpt prevpt boxw boxh halfh p1 p2 p3 p4 result xoff)
  (setq boxw (att2m:textwidth str ht stylename)
        boxh ht
  )
  (setq halfh (/ boxh 2.0))
  (setq xoff
    (cond
      ((= just 5) (/ boxw -2.0))
      ((= just 6) (- boxw))
      (T 0.0)
    )
  )
  (princ (strcat "\n" prompt))
  (setq prevpt nil result nil)
  (while
    (progn
      (setq grdata (grread t 15 0))
      (cond
        ((= (car grdata) 5)
          (setq curpt (cadr grdata))
          (if prevpt
            (progn
              (setq p1 (list (+ (car prevpt) xoff) (- (cadr prevpt) halfh) 0.0)
                    p2 (list (+ (car prevpt) xoff boxw) (- (cadr prevpt) halfh) 0.0)
                    p3 (list (+ (car prevpt) xoff boxw) (+ (cadr prevpt) halfh) 0.0)
                    p4 (list (+ (car prevpt) xoff) (+ (cadr prevpt) halfh) 0.0)
              )
              (grdraw p1 p2 0) (grdraw p2 p3 0) (grdraw p3 p4 0) (grdraw p4 p1 0)
            )
          )
          (setq p1 (list (+ (car curpt) xoff) (- (cadr curpt) halfh) 0.0)
                p2 (list (+ (car curpt) xoff boxw) (- (cadr curpt) halfh) 0.0)
                p3 (list (+ (car curpt) xoff boxw) (+ (cadr curpt) halfh) 0.0)
                p4 (list (+ (car curpt) xoff) (+ (cadr curpt) halfh) 0.0)
          )
          (grdraw p1 p2 7) (grdraw p2 p3 7) (grdraw p3 p4 7) (grdraw p4 p1 7)
          (setq prevpt curpt)
          t
        )
        ((= (car grdata) 3)
          (setq curpt (cadr grdata))
          (if prevpt
            (progn
              (setq p1 (list (+ (car prevpt) xoff) (- (cadr prevpt) halfh) 0.0)
                    p2 (list (+ (car prevpt) xoff boxw) (- (cadr prevpt) halfh) 0.0)
                    p3 (list (+ (car prevpt) xoff boxw) (+ (cadr prevpt) halfh) 0.0)
                    p4 (list (+ (car prevpt) xoff) (+ (cadr prevpt) halfh) 0.0)
              )
              (grdraw p1 p2 0) (grdraw p2 p3 0) (grdraw p3 p4 0) (grdraw p4 p1 0)
            )
          )
          (setq result curpt)
          nil
        )
        (t t)
      )
    )
  )
  result
)

(defun ET:cmd-ATT2M ( / ss pairs n ins result total pr str pt)
  (ATT2M:defaults)
  (RC:defaults)

  (setq ss (att2m:collect))
  (if (null ss)
    (progn (princ "\nNothing selected.") (exit))
  )

  (setq pairs (att2m:collectpairs ss))
  (setq n (length pairs))
  (if (< n 1)
    (progn (princ "\nNo usable attribute values found. Aborted.") (exit))
  )

  (cond

    ((= n 1)
      (setq str (car (car pairs)))
      (princ (strcat "\n  1 attribute value collected."))
      (setq ins (att2m:pickwithpreview "Specify insertion point: " str *att2m:ht* *att2m:style* *att2m:just*))
      (if (not ins)
        (progn (princ "\nNo point given. Aborted -- nothing placed.") (exit))
      )
      (setq result (att2m:makemtext (trans ins 1 0) str *att2m:ht* *att2m:style* *att2m:mask* *att2m:just*))
      (if result
        (progn
          (princ "\n>> MTEXT PLACED FROM ATTRIBUTE VALUE <<")
          (princ (strcat "\n  Layer: " (getvar "CLAYER") ", rotation: 0 deg."))
          (princ "\n  Source attribute/block unchanged.")
        )
        (princ "\nMTEXT creation failed. Nothing placed.")
      )
    )

    (T
      (setq total 0)
      (foreach pr pairs
        (setq str (car pr) pt (cdr pr))
        (setq result (att2m:makemtext pt str *att2m:ht* *att2m:style* *att2m:mask* *att2m:just*))
        (if result (setq total (1+ total)))
      )
      (princ (strcat "\n>> " (itoa total) " OF " (itoa n) " MTEXT LABEL(S) AUTO-PLACED (one per attribute, at its own point) <<"))
      (princ (strcat "\n  Layer: " (getvar "CLAYER") ", rotation: 0 deg."))
      (princ "\n  Source attribute(s)/block(s) unchanged.")
    )
  )
  (princ)
)

(defun c:ATT2M () (ET:guard 'ET:cmd-ATT2M))

(defun ET:guard (fn / *error* saved)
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

(princ "\nATT2M loaded. Type ATT2M to run it.")
(princ)
