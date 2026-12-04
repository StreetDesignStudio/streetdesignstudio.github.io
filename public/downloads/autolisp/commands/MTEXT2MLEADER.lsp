;;; MTEXT2MLEADER.lsp
;;;
;;; Places a multileader callout carrying the text of up to three
;;; picked objects, joined with line breaks, at the current text size.
;;; The picked text is removed.
;;;
;;; Use it: Turn loose text into a leader callout pointing at the
;;; object it describes.
;;;
;;; Command: MTEXT2MLEADER   Aliases: MT2ML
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

(defun RC:resolveht ()
  *rc:height*
)

(defun RC:resolvestyle ()
  *rc:style*
)

(defun RC:maskoffset ()
  *rc:maskoffset*
)

(defun RC:colorname (n)
  (cond
    ((= n 1) "Red")
    ((= n 2) "Yellow")
    ((= n 3) "Green")
    ((= n 4) "Cyan")
    ((= n 5) "Blue")
    ((= n 6) "Magenta")
    ((= n 7) "White/Black")
    (T (strcat "ACI " (itoa n)))
  )
)

(defun RC:topcolor (mode)
  (if (= mode "REMOVE") *rc:removecol* *rc:installcol*)
)

(defun RC:banner (mode)
  (strcat "[MODE:" (if mode mode "INHERIT-ONLY") "  TYPE:" (strcase *rc:outtype*) "]")
)

(defun RC:pointbanner (mode)
  (if mode
    (strcat "\n" (RC:banner mode) " or [T] flip mode:")
    (strcat "\n" (RC:banner mode) ":")
  )
)

(defun RC:pointprompt (mode)
  (strcat "Specify "
    (if (= *rc:outtype* "Mleader") "arrowhead location" "insertion point")
    ": ")
)

(defun RC:textbanner (mode topcolor ht stylename)
  (strcat "\n" (RC:banner mode)
    "  COLOR:" (strcase (RC:colorname topcolor))
    "  HT:" (rtos ht 2 3) "  STYLE:" stylename)
)

(defun RC:textprompt (mode)
  (if mode
    (strcat "Enter text to place below " mode ", or type I to inherit: ")
    "Select entity to inherit text from, or Enter/I: "
  )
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

(defun RC:pickwithpreview (prompt mode topcolor bottomlines ht stylename just / grdata curpt prevpt boxw boxh halfh p1 p2 p3 p4 maxw w ln result xoff)
  (if (not *rc:preview*)
    (getpoint prompt)
    (progn
      (if mode
        (setq maxw (RC:textwidth mode ht stylename))
        (setq maxw (RC:textwidth (car bottomlines) ht stylename))
      )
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
  )
)

(defun RC:makemleader (mode topcolor bottomlines arrowpt ht / content pt2 e0 e1 ed htresult colresult)
  (setq content (RC:buildstring mode topcolor bottomlines))
  (princ "\nSpecify leader landing location: ")
  (setq pt2 (getpoint arrowpt))
  (if (null pt2)
    (progn (princ "\nNo landing point given. Aborted.") nil)
    (progn
      (setq e0 (entlast))
      (command "_.MLEADER" "H" arrowpt pt2 content "")
      (setq e1 (entlast))
      (if (eq e0 e1)
        (progn
          (princ "\nMLEADER placement did not complete -- no new entity detected.")
          nil
        )
        (progn
          (setq ed (entget e1))
          (if (assoc 40 ed)
            (progn
              (setq htresult
                (vl-catch-all-apply 'entmod
                  (list (subst (cons 40 ht) (assoc 40 ed) ed))
                )
              )
              (if (vl-catch-all-error-p htresult)
                (princ "\n  [note] Could not force MLEADER text height via entmod -- height left at style/session default.")
              )
            )
            (princ "\n  [note] No group 40 found on this MULTILEADER -- height left at style/session default.")
          )
          (if (= mode "REMOVE")
            (progn
              (setq ed (entget e1))
              (setq colresult
                (vl-catch-all-apply 'entmod
                  (list
                    (if (assoc 62 ed)
                      (subst (cons 62 1) (assoc 62 ed) ed)
                      (append ed (list (cons 62 1)))
                    )
                  )
                )
              )
              (if (vl-catch-all-error-p colresult)
                (princ "\n  [note] Could not force MLEADER color to red via entmod -- leader left at layer/session default color.")
                (princ "\n  Leader color: RED (REMOVE)")
              )
            )
          )
          (RC:tag e1 mode)
          e1
        )
      )
    )
  )
)

(defun RC:entinfo (ename / ed etype raw)
  (setq ed (entget ename))
  (setq etype (cdr (assoc 0 ed)))
  (cond
    ((= etype "MTEXT")
      (setq raw (cdr (assoc 1 ed)))
      (list etype (RC:splitlines (RC:stripcodes raw)))
    )
    ((= etype "TEXT")
      (setq raw (cdr (assoc 1 ed)))
      (list etype (list raw))
    )
    ((= etype "MULTILEADER")
      (setq raw (cdr (assoc 304 ed)))
      (if raw
        (list etype (RC:splitlines (RC:stripcodes raw)))
        (list etype nil)
      )
    )
    (T (list etype nil))
  )
)

(defun RC:inheritmulti ( / ss maxn n allnames alletypes allnested alllines i ename info etype lines)
  (setq maxn 3)
  (setq ss (ssget "_I" '((0 . "TEXT,MTEXT,MULTILEADER"))))
  (if (or (not ss) (= (sslength ss) 0))
    (progn
      (princ "\nSelect entity(ies) to inherit text from (up to 3), then Enter: ")
      (setq ss (ssget '((0 . "TEXT,MTEXT,MULTILEADER"))))
    )
    (sssetfirst nil nil)
  )
  (setq allnames '() alletypes '() allnested '() alllines '())
  (if (and ss (> (sslength ss) 0))
    (progn
      (setq n (min maxn (sslength ss)))
      (setq i 0)
      (while (< i n)
        (setq ename (ssname ss i))
        (setq info (RC:entinfo ename))
        (setq etype (nth 0 info))
        (setq lines (nth 1 info))
        (if lines
          (progn
            (setq allnames  (append allnames  (list ename)))
            (setq alletypes (append alletypes (list etype)))
            (setq allnested (append allnested (list nil)))
            (setq alllines  (append alllines  lines))
            (princ (strcat "\n  Inherited " (itoa (length lines)) " line(s) from source " (itoa (1+ i)) " (" etype ")."))
          )
          (princ (strcat "\n  [skip] Entity " (itoa i) " (" etype "): no usable text."))
        )
        (setq i (1+ i))
      )
      (if (> (sslength ss) maxn)
        (princ (strcat "\n  [note] " (itoa (sslength ss)) " entities were selected -- only the first " (itoa maxn) " were used."))
      )
    )
  )
  (if allnames
    (list allnames alletypes allnested alllines)
    nil
  )
)

(defun RC:place (mode0 / pk ins ang bottomlines topcolor inherited done
                  rawtext curht curstyle mode gatherdone sourceenames
                  sourceetypes sourcenesteds newmtext newmleader)
  (RC:defaults)
  (setq mode mode0)
  (setq done nil)
  (setq bottomlines nil)
  (setq gatherdone nil)
  (setq sourceenames nil)
  (setq sourceetypes nil)
  (setq sourcenesteds nil)
  (while (not done)
    (while (and (not gatherdone) (not done))
      (if (not mode)
        (progn
          (setq inherited (RC:inheritmulti))
          (if inherited
            (progn
              (setq sourceenames (nth 0 inherited))
              (setq sourceetypes (nth 1 inherited))
              (setq sourcenesteds (nth 2 inherited))
              (setq bottomlines (nth 3 inherited))
              (setq gatherdone T)
            )
            (princ "\nNo text inherited.")
          )
        )
        (progn
          (setq topcolor (RC:topcolor mode))
          (setq curht (RC:resolveht))
          (setq curstyle (RC:resolvestyle))
          (princ (RC:textbanner mode topcolor curht curstyle))
          (setq rawtext (getstring T (RC:textprompt mode)))
          (cond
            ((and mode (or (= (strcase rawtext) "TOGGLE") (= (strcase rawtext) "T")))
              (setq mode (if (= mode "REMOVE") "INSTALL" "REMOVE"))
              (princ (strcat "\n  >> MODE IS NOW: " mode " <<"))
            )
            ((or (= rawtext "") (= (strcase rawtext) "I") (= (strcase rawtext) "INHERIT"))
              (setq inherited (RC:inheritmulti))
              (if inherited
                (progn
                  (setq sourceenames (nth 0 inherited))
                  (setq sourceetypes (nth 1 inherited))
                  (setq sourcenesteds (nth 2 inherited))
                  (setq bottomlines (nth 3 inherited))
                  (setq gatherdone T)
                )
                (princ "\nNo text inherited.")
              )
            )
            (T
              (setq bottomlines (list rawtext))
              (setq gatherdone T)
            )
          )
        )
      )
    )
    (if (and gatherdone bottomlines (not done))
      (progn
        (setq topcolor (RC:topcolor mode))
        (setq curht (RC:resolveht))
        (setq curstyle (RC:resolvestyle))
        (princ (RC:pointbanner mode))
        (if (and *rc:preview* (= *rc:outtype* "Mtext"))
          (setq ins (RC:pickwithpreview (RC:pointprompt mode)
                      mode topcolor bottomlines curht curstyle *rc:mtextjust*
                    )
          )
          (setq ins (getpoint (RC:pointprompt mode)))
        )
        (if (not ins)
          (progn
            (initget "Yes No")
            (setq rawtext (getkword "\nNo point committed. Text is preserved. Try picking a point again? [Yes/No] <Yes>: "))
            (if (= rawtext "No")
              (progn (princ "\nAborted -- text discarded.") (setq done T))
            )
          )
          (progn
            (princ (strcat "\n" (RC:banner mode)))
            (princ (strcat "\n  Content: " (RC:buildstring mode topcolor bottomlines)))
            (if mode
              (princ (strcat "\n  Top line color: " (strcase (RC:colorname topcolor)) " (ACI " (itoa topcolor) ")"))
            )
            (princ (strcat "\n  Bottom line(s): ByLayer"))
            (princ (strcat "\n  Text height: " (rtos curht 2 3) "   Style: " curstyle))

            (cond
              ((= *rc:outtype* "Mtext")
                (if *rc:skiprotate*
                  (setq ang 0.0)
                  (progn
                    (initget 0)
                    (setq ang (getangle ins "\nSpecify rotation angle <0>: "))
                    (if (null ang) (setq ang 0.0))
                  )
                )
                (if (setq newmtext (RC:makemtext ins ang mode topcolor bottomlines curht curstyle *rc:mask* *rc:mtextjust*))
                  (progn
                    (if (and (not mode) sourceenames)
                      (RC:setlayerfromsources newmtext sourceenames)
                    )
                    (princ (strcat "\n>> " (if mode mode "INHERITED TEXT") " MTEXT PLACED <<"))
                    (if (and (not mode) *rc:deletesource* sourceenames)
                      (progn
                        (foreach idx (RC:range 0 (1- (length sourceenames)))
                          (if (not (nth idx sourcenesteds))
                            (if (member (nth idx sourceetypes) '("TEXT" "MTEXT" "MULTILEADER"))
                              (entdel (nth idx sourceenames))
                            )
                          )
                        )
                        (princ (strcat "\n  Source entity(ies) deleted."))
                      )
                    )
                    (setq bottomlines nil)
                    (setq gatherdone nil)
                    (setq sourceenames nil)
                    (setq sourceetypes nil)
                    (setq sourcenesteds nil)
                  )
                  (princ "\nMTEXT creation failed. Text is preserved -- pick a new point to retry.")
                )
              )
              ((= *rc:outtype* "Mleader")
                (if (setq newmleader (RC:makemleader mode topcolor bottomlines ins curht))
                  (progn
                    (if (and (not mode) sourceenames)
                      (RC:setlayerfromsources newmleader sourceenames)
                    )
                    (princ (strcat "\n>> " (if mode mode "INHERITED TEXT") " MLEADER PLACED <<"))
                    (if (and (not mode) *rc:deletesource* sourceenames)
                      (progn
                        (foreach idx (RC:range 0 (1- (length sourceenames)))
                          (if (not (nth idx sourcenesteds))
                            (if (member (nth idx sourceetypes) '("TEXT" "MTEXT" "MULTILEADER"))
                              (entdel (nth idx sourceenames))
                            )
                          )
                        )
                        (princ (strcat "\n  Source entity(ies) deleted."))
                      )
                    )
                    (setq bottomlines nil)
                    (setq gatherdone nil)
                    (setq sourceenames nil)
                    (setq sourceetypes nil)
                    (setq sourcenesteds nil)
                  )
                  (princ "\nMLEADER placement failed or was cancelled. Text is preserved -- pick a new point to retry.")
                )
              )
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun RC:resolvelayer (enames / firstlyr lyr mismatch en)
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

(defun RC:setlayerfromsources (newent sourceenames / targetlyr)
  (setq targetlyr (RC:resolvelayer sourceenames))
  (if (and newent targetlyr)
    (entmod (list (cons -1 newent) (cons 8 targetlyr)))
  )
  (princ (strcat "\n  Layer: " (if targetlyr targetlyr "(current layer)")))
)

(defun RC:range (lo hi / out i)
  (setq out '() i lo)
  (while (<= i hi)
    (setq out (append out (list i)))
    (setq i (1+ i))
  )
  out
)

(defun c:MTEXT2MLEADER ( )
  (RC:place nil)
  (princ)
)

(defun c:MT2ML () (c:MTEXT2MLEADER))

(princ "\nMTEXT2MLEADER loaded. Type MTEXT2MLEADER to run it.")
(princ)
