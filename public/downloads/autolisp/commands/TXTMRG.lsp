;;; TXTMRG.lsp
;;;
;;; Merges TEXT, MTEXT and multileaders into one new masked MText, one
;;; source per line. Type R at the insertion prompt to rotate by two
;;; points first.
;;;
;;; Use it: Combine a stack of single-line notes into one editable,
;;; masked paragraph.
;;;
;;; Command: TXTMRG   Aliases: TXTM, TEXTMERGE
;;; Settings: TXTMRGCFG (included in this file)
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

(defun RC:stripcodes (s / out i ch len)
  (setq out "" i 1 len (strlen s))
  (while (<= i len)
    (setq ch (substr s i 1))
    (cond
      ((or (= ch "{") (= ch "}"))
        (setq i (1+ i))
      )
      ((and (= ch "\\") (<= (1+ i) len)
            (or (= (substr s (1+ i) 1) "P") (= (substr s (1+ i) 1) "p")))
        (setq out (strcat out "\n"))
        (setq i (+ i 2))
      )
      ((and (= ch "\\") (<= (1+ i) len)
            (or (= (substr s (1+ i) 1) "f") (= (substr s (1+ i) 1) "F")))
        (progn
          (setq i (+ i 2))
          (while (and (<= i len) (/= (substr s i 1) ";"))
            (setq i (1+ i))
          )
          (if (and (<= i len) (= (substr s i 1) ";"))
            (setq i (1+ i))
          )
        )
      )
      ((and (= ch "\\") (<= (1+ i) len))
        (progn
          (setq i (+ i 2))
          (while (and (<= i len)
                      (or (and (>= (ascii (substr s i 1)) 48) (<= (ascii (substr s i 1)) 57))
                          (= (substr s i 1) ".")))
            (setq i (1+ i))
          )
          (if (and (<= i len) (= (substr s i 1) ";"))
            (setq i (1+ i))
          )
        )
      )
      (T
        (setq out (strcat out ch))
        (setq i (1+ i))
      )
    )
  )
  out
)

(defun RC:splitlines (s / lines cur i len ch)
  (setq lines '() cur "" i 1 len (strlen s))
  (while (<= i len)
    (setq ch (substr s i 1))
    (if (= ch "\n")
      (progn (setq lines (append lines (list cur))) (setq cur ""))
      (setq cur (strcat cur ch))
    )
    (setq i (1+ i))
  )
  (setq lines (append lines (list cur)))
  lines
)

(defun RC:buildstring (mode topcolor bottomlines / s first)
  (if mode
    (progn
      (setq s (strcat "{\\C" (itoa topcolor) ";" mode "}"))
      (foreach ln bottomlines
        (setq s (strcat s "\\P" ln))
      )
    )
    (progn
      (setq first T)
      (setq s "")
      (foreach ln bottomlines
        (if first
          (progn (setq s ln) (setq first nil))
          (setq s (strcat s "\\P" ln))
        )
      )
    )
  )
  s
)

(defun RC:tag (ename mode / result)
  (if (and ename mode)
    (progn
      (if (not (tblsearch "APPID" "RCALLOUT"))
        (regapp "RCALLOUT")
      )
      (setq result
        (vl-catch-all-apply 'entmod
          (list (list (cons -1 ename)
                      (cons -3 (list (cons "RCALLOUT" (list (cons 1000 mode)))))))
        )
      )
      (if (vl-catch-all-error-p result)
        (princ (strcat "\n  [note] XDATA tag not written on this entity -- RCQTO will still find it by content match."))
      )
    )
  )
  ename
)

(defun RC:textwidth (str ht stylename / p1p2)
  (if (= str "")
    0.0
    (progn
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
  )
)

(defun RC:makemtext (ins ang mode topcolor bottomlines ht stylename mask just / content maxw w ln refW refpad dxf ename eobj inswcs)
  (setq inswcs (trans ins 1 0))
  (setq content (RC:buildstring mode topcolor bottomlines))
  (if mode
    (setq maxw (RC:textwidth mode ht stylename))
    (setq maxw (RC:textwidth (car bottomlines) ht stylename))
  )
  (foreach ln bottomlines
    (setq w (RC:textwidth ln ht stylename))
    (if (> w maxw) (setq maxw w))
  )
  (setq refpad (* ht 0.3))
  (setq refW (+ maxw refpad))
  (setq dxf
    (list
      (cons 0   "MTEXT")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbMText")
      (cons 10  inswcs)
      (cons 40  ht)
      (cons 41  refW)
      (cons 71  just)
      (cons 50  ang)
      (cons 7   stylename)
      (cons 1   content)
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
  (if ename (RC:tag ename mode))
  ename
)

(defun RC:readtext (ename / ed etype raw lines)
  (setq ed (entget ename))
  (setq etype (cdr (assoc 0 ed)))
  (setq lines
    (cond
      ((= etype "MTEXT")
        (setq raw (cdr (assoc 1 ed)))
        (RC:splitlines (RC:stripcodes raw))
      )
      ((= etype "TEXT")
        (setq raw (cdr (assoc 1 ed)))
        (list raw)
      )
      ((= etype "MULTILEADER")
        (setq raw (cdr (assoc 304 ed)))
        (if raw
          (RC:splitlines (RC:stripcodes raw))
          nil
        )
      )
      ((= etype "DIMENSION")
        (setq raw (cdr (assoc 1 ed)))
        (if (and raw (/= raw "") (/= raw " "))
          (RC:splitlines (RC:stripcodes raw))
          nil
        )
      )
      (T nil)
    )
  )
  (list etype lines)
)

(defun TXTMRG:defaults ()
  (if (not *txtmrg:init*)
    (setq *txtmrg:delete* T *txtmrg:init* T)
  )
  (princ)
)
(TXTMRG:defaults)

(defun c:TXTMRGCFG ( / kw)
  (TXTMRG:defaults)
  (princ "\n====================================")
  (princ "\n   TXTMRG SETTINGS")
  (princ "\n====================================")
  (princ (strcat "\n  D  Sources after merge  [" (if *txtmrg:delete* "DELETE" "KEEP") "]"))
  (princ "\n------------------------------------")
  (princ "\n  Q  Done, return to command")
  (princ "\n====================================")
  (initget "D Q")
  (setq kw (getkword "\nOption [D/Q] <Q>: "))
  (cond
    ((= kw "D")
      (setq *txtmrg:delete* (not *txtmrg:delete*))
      (princ (strcat "\n  TXTMRG sources after merge is now: " (if *txtmrg:delete* "DELETE" "KEEP")))
    )
  )
  (princ)
)

(defun TXTMRG:collect ( / ss)
  (setq ss (ssget "_I" '((0 . "TEXT,MTEXT,MULTILEADER"))))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect 1 or more TEXT, MTEXT, or MULTILEADER entities to merge/convert, then Enter: ")
      (setq ss (ssget '((0 . "TEXT,MTEXT,MULTILEADER"))))
    )
  )
  ss
)

(defun TXTMRG:gatherlines (ss / n i ename sourceinfo etype lines enames etypes bottomlines)
  (setq enames '() etypes '() bottomlines '())
  (setq n (sslength ss) i 0)
  (while (< i n)
    (setq ename (ssname ss i))
    (setq sourceinfo (RC:readtext ename))
    (setq etype (nth 0 sourceinfo))
    (setq lines (nth 1 sourceinfo))
    (cond
      ((not (member etype '("TEXT" "MTEXT" "MULTILEADER")))
        (princ (strcat "\n  Skipped one entity: unsupported type (" etype ")."))
      )
      ((not lines)
        (princ (strcat "\n  Skipped one " etype ": no usable text."))
      )
      (T
        (setq enames (append enames (list ename)))
        (setq etypes (append etypes (list etype)))
        (setq bottomlines (append bottomlines lines))
      )
    )
    (setq i (1+ i))
  )
  (list enames etypes bottomlines)
)

(defun TXTMRG:resolvelayer (enames / firstlyr lyr mismatch en)
  (setq mismatch nil)
  (setq firstlyr (cdr (assoc 8 (entget (car enames)))))
  (foreach en (cdr enames)
    (setq lyr (cdr (assoc 8 (entget en))))
    (if (/= lyr firstlyr) (setq mismatch T))
  )
  (if mismatch
    (progn
      (princ "\n  Source layers do not all match -- placing on CURRENT layer instead.")
      nil
    )
    firstlyr
  )
)

(defun TXTMRG:rotpt (pt cen ang / dx dy cosang sinang)
  (setq dx (- (car pt) (car cen)))
  (setq dy (- (cadr pt) (cadr cen)))
  (setq cosang (cos ang))
  (setq sinang (sin ang))
  (list
    (+ (car cen) (- (* dx cosang) (* dy sinang)))
    (+ (cadr cen) (+ (* dx sinang) (* dy cosang)))
    0.0
  )
)

(defun TXTMRG:pickwithpreviewrot (prompt ang topcolor bottomlines ht stylename just / grdata curpt prevpt boxw boxh halfh p1 p2 p3 p4 maxw w ln result xoff)
  (if (not *rc:preview*)
    (getpoint prompt)
    (progn
      (setq maxw (RC:textwidth (car bottomlines) ht stylename))
      (foreach ln bottomlines
        (setq w (RC:textwidth ln ht stylename))
        (if (> w maxw) (setq maxw w))
      )
      (setq boxw maxw
            boxh (* ht (length bottomlines))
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
                  (setq p1 (TXTMRG:rotpt (list (+ (car prevpt) xoff) (- (cadr prevpt) halfh) 0.0) prevpt ang)
                        p2 (TXTMRG:rotpt (list (+ (car prevpt) xoff boxw) (- (cadr prevpt) halfh) 0.0) prevpt ang)
                        p3 (TXTMRG:rotpt (list (+ (car prevpt) xoff boxw) (+ (cadr prevpt) halfh) 0.0) prevpt ang)
                        p4 (TXTMRG:rotpt (list (+ (car prevpt) xoff) (+ (cadr prevpt) halfh) 0.0) prevpt ang)
                  )
                  (grdraw p1 p2 0) (grdraw p2 p3 0) (grdraw p3 p4 0) (grdraw p4 p1 0)
                )
              )
              (setq p1 (TXTMRG:rotpt (list (+ (car curpt) xoff) (- (cadr curpt) halfh) 0.0) curpt ang)
                    p2 (TXTMRG:rotpt (list (+ (car curpt) xoff boxw) (- (cadr curpt) halfh) 0.0) curpt ang)
                    p3 (TXTMRG:rotpt (list (+ (car curpt) xoff boxw) (+ (cadr curpt) halfh) 0.0) curpt ang)
                    p4 (TXTMRG:rotpt (list (+ (car curpt) xoff) (+ (cadr curpt) halfh) 0.0) curpt ang)
              )
              (grdraw p1 p2 topcolor) (grdraw p2 p3 topcolor) (grdraw p3 p4 topcolor) (grdraw p4 p1 topcolor)
              (setq prevpt curpt)
              t
            )
            ((= (car grdata) 3)
              (setq curpt (cadr grdata))
              (if prevpt
                (progn
                  (setq p1 (TXTMRG:rotpt (list (+ (car prevpt) xoff) (- (cadr prevpt) halfh) 0.0) prevpt ang)
                        p2 (TXTMRG:rotpt (list (+ (car prevpt) xoff boxw) (- (cadr prevpt) halfh) 0.0) prevpt ang)
                        p3 (TXTMRG:rotpt (list (+ (car prevpt) xoff boxw) (+ (cadr prevpt) halfh) 0.0) prevpt ang)
                        p4 (TXTMRG:rotpt (list (+ (car prevpt) xoff) (+ (cadr prevpt) halfh) 0.0) prevpt ang)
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
  )
)

(defun TXTMRG:pickangle ( / rp1 rp2)
  (setq rp1 (getpoint "\nRotation - pick first point: "))
  (if (not rp1)
    nil
    (progn
      (setq rp2 (getpoint rp1 "\nPick second point: "))
      (if (not rp2)
        nil
        (angle rp1 rp2)
      )
    )
  )
)

(defun TXTMRG:getinsertion (gatemode bottomlines curht curstyle / ins rotang pk)
  (setq rotang 0.0)
  (cond
    (gatemode
      (setq rotang (TXTMRG:pickangle))
      (if (not rotang)
        (list nil 0.0)
        (progn
          (if *rc:preview*
            (setq ins (TXTMRG:pickwithpreviewrot "Specify insertion point: " rotang 7 bottomlines curht curstyle 5))
            (setq ins (getpoint "\nSpecify insertion point: "))
          )
          (list ins rotang)
        )
      )
    )
    (T
      (if *rc:preview*
        (progn
          (setq pk (TXTMRG:pickwithpreviewgated "Specify insertion point, or R to rotate: " 7 bottomlines curht curstyle 5))
          (cond
            ((= (car pk) "POINT")
              (list (cadr pk) 0.0)
            )
            ((= (car pk) "ROTATE")
              (setq rotang (TXTMRG:pickangle))
              (if (not rotang)
                (list nil 0.0)
                (progn
                  (setq ins (TXTMRG:pickwithpreviewrot "Specify insertion point: " rotang 7 bottomlines curht curstyle 5))
                  (list ins rotang)
                )
              )
            )
            (T (list nil 0.0))
          )
        )
        (progn
          (initget "R")
          (setq pk (getpoint "\nSpecify insertion point, or R to rotate: "))
          (cond
            ((and pk (= (type pk) 'STR) (= pk "R"))
              (setq rotang (TXTMRG:pickangle))
              (if (not rotang)
                (list nil 0.0)
                (progn
                  (setq ins (getpoint "\nSpecify insertion point: "))
                  (list ins rotang)
                )
              )
            )
            ((null pk) (list nil 0.0))
            (T (list pk 0.0))
          )
        )
      )
    )
  )
)

(defun TXTMRG:pickwithpreviewgated (prompt topcolor bottomlines ht stylename just / grdata curpt prevpt boxw boxh halfh p1 p2 p3 p4 maxw w ln result xoff code kbuf ch)
  (if (not *rc:preview*)
    (progn
      (initget "R")
      (setq kbuf (getpoint prompt))
      (if (and kbuf (= (type kbuf) 'STR) (= kbuf "R"))
        (list "ROTATE")
        (list "POINT" kbuf)
      )
    )
    (progn
      (setq maxw (RC:textwidth (car bottomlines) ht stylename))
      (foreach ln bottomlines
        (setq w (RC:textwidth ln ht stylename))
        (if (> w maxw) (setq maxw w))
      )
      (setq boxw maxw
            boxh (* ht (length bottomlines))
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
      (setq prevpt nil result nil kbuf "")
      (while
        (progn
          (setq grdata (grread t 15 0))
          (setq code (car grdata))
          (cond
            ((= code 5)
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
              (grdraw p1 p2 topcolor) (grdraw p2 p3 topcolor) (grdraw p3 p4 topcolor) (grdraw p4 p1 topcolor)
              (setq prevpt curpt)
              t
            )
            ((= code 3)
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
              (setq result (list "POINT" curpt))
              nil
            )
            ((= code 2)
              (setq ch (cadr grdata))
              (cond
                ((= ch 13)
                  (if (or (= (strcase kbuf) "R") (= (strcase kbuf) ""))
                    (progn
                      (if (= (strcase kbuf) "R")
                        (progn
                          (princ "\n")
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
                          (setq result (list "ROTATE"))
                          nil
                        )
                        t
                      )
                    )
                    (progn
                      (princ (strcat "\n  [\"" kbuf "\" not recognized -- expected R]"))
                      (setq kbuf "")
                      t
                    )
                  )
                )
                ((= ch 8)
                  (if (> (strlen kbuf) 0)
                    (progn
                      (setq kbuf (substr kbuf 1 (1- (strlen kbuf))))
                      (princ "\010 \010")
                    )
                  )
                  t
                )
                ((= ch 27)
                  (if (> (strlen kbuf) 0)
                    (progn
                      (repeat (strlen kbuf) (princ "\010 \010"))
                      (setq kbuf "")
                    )
                  )
                  t
                )
                ((and (>= ch 32) (<= ch 126))
                  (setq kbuf (strcat kbuf (chr ch)))
                  (princ (chr ch))
                  t
                )
                (T t)
              )
            )
            (t t)
          )
        )
      )
      (if result result (list "POINT" nil))
    )
  )
)

(defun TXTMRG:run (gatemode / ss gathered enames etypes bottomlines curht curstyle ins result targetlyr rotang pickresult oldosmode)
  (RC:defaults)
  (TXTMRG:defaults)

  (if gatemode
    (progn
      (setq oldosmode (getvar "OSMODE"))
      (setvar "OSMODE" (logior oldosmode 512))
    )
  )
  (setq ss (TXTMRG:collect))
  (if (or (not ss) (< (sslength ss) 1))
    (princ "\nNo valid sources selected. Aborted.")
    (progn
      (setq gathered (TXTMRG:gatherlines ss))
      (setq enames (nth 0 gathered))
      (setq etypes (nth 1 gathered))
      (setq bottomlines (nth 2 gathered))
      (if (or (not bottomlines) (< (length enames) 1))
        (princ "\nNo sources had usable text after filtering. Aborted -- nothing changed.")
        (progn
          (princ (strcat "\n  Merging " (itoa (length enames)) " source(s), " (itoa (length bottomlines)) " line(s) total."))
          (setq targetlyr (TXTMRG:resolvelayer enames))

          (setq curht (getvar "TEXTSIZE"))
          (setq curstyle (getvar "TEXTSTYLE"))
          (princ (strcat "\n[TXTMRG] sources after merge: " (if *txtmrg:delete* "DELETE" "KEEP") "  (type TXTMRGCFG to change)"))
          (setq pickresult (TXTMRG:getinsertion gatemode bottomlines curht curstyle))
          (setq ins (nth 0 pickresult))
          (setq rotang (nth 1 pickresult))
          (if (not ins)
            (princ "\nNo point given. Aborted -- nothing changed.")
            (progn
              (setq result (RC:makemtext ins rotang nil nil bottomlines curht curstyle T 5))
              (if result
                (progn
                  (if targetlyr
                    (vl-catch-all-apply 'vla-put-Layer (list (vlax-ename->vla-object result) targetlyr))
                  )
                  (princ "\n>> MERGED MTEXT PLACED <<")
                  (princ (strcat "\n  Layer: " (if targetlyr targetlyr "(current layer)")))
                  (if (> rotang 0.0)
                    (princ (strcat "\n  Rotation: " (rtos (/ (* rotang 180.0) pi) 2 4) " deg"))
                  )
                  (if *txtmrg:delete*
                    (progn
                      (foreach en enames (entdel en))
                      (princ (strcat "\n  " (itoa (length enames)) " source entity(ies) deleted."))
                    )
                    (princ (strcat "\n  " (itoa (length enames)) " source entity(ies) kept (unchanged)."))
                  )
                )
                (princ "\nMTEXT creation failed. Nothing changed.")
              )
            )
          )
        )
      )
    )
  )
  (if gatemode
    (setvar "OSMODE" (logand oldosmode (~ 512)))
  )
  (princ)
)

(defun ET:cmd-TXTMRG ()
  (TXTMRG:run nil)
)

(defun c:TXTMRG () (ET:guard 'ET:cmd-TXTMRG))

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

(defun c:TXTM () (c:TXTMRG))

(defun c:TEXTMERGE () (c:TXTMRG))

(princ "\nTXTMRG loaded. Type TXTMRG to run it.")
(princ)
