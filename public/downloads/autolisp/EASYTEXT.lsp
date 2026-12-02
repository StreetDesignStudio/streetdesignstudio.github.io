;;; EASYTEXT.lsp
;;;
;;; Rotate, flip, merge, convert and copy text, place REMOVE and
;;; INSTALL callouts, add masks, find and replace across drawings, and
;;; fit MText to its contents.
;;;
;;; COMMANDS (aliases in brackets)
;;;   ROTATE AND FLIP
;;;     RTA [ROTALIGN] - Rotate text to a picked angle
;;;     RTAX - Rotate text to match a line
;;;     TEXTFLIP - Flip text upside down
;;;   CONVERT AND MERGE
;;;     T2M - TEXT to masked MTEXT
;;;     TXTMRG [TXTM, TEXTMERGE] - Merge text into one MText
;;;     TXTMRGROT [TXTMR] - Merge text, then rotate
;;;     TXTMRGCFG - TXTMRG settings
;;;     TXT2DIM [T2D] - Text into a dimension override
;;;     UNWRAPTEXT [UWTX] - MText to a single line
;;;     MTFIT [MTF] - Fit MText width to contents
;;;   CALLOUTS
;;;     RCR - Place a REMOVE callout
;;;     RCI - Place an INSTALL callout
;;;     MTEXT2MLEADER [MT2ML] - Callout from existing text
;;;     PREREM - Tag text as REMOVE in place
;;;     RCGREEN - Color REMOVE and INSTALL words
;;;     RCQTO - Count REMOVE and INSTALL callouts
;;;     RCCFG - Callout settings
;;;   COPY AND EDIT
;;;     CREP - Copy text into another object
;;;     CIREP - Copy text with an INSTALL line
;;;     CAPP - Append text, delete source
;;;     ATT2M - Attribute values to MText
;;;     QUICKMASK [QMASK] - Add a background mask
;;;     TXTLIST - List text and layers
;;;     PSFR - Find and replace in all open drawings
;;;
;;; Type EASYTEXT (or EASYTXT) for a numbered menu of every command.
;;; Load with APPLOAD, or add this file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun _RA:norm2pi (a / twopi)
  (setq twopi (* 2.0 pi))
  (while (>= a twopi) (setq a (- a twopi)))
  (while (< a 0.0) (setq a (+ a twopi)))
  a
)

(defun _RA:getang (p1 p2 ucsT)
  (_RA:norm2pi (+ (angle p1 p2) ucsT))
)

(defun _RA:angdiff (a b / twopi d)
  (setq twopi (* 2.0 pi))
  (setq a (_RA:norm2pi a) b (_RA:norm2pi b))
  (setq d (abs (- a b)))
  (if (> d pi) (- twopi d) d)
)

(defun _RA:target-for (tang rawang isMtext)
  (if isMtext
    rawang
    tang
  )
)

(defun _RA:apply-mleader (e rawang / vlaobj r1 verify ok)
  (setq ok nil)
  (setq vlaobj (vlax-ename->vla-object e))
  (cond
    ((not (vlax-property-available-p vlaobj 'TextRotation))
      (princ "\n  [skip] MULTILEADER has no TextRotation property available (likely block-attribute content).")
    )
    (T
      (setq r1 (vl-catch-all-apply 'vla-put-TextRotation (list vlaobj rawang)))
      (if (vl-catch-all-error-p r1)
        (princ (strcat "\n  [skip] TextRotation write failed: " (vl-catch-all-error-message r1)))
        (progn
          (setq verify (vl-catch-all-apply 'vla-get-TextRotation (list vlaobj)))
          (if (or (vl-catch-all-error-p verify) (> (_RA:angdiff verify rawang) 1e-6))
            (princ "\n  [skip] Read-back verification failed -- TextRotation did not stick.")
            (setq ok T)
          )
        )
      )
    )
  )
  ok
)

(defun _RA:set-rot (edata ang / out pair)
  (setq out nil)
  (foreach pair edata
    (if (= (car pair) 50)
      (setq out (cons (cons 50 ang) out))
      (setq out (cons pair out))
    )
  )
  (if (not (assoc 50 out))
    (setq out (cons (cons 50 ang) out))
  )
  (reverse out)
)

(defun _RA:apply-one (e tang rawang isMtext / edata newdata writeval g50ok)
  (setq writeval (_RA:target-for tang rawang isMtext))
  (setq edata (entget e))
  (setq newdata (_RA:set-rot edata writeval))
  (entmod newdata)
  (setq edata (entget e))
  (setq g50ok (<= (_RA:angdiff (cdr (assoc 50 edata)) writeval) 1e-6))
  g50ok
)

(defun _RA:filter-ents (ss / n i e edata ty out)
  (setq out nil)
  (if ss
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq e (ssname ss i)
              edata (entget e)
              ty (cdr (assoc 0 edata)))
        (if (member ty '("TEXT" "MTEXT" "MULTILEADER"))
          (setq out (cons e out))
        )
        (setq i (1+ i))
      )
    )
  )
  out
)

(defun ET:cmd-RTA (/ ss ents cnt ntext nmtext nmleader p1 p2 tang rawang e ty edata
                    oldcmdecho oldosmode nfail abort ucsxdir ucsT isMtext result)

  (setq oldcmdecho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq oldosmode (getvar "OSMODE"))
  (setvar "OSMODE" (logior oldosmode 512))
  (setq abort nil)
  (setq ucsxdir (getvar "UCSXDIR"))
  (setq ucsT (atan (cadr ucsxdir) (car ucsxdir)))

  (setq ss (ssget))

  (if (not ss)
    (progn
      (princ "\nRTA: No entities selected.")
      (setq abort T)
    )
  )

  (if (not abort)
    (progn
      (setq ents (_RA:filter-ents ss))
      (if (not ents)
        (progn
          (princ "\nRTA: Selection contains no TEXT, MTEXT, or MULTILEADER entities.")
          (setq abort T)
        )
      )
    )
  )

  (if (not abort)
    (progn
      (setq ntext 0 nmtext 0 nmleader 0)
      (foreach e ents
        (setq ty (cdr (assoc 0 (entget e))))
        (cond
          ((= ty "TEXT") (setq ntext (1+ ntext)))
          ((= ty "MTEXT") (setq nmtext (1+ nmtext)))
          ((= ty "MULTILEADER") (setq nmleader (1+ nmleader)))
        )
      )
      (setq cnt (length ents))

      (setq p1 (getpoint "\nRTA - pick first point for target angle: "))
      (if (not p1)
        (progn (princ "\nRTA: Cancelled.") (setq abort T))
      )
    )
  )

  (if (not abort)
    (progn
      (setq p2 (getpoint p1 "\nRTA - pick second point: "))
      (if (not p2)
        (progn (princ "\nRTA: Cancelled.") (setq abort T))
      )
    )
  )

  (if (not abort)
    (progn
      (setq rawang (angle p1 p2))
      (setq tang (_RA:getang p1 p2 ucsT))

      (princ (strcat "\nRTA: target angle = "
                     (rtos (/ (* tang 180.0) pi) 2 4)
                     " deg (WCS, TEXT convention; MTEXT and MULTILEADER "
                     "use the raw UCS-relative pick angle, "
                     (rtos (/ (* rawang 180.0) pi) 2 4) " deg, internally)."))
      (princ (strcat "\nRTA: " (itoa cnt) " entities will be rotated -- "
                     (itoa ntext) " TEXT, " (itoa nmtext) " MTEXT, "
                     (itoa nmleader) " MULTILEADER."))

      (setq nfail 0)
      (command "_.UNDO" "_Begin")
      (foreach e ents
        (setq ty (cdr (assoc 0 (entget e))))
        (cond
          ((= ty "MULTILEADER")
            (setq result (_RA:apply-mleader e rawang))
          )
          (T
            (setq isMtext (= ty "MTEXT"))
            (setq result (_RA:apply-one e tang rawang isMtext))
          )
        )
        (if (not result)
          (setq nfail (1+ nfail))
        )
      )
      (command "_.UNDO" "_End")

      (princ (strcat "\nRTA: Done. " (itoa cnt) " entities updated."))
      (if (> nfail 0)
        (princ (strcat "\nRTA: WARNING - " (itoa nfail)
                       " entities failed read-back verification (group 50"
                       " or TextRotation did not match target after write). Check manually."))
      )
    )
  )

  (setvar "OSMODE" (logand oldosmode (~ 512)))
  (setvar "CMDECHO" oldcmdecho)
  (princ)
)

(defun c:RTA () (ET:guard 'ET:cmd-RTA))

(defun _RX:norm2pi (a / twopi)
  (setq twopi (* 2.0 pi))
  (while (>= a twopi) (setq a (- a twopi)))
  (while (< a 0.0) (setq a (+ a twopi)))
  a
)

(defun _RX:angdiff (a b / twopi d)
  (setq twopi (* 2.0 pi))
  (setq a (_RX:norm2pi a) b (_RX:norm2pi b))
  (setq d (abs (- a b)))
  (if (> d pi) (- twopi d) d)
)

(defun _RX:distseg (pt p1 p2 / vx vy wx wy len2 tt cx cy)
  (setq vx (- (car p2) (car p1)) vy (- (cadr p2) (cadr p1)))
  (setq wx (- (car pt) (car p1)) wy (- (cadr pt) (cadr p1)))
  (setq len2 (+ (* vx vx) (* vy vy)))
  (if (< len2 1e-9)
    (setq tt 0.0)
    (setq tt (/ (+ (* wx vx) (* wy vy)) len2))
  )
  (cond ((< tt 0.0) (setq tt 0.0)) ((> tt 1.0) (setq tt 1.0)))
  (setq cx (+ (car p1) (* tt vx)) cy (+ (cadr p1) (* tt vy)))
  (cons (distance (list cx cy) (list (car pt) (cadr pt))) (list cx cy))
)

(defun _RX:nearseg (ent ty wpt / edata ext verts closed flg n i segs
                          best bd res)
  (setq edata (entget ent))
  (cond
    ((= ty "LINE")
     (list (cdr (assoc 10 edata)) (cdr (assoc 11 edata)))
    )
    ((= ty "LWPOLYLINE")
     (setq ext (cdr (assoc 210 edata)))
     (if (not ext) (setq ext (list 0.0 0.0 1.0)))
     (setq verts nil)
     (foreach pair edata
       (if (= (car pair) 10)
         (setq verts (cons (trans (cdr pair) ext 0) verts))
       )
     )
     (setq verts (reverse verts))
     (setq n (length verts))
     (if (< n 2)
       nil
       (progn
         (setq flg (cdr (assoc 70 edata)))
         (if (not flg) (setq flg 0))
         (setq closed (= 1 (logand 1 flg)))
         (setq segs nil i 0)
         (while (< i (1- n))
           (setq segs (cons (list (nth i verts) (nth (1+ i) verts)) segs))
           (setq i (1+ i))
         )
         (if closed
           (setq segs (cons (list (nth (1- n) verts) (nth 0 verts)) segs))
         )
         (setq segs (reverse segs))
         (setq best nil bd nil)
         (foreach s segs
           (setq res (_RX:distseg wpt (car s) (cadr s)))
           (if (or (not bd) (< (car res) bd))
             (setq bd (car res) best s)
           )
         )
         best
       )
     )
    )
  )
)

(defun _RX:apply (edata ang / out pair)
  (setq out nil)
  (foreach pair edata
    (if (= (car pair) 50)
      (setq out (cons (cons 50 ang) out))
      (setq out (cons pair out))
    )
  )
  (setq out (reverse out))
  (if (not (assoc 50 out))
    (setq out (append out (list (cons 50 ang))))
  )
  out
)

(defun c:RTAX (/ oldcmdecho abort e1 edata1 ty1 sel2 e2 ty2 pt2 pt2wcs
                    seg vs1 vs2 segang ucsxdir ucsT isMtext target
                    newedata verify)

  (defun *error* (msg)
    (setvar "CMDECHO" oldcmdecho)
    (if (and msg
             (/= msg "Function cancelled")
             (/= msg "quit / exit abort"))
      (princ (strcat "\nRTAX error: " msg))
    )
    (princ)
  )

  (setq oldcmdecho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq abort nil)

  (setq ucsxdir (getvar "UCSXDIR"))
  (setq ucsT (atan (cadr ucsxdir) (car ucsxdir)))

  (setq e1 (car (entsel "\nRTAX - select TEXT or MTEXT to rotate: ")))
  (if (not e1)
    (progn (princ "\nRTAX: Cancelled.") (setq abort T))
  )

  (if (not abort)
    (progn
      (setq edata1 (entget e1))
      (setq ty1 (cdr (assoc 0 edata1)))
      (if (not (or (= ty1 "TEXT") (= ty1 "MTEXT")))
        (progn
          (princ (strcat "\nRTAX: Selected entity is " ty1
                         ", not TEXT/MTEXT."))
          (setq abort T)
        )
      )
    )
  )

  (if (not abort)
    (progn
      (setq sel2 (entsel "\nRTAX - select LINE or LWPOLYLINE (pick nearest target segment): "))
      (if (not sel2)
        (progn (princ "\nRTAX: Cancelled.") (setq abort T))
        (progn
          (setq e2 (car sel2))
          (setq pt2 (cadr sel2))
          (setq ty2 (cdr (assoc 0 (entget e2))))
          (if (not (or (= ty2 "LINE") (= ty2 "LWPOLYLINE")))
            (progn
              (princ (strcat "\nRTAX: Reference entity is " ty2
                             " -- must be LINE or LWPOLYLINE "
                             "(old-style POLYLINE not supported, explode first)."))
              (setq abort T)
            )
          )
        )
      )
    )
  )

  (if (not abort)
    (progn
      (setq pt2wcs (trans pt2 1 0))
      (setq seg (_RX:nearseg e2 ty2 pt2wcs))
      (if (not seg)
        (progn
          (princ "\nRTAX: LWPOLYLINE has fewer than 2 vertices -- cannot derive a segment.")
          (setq abort T)
        )
        (progn (setq vs1 (car seg)) (setq vs2 (cadr seg)))
      )
    )
  )

  (if (not abort)
    (progn
      (setq segang (_RX:norm2pi (angle vs1 vs2)))
      (setq isMtext (= ty1 "MTEXT"))
      (setq target
        (if isMtext
          (_RX:norm2pi (- segang ucsT))
          segang
        )
      )

      (setq newedata (_RX:apply edata1 target))
      (command "_.UNDO" "_Begin")
      (entmod newedata)
      (command "_.UNDO" "_End")

      (setq edata1 (entget e1))
      (setq verify (<= (_RX:angdiff (cdr (assoc 50 edata1)) target) 1e-6))

      (princ (strcat "\nRTAX: " ty1 " rotated to "
                     (rtos (/ (* segang 180.0) pi) 2 4)
                     " deg (segment WCS angle). Position unchanged."))
      (if (not verify)
        (princ "\nRTAX: WARNING - read-back verification failed (group 50 mismatch). Check manually.")
      )
    )
  )

  (setvar "CMDECHO" oldcmdecho)
  (princ)
)

(defun TXF:get71 (ed / v)
  (setq v (assoc 71 ed))
  (if v (cdr v) 0)
)

(defun TXF:set71 (ed newval / old)
  (setq old (assoc 71 ed))
  (if old
    (subst (cons 71 newval) old ed)
    (append ed (list (cons 71 newval)))
  )
)

(defun TXF:flip (ent / ed old new)
  (setq ed  (entget ent)
        old (TXF:get71 ed)
        new (logxor old 4))
  (entmod (TXF:set71 ed new))
  (entupd ent)
  T
)

(defun c:TEXTFLIP ( / *error* ss n i ent total skipped result)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*")))
      (princ (strcat "\nTEXTFLIP error: " msg)))
    (princ))

  (setq ss (ssget "_I" '((0 . "TEXT"))))
  (if (null ss)
    (progn
      (princ "\nSelect text to flip (window, crossing, or fence):")
      (setq ss (ssget '((0 . "TEXT"))))
    )
  )

  (if (null ss)
    (princ "\nTEXTFLIP: nothing selected.")
    (progn
      (setq n (sslength ss) i 0 total 0 skipped 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (setq result (vl-catch-all-apply 'TXF:flip (list ent)))
        (if (vl-catch-all-error-p result)
          (progn
            (setq skipped (1+ skipped))
            (princ (strcat "\n  Skipped entity (error: "
                           (vl-catch-all-error-message result)
                           ")  handle=" (cdr (assoc 5 (entget ent)))))
          )
          (setq total (1+ total))
        )
        (setq i (1+ i))
      )
      (princ (strcat "\nTEXTFLIP done.  Flipped: " (itoa total)
                     (if (> skipped 0) (strcat "  Skipped: " (itoa skipped)) "")))
    )
  )
  (princ)
)

(defun c:TXT2DIM (/ ent etype done srcents strs sep combined
                    edim elist pick vlaobj pfs i n)

  (setq srcents '())
  (setq strs    '())
  (setq sep     " ")
  (setq edim    nil)

  (setq pfs (ssget "_I"))

  (if pfs
    (progn
      (setq n (sslength pfs))
      (setq i 0)
      (while (< i n)
        (setq ent   (ssname pfs i))
        (setq etype (cdr (assoc 0 (entget ent))))
        (cond
          ((member etype '("TEXT" "MTEXT"))
           (setq vlaobj (vlax-ename->vla-object ent))
           (setq srcents (append srcents (list ent)))
           (setq strs    (append strs (list (vla-get-textstring vlaobj))))
          )
          ((and (= etype "DIMENSION") (null edim))
           (setq edim ent)
          )
        )
        (setq i (1+ i))
      )
      (sssetfirst nil nil)
      (princ (strcat "\nUsing " (itoa (length srcents)) " preselected TEXT/MTEXT object(s)."))
      (if edim (princ "\nUsing preselected DIMENSION."))
    )
  )

  (if (null srcents)
    (progn
      (setq done nil)
      (princ "\nSelect existing TEXT/MTEXT objects one at a time. Press Enter when done.")
      (while (not done)
        (setq pick (entsel "\nSelect TEXT/MTEXT (Enter to finish): "))
        (cond
          ((null pick) (setq done T))
          (T
           (setq ent   (car pick))
           (setq etype (cdr (assoc 0 (entget ent))))
           (if (member etype '("TEXT" "MTEXT"))
             (progn
               (setq vlaobj (vlax-ename->vla-object ent))
               (setq srcents (append srcents (list ent)))
               (setq strs    (append strs (list (vla-get-textstring vlaobj))))
               (princ (strcat "\n  Added " etype ": " (vla-get-textstring vlaobj)))
             )
             (princ "\n  Invalid - not TEXT or MTEXT. Skipped.")
           )
          )
        )
      )
    )
  )

  (if (null srcents)
    (progn (princ "\nNo valid TEXT/MTEXT selected. Aborted.") (princ))

    (progn
      (setq combined "")
      (foreach s strs
        (setq combined
          (if (= combined "")
            s
            (strcat combined sep s)
          )
        )
      )

      (if (null edim)
        (progn
          (while (not edim)
            (setq pick (entsel "\nSelect existing DIMENSION: "))
            (cond
              ((null pick) (princ "\nNothing selected. Aborted.") (setq edim 'ABORT))
              ((/= (cdr (assoc 0 (entget (car pick)))) "DIMENSION")
               (princ "\nInvalid - not a DIMENSION entity. Try again."))
              (T (setq edim (car pick)))
            )
          )
        )
      )

      (if (= edim 'ABORT)
        (princ)

        (progn
          (setq elist (entget edim))
          (if (assoc 1 elist)
            (setq elist (subst (cons 1 combined) (assoc 1 elist) elist))
            (setq elist (append elist (list (cons 1 combined))))
          )
          (entmod elist)
          (entupd edim)

          (foreach e srcents (entdel e))

          (princ (strcat "\nDimension text overridden with: " combined))
          (princ)
        )
      )
    )
  )
  (princ)
)

(defun RC:defaults ()
  (if (null *rc:removecol*)     (setq *rc:removecol* 3))
  (if (null *rc:installcol*)    (setq *rc:installcol* 3))
  (if (null *rc:mask*)          (setq *rc:mask* T))
  (if (null *rc:outtype*)       (setq *rc:outtype* "Mleader"))
  (if (null *rc:skiprotate*)    (setq *rc:skiprotate* T))
  (if (null *rc:preview*)       (setq *rc:preview* T))
  (if (null *rc:mtextjust*)     (setq *rc:mtextjust* 5))
  (if (null *rc:deletesource*)  (setq *rc:deletesource* T))
  (if (null *rc:height*)        (setq *rc:height* 3.5))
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

(defun MTF:fixmaskoffset (data / g90)
  (setq g90 (cdr (assoc 90 data)))
  (if (and g90 (/= g90 0))
    (if (assoc 45 data)
      (subst (cons 45 (RC:maskoffset)) (assoc 45 data) data)
      (append data (list (cons 45 (RC:maskoffset))))
    )
    data
  )
)

(defun RC:justifyname (n)
  (cond
    ((= n 4) "Middle Left")
    ((= n 5) "Middle Center")
    ((= n 6) "Middle Right")
    (T (strcat "Code " (itoa n)))
  )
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
    (strcat "\n" (RC:banner mode) " or [T] flip mode, [S]ettings:")
    (strcat "\n" (RC:banner mode) " or [S]ettings:")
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

(defun c:RCCFG ( / kw done val)
  (RC:defaults)
  (setq done nil)
  (while (not done)
    (princ "\n==================================")
    (princ "\n   RC SUITE SETTINGS")
    (princ "\n==================================")
    (princ (strcat "\n  O  >> OUTPUT TYPE <<              [" (strcase *rc:outtype*) "]"))
    (princ (strcat "\n  R  REMOVE color (ACI)             [" (itoa *rc:removecol*) "  " (strcase (RC:colorname *rc:removecol*)) "]"))
    (princ (strcat "\n  G  INSTALL color (ACI)            [" (itoa *rc:installcol*) "  " (strcase (RC:colorname *rc:installcol*)) "]"))
    (princ "\n----------------------------------")
    (princ (strcat "\n  H  Text height                   [" (rtos *rc:height* 2 3) "]"))
    (princ (strcat "\n  Y  Text style name                [" *rc:style* "]"))
    (princ "\n----------------------------------")
    (princ (strcat "\n  M  Background mask on new MTEXT  [" (if *rc:mask* "ON" "OFF") "]"))
    (princ (strcat "\n  J  MTEXT justify                 [" (strcase (RC:justifyname *rc:mtextjust*)) "]"))
    (princ (strcat "\n  A  Rotation prompt               [" (if *rc:skiprotate* "SKIP (use UCS 0)" "ASK EACH TIME") "]"))
    (princ (strcat "\n  X  Live cursor preview           [" (if *rc:preview* "ON" "OFF") "]"))
    (princ (strcat "\n  D  MTEXT2MLEADER/CAPP: delete source(s) after use  [" (if *rc:deletesource* "ON" "OFF") "]"))
    (princ "\n----------------------------------")
    (princ "\n  Q  Done, return to command")
    (princ "\n==================================")
    (initget "R G O M J A X D H Y Q")
    (setq kw (getkword "\nOption [R/G/O/M/J/A/X/D/H/Y/Q] <Q>: "))
    (cond
      ((= kw "R")
        (setq val (getint (strcat "\nREMOVE line ACI color <" (itoa *rc:removecol*) ">: ")))
        (if val (setq *rc:removecol* val))
      )
      ((= kw "G")
        (setq val (getint (strcat "\nINSTALL line ACI color <" (itoa *rc:installcol*) ">: ")))
        (if val (setq *rc:installcol* val))
      )
      ((= kw "O")
        (princ "\n  ----------------------------------")
        (princ "\n    OUTPUT TYPE")
        (princ (strcat "\n    T  MTEXT    [" (if (= *rc:outtype* "Mtext") "CURRENT" " ") "]"))
        (princ (strcat "\n    L  MLEADER  [" (if (= *rc:outtype* "Mleader") "CURRENT" " ") "]"))
        (initget "T L")
        (setq val (getkword "\n  Output type [T/L]: "))
        (cond
          ((= val "T")
            (setq *rc:outtype* "Mtext")
            (princ "\n  >> OUTPUT TYPE IS NOW: MTEXT <<")
          )
          ((= val "L")
            (setq *rc:outtype* "Mleader")
            (princ "\n  >> OUTPUT TYPE IS NOW: MLEADER <<")
          )
          (T (princ "\n  No change."))
        )
      )
      ((= kw "M")
        (setq *rc:mask* (not *rc:mask*))
      )
      ((= kw "J")
        (princ "\n  ----------------------------------")
        (princ "\n    MTEXT JUSTIFY")
        (princ (strcat "\n    L  Middle Left    [" (if (= *rc:mtextjust* 4) "CURRENT" " ") "]"))
        (princ (strcat "\n    C  Middle Center  [" (if (= *rc:mtextjust* 5) "CURRENT" " ") "]"))
        (princ (strcat "\n    R  Middle Right   [" (if (= *rc:mtextjust* 6) "CURRENT" " ") "]"))
        (initget "L C R")
        (setq val (getkword "\n  Justify [L/C/R]: "))
        (cond
          ((= val "L") (setq *rc:mtextjust* 4))
          ((= val "C") (setq *rc:mtextjust* 5))
          ((= val "R") (setq *rc:mtextjust* 6))
        )
        (if val
          (princ (strcat "\n  MTEXT justify is now: " (strcase (RC:justifyname *rc:mtextjust*))))
          (princ "\n  No change.")
        )
      )
      ((= kw "A")
        (setq *rc:skiprotate* (not *rc:skiprotate*))
      )
      ((= kw "X")
        (setq *rc:preview* (not *rc:preview*))
        (princ (strcat "\n  Live cursor preview is now: " (if *rc:preview* "ON" "OFF")))
      )
      ((= kw "D")
        (setq *rc:deletesource* (not *rc:deletesource*))
        (princ (strcat "\n  MTEXT2MLEADER/CAPP delete-source-after-use is now: " (if *rc:deletesource* "ON" "OFF")))
      )
      ((= kw "H")
        (setq val (getdist (strcat "\nText height <" (rtos *rc:height* 2 3) ">: ")))
        (if val (setq *rc:height* val))
      )
      ((= kw "Y")
        (setq val (getstring T (strcat "\nText style name <" *rc:style* ">: ")))
        (if (/= val "") (setq *rc:style* val))
      )
      ((or (null kw) (= kw "Q")) (setq done T))
    )
  )
  (princ)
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
            ((or (= (strcase rawtext) "SETTINGS") (= (strcase rawtext) "S"))
              (c:RCCFG)
            )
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

(defun c:RCR ( )
  (RC:place "REMOVE")
  (princ)
)

(defun c:RCI ( )
  (RC:place "INSTALL")
  (princ)
)

(defun c:MTEXT2MLEADER ( )
  (RC:place nil)
  (princ)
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

(defun RC:writetext (ename etype lines / ed content result ln)
  (setq ed (entget ename))
  (cond
    ((= etype "MTEXT")
      (setq content (car lines))
      (foreach ln (cdr lines) (setq content (strcat content "\\P" ln)))
      (setq result
        (vl-catch-all-apply 'entmod
          (list
            (if (assoc 1 ed)
              (subst (cons 1 content) (assoc 1 ed) ed)
              (append ed (list (cons 1 content)))
            )
          )
        )
      )
      (not (vl-catch-all-error-p result))
    )
    ((= etype "TEXT")
      (setq content (car lines))
      (setq result
        (vl-catch-all-apply 'entmod
          (list
            (if (assoc 1 ed)
              (subst (cons 1 content) (assoc 1 ed) ed)
              (append ed (list (cons 1 content)))
            )
          )
        )
      )
      (not (vl-catch-all-error-p result))
    )
    ((= etype "MULTILEADER")
      (setq content (car lines))
      (foreach ln (cdr lines) (setq content (strcat content "\\P" ln)))
      (setq result
        (vl-catch-all-apply 'entmod
          (list
            (if (assoc 304 ed)
              (subst (cons 304 content) (assoc 304 ed) ed)
              (append ed (list (cons 304 content)))
            )
          )
        )
      )
      (not (vl-catch-all-error-p result))
    )
    ((= etype "DIMENSION")
      (setq content (car lines))
      (foreach ln (cdr lines) (setq content (strcat content "\n" ln)))
      (setq result
        (vl-catch-all-apply 'entmod
          (list
            (if (assoc 1 ed)
              (subst (cons 1 content) (assoc 1 ed) ed)
              (append ed (list (cons 1 content)))
            )
          )
        )
      )
      (not (vl-catch-all-error-p result))
    )
    (T nil)
  )
)

(defun c:CREP ( / ssA target sourceinfo etypeA etypeB linesB es)
  (setq ssA (ssget "_I" '((0 . "TEXT,MTEXT,MULTILEADER,DIMENSION"))))
  (if (or (not ssA) (= (sslength ssA) 0))
    (progn
      (princ "\nSelect the TARGET entity (text will be replaced), then Enter: ")
      (setq ssA (ssget '((0 . "TEXT,MTEXT,MULTILEADER,DIMENSION"))))
    )
    (sssetfirst nil nil)
  )
  (if (or (not ssA) (= (sslength ssA) 0))
    (princ "\nNo target selected. Aborted.")
    (progn
      (setq target (ssname ssA 0))
      (setq etypeA (cdr (assoc 0 (entget target))))
      (princ (strcat "\n  Target: " etypeA "."))
      (princ "\nSelect the SOURCE entity (text will be copied FROM, unchanged): ")
      (setq es (nentsel))
      (if (not es)
        (princ "\nNo source selected. Aborted -- target unchanged.")
        (progn
          (setq sourceinfo (RC:readtext (car es)))
          (setq etypeB (nth 0 sourceinfo))
          (setq linesB (nth 1 sourceinfo))
          (cond
            ((not (member etypeB '("TEXT" "MTEXT" "MULTILEADER" "DIMENSION")))
              (princ (strcat "\nSource entity type (" etypeB ") is not supported. Use TEXT, MTEXT, MULTILEADER, or DIMENSION. Target unchanged."))
            )
            ((not linesB)
              (princ (strcat "\nSource " etypeB " has no usable text (empty, or a DIMENSION showing its measured value with no override). Target unchanged."))
            )
            (T
              (if (RC:writetext target etypeA linesB)
                (princ (strcat "\n>> TEXT COPIED: " etypeB " -> " etypeA " <<"))
                (princ (strcat "\nCould not write text into the " etypeA " target -- entmod failed. Target unchanged."))
              )
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun RC:writetextprefixed (ename etype lines prefixword prefixcolor / ed content result ln plainprefix)
  (setq ed (entget ename))
  (cond
    ((= etype "MTEXT")
      (setq content (strcat "{\\C" (itoa prefixcolor) ";" prefixword "}"))
      (foreach ln lines (setq content (strcat content "\\P" ln)))
      (setq result
        (vl-catch-all-apply 'entmod
          (list
            (if (assoc 1 ed)
              (subst (cons 1 content) (assoc 1 ed) ed)
              (append ed (list (cons 1 content)))
            )
          )
        )
      )
      (not (vl-catch-all-error-p result))
    )
    ((= etype "MULTILEADER")
      (setq content (strcat "{\\C" (itoa prefixcolor) ";" prefixword "}"))
      (foreach ln lines (setq content (strcat content "\\P" ln)))
      (setq result
        (vl-catch-all-apply 'entmod
          (list
            (if (assoc 304 ed)
              (subst (cons 304 content) (assoc 304 ed) ed)
              (append ed (list (cons 304 content)))
            )
          )
        )
      )
      (not (vl-catch-all-error-p result))
    )
    ((= etype "TEXT")
      (setq plainprefix (strcat prefixword "\n"))
      (setq content (strcat plainprefix (car lines)))
      (setq result
        (vl-catch-all-apply 'entmod
          (list
            (if (assoc 1 ed)
              (subst (cons 1 content) (assoc 1 ed) ed)
              (append ed (list (cons 1 content)))
            )
          )
        )
      )
      (not (vl-catch-all-error-p result))
    )
    ((= etype "DIMENSION")
      (setq content prefixword)
      (foreach ln lines (setq content (strcat content "\n" ln)))
      (setq result
        (vl-catch-all-apply 'entmod
          (list
            (if (assoc 1 ed)
              (subst (cons 1 content) (assoc 1 ed) ed)
              (append ed (list (cons 1 content)))
            )
          )
        )
      )
      (not (vl-catch-all-error-p result))
    )
    (T nil)
  )
)

(defun c:CIREP ( / ssA target sourceinfo etypeA etypeB linesB es)
  (RC:defaults)
  (setq ssA (ssget "_I" '((0 . "TEXT,MTEXT,MULTILEADER,DIMENSION"))))
  (if (or (not ssA) (= (sslength ssA) 0))
    (progn
      (princ "\nSelect the TARGET entity (text will be replaced), then Enter: ")
      (setq ssA (ssget '((0 . "TEXT,MTEXT,MULTILEADER,DIMENSION"))))
    )
    (sssetfirst nil nil)
  )
  (if (or (not ssA) (= (sslength ssA) 0))
    (princ "\nNo target selected. Aborted.")
    (progn
      (setq target (ssname ssA 0))
      (setq etypeA (cdr (assoc 0 (entget target))))
      (princ (strcat "\n  Target: " etypeA "."))
      (princ "\nSelect the SOURCE entity (text will be copied FROM, unchanged): ")
      (setq es (nentsel))
      (if (not es)
        (princ "\nNo source selected. Aborted -- target unchanged.")
        (progn
          (setq sourceinfo (RC:readtext (car es)))
          (setq etypeB (nth 0 sourceinfo))
          (setq linesB (nth 1 sourceinfo))
          (cond
            ((not (member etypeB '("TEXT" "MTEXT" "MULTILEADER" "DIMENSION")))
              (princ (strcat "\nSource entity type (" etypeB ") is not supported. Use TEXT, MTEXT, MULTILEADER, or DIMENSION. Target unchanged."))
            )
            ((not linesB)
              (princ (strcat "\nSource " etypeB " has no usable text (empty, or a DIMENSION showing its measured value with no override). Target unchanged."))
            )
            (T
              (if (RC:writetextprefixed target etypeA linesB "INSTALL" *rc:installcol*)
                (progn
                  (princ (strcat "\n>> TEXT COPIED WITH INSTALL PREFIX: " etypeB " -> " etypeA " <<"))
                  (if (member etypeA '("TEXT" "DIMENSION"))
                    (princ "\n  [note] Target type has no inline color support -- INSTALL line written plain (no green), on its own line.")
                  )
                )
                (princ (strcat "\nCould not write text into the " etypeA " target -- entmod failed. Target unchanged."))
              )
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun c:PREREM ( / ss n i target etype sourceinfo lines greencol
                  taggedcount skippedcount plaincount)
  (RC:defaults)
  (setq greencol 3)
  (setq ss (ssget "_I" '((0 . "TEXT,MTEXT,MULTILEADER,DIMENSION"))))
  (if (or (not ss) (= (sslength ss) 0))
    (progn
      (princ "\nSelect entities to tag REMOVE in place, then Enter: ")
      (setq ss (ssget '((0 . "TEXT,MTEXT,MULTILEADER,DIMENSION"))))
    )
    (sssetfirst nil nil)
  )
  (if (or (not ss) (= (sslength ss) 0))
    (princ "\nNothing selected. Aborted.")
    (progn
      (setq n (sslength ss) i 0)
      (setq taggedcount 0 skippedcount 0 plaincount 0)
      (while (< i n)
        (setq target (ssname ss i))
        (setq etype (cdr (assoc 0 (entget target))))
        (setq sourceinfo (RC:readtext target))
        (setq lines (nth 1 sourceinfo))
        (cond
          ((not lines)
            (princ (strcat "\n  [skip] Entity " (itoa i) " (" etype "): no usable text."))
            (setq skippedcount (1+ skippedcount))
          )
          (T
            (if (RC:writetextprefixed target etype lines "REMOVE" greencol)
              (progn
                (setq taggedcount (1+ taggedcount))
                (if (member etype '("TEXT" "DIMENSION"))
                  (setq plaincount (1+ plaincount))
                )
              )
              (progn
                (princ (strcat "\n  [skip] Entity " (itoa i) " (" etype "): entmod failed, unchanged."))
                (setq skippedcount (1+ skippedcount))
              )
            )
          )
        )
        (setq i (1+ i))
      )
      (princ "\n==================================")
      (princ "\n   PREREM BATCH RESULTS")
      (princ "\n==================================")
      (princ (strcat "\n  Tagged (text only, no layer change): " (itoa taggedcount)))
      (princ (strcat "\n  Skipped (no text/entmod failed): " (itoa skippedcount)))
      (if (> plaincount 0)
        (princ (strcat "\n  [note] " (itoa plaincount) " of the tagged entities are TEXT/DIMENSION -- REMOVE line written plain (no green), on its own line."))
      )
      (princ "\n==================================")
    )
  )
  (princ)
)

(defun c:CAPP ( / ssA target sourceinfo etypeA etypeB linesB linesA combined es sourceename nested)
  (setq ssA (ssget "_I" '((0 . "TEXT,MTEXT,MULTILEADER,DIMENSION"))))
  (if (or (not ssA) (= (sslength ssA) 0))
    (progn
      (princ "\nSelect the TARGET entity (source text will be appended onto this), then Enter: ")
      (setq ssA (ssget '((0 . "TEXT,MTEXT,MULTILEADER,DIMENSION"))))
    )
    (sssetfirst nil nil)
  )
  (if (or (not ssA) (= (sslength ssA) 0))
    (princ "\nNo target selected. Aborted.")
    (progn
      (setq target (ssname ssA 0))
      (setq etypeA (cdr (assoc 0 (entget target))))
      (princ (strcat "\n  Target: " etypeA "."))
      (princ "\nSelect the SOURCE entity (text will be appended to target, then this entity is DELETED): ")
      (setq es (nentsel))
      (if (not es)
        (princ "\nNo source selected. Aborted -- target unchanged.")
        (progn
          (setq sourceename (car es))
          (setq nested (> (length es) 2))
          (setq sourceinfo (RC:readtext sourceename))
          (setq etypeB (nth 0 sourceinfo))
          (setq linesB (nth 1 sourceinfo))
          (cond
            ((eq sourceename target)
              (princ "\nSource and target are the same entity. Aborted -- target unchanged.")
            )
            ((not (member etypeB '("TEXT" "MTEXT" "MULTILEADER" "DIMENSION")))
              (princ (strcat "\nSource entity type (" etypeB ") is not supported. Use TEXT, MTEXT, MULTILEADER, or DIMENSION. Target unchanged."))
            )
            ((not linesB)
              (princ (strcat "\nSource " etypeB " has no usable text (empty, or a DIMENSION showing its measured value with no override). Target unchanged."))
            )
            (T
              (setq sourceinfo (RC:readtext target))
              (setq linesA (nth 1 sourceinfo))
              (setq combined (if linesA (append linesA linesB) linesB))
              (if (RC:writetext target etypeA combined)
                (progn
                  (princ (strcat "\n>> TEXT APPENDED: " etypeB " -> " etypeA " <<"))
                  (if nested
                    (princ "\n  Source is nested (inside an xref/block) -- NOT deleted. Delete it manually if it's an independent copy.")
                    (progn
                      (entdel sourceename)
                      (princ "\n  Source entity deleted.")
                    )
                  )
                )
                (princ (strcat "\nCould not write appended text into the " etypeA " target -- entmod failed. Target unchanged, source NOT deleted."))
              )
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun RC:identify (ename / ed etype xdata app taglist tagval raw stripped firstline)
  (setq ed (entget ename '("RCALLOUT")))
  (setq etype (cdr (assoc 0 ed)))
  (if (not (member etype '("MTEXT" "MULTILEADER")))
    nil
    (progn
      (setq xdata (assoc -3 ed))
      (setq tagval nil)
      (if xdata
        (progn
          (setq app (assoc "RCALLOUT" (cdr xdata)))
          (if app
            (progn
              (setq taglist (cdr app))
              (setq tagval (cdr (assoc 1000 taglist)))
            )
          )
        )
      )
      (if tagval
        tagval
        (progn
          (cond
            ((= etype "MTEXT")
              (setq raw (cdr (assoc 1 ed)))
            )
            ((= etype "MULTILEADER")
              (setq raw (cdr (assoc 304 ed)))
            )
          )
          (if (not raw)
            nil
            (progn
              (setq stripped (RC:stripcodes raw))
              (setq firstline (car (RC:splitlines stripped)))
              (cond
                ((and firstline (>= (strlen firstline) 6)
                      (= (substr firstline 1 6) "REMOVE"))
                  "REMOVE"
                )
                ((and firstline (>= (strlen firstline) 7)
                      (= (substr firstline 1 7) "INSTALL"))
                  "INSTALL"
                )
                (T nil)
              )
            )
          )
        )
      )
    )
  )
)

(defun RC:qtoselection ( / ss)
  (setq ss (ssget "_I" '((0 . "MTEXT,MULTILEADER"))))
  (if (and ss (> (sslength ss) 0))
    (progn
      (sssetfirst nil nil)
      (princ (strcat "\n  Using pre-selection: " (itoa (sslength ss)) " candidate entity(s)."))
    )
    (progn
      (princ "\nSelect callouts to tally (window/crossing/fence), or Enter to sweep the whole drawing: ")
      (setq ss (ssget '((0 . "MTEXT,MULTILEADER"))))
      (if (and ss (> (sslength ss) 0))
        (princ (strcat "\n  Selection: " (itoa (sslength ss)) " candidate entity(s)."))
        (progn
          (princ "\n  Nothing selected -- sweeping whole drawing.")
          (setq ss (ssget "_X" '((0 . "MTEXT,MULTILEADER"))))
        )
      )
    )
  )
  ss
)

(defun RC:qtotable (ins remcount instcount unrescount ht stylename / lines content refW dxf ename eobj inswcs maxlen ln)
  (setq lines
    (list
      "RCQTO SUMMARY"
      (strcat "REMOVE:  " (itoa remcount))
      (strcat "INSTALL: " (itoa instcount))
    )
  )
  (if (> unrescount 0)
    (setq lines (append lines (list (strcat "UNRESOLVED: " (itoa unrescount)))))
  )
  (setq content (car lines))
  (foreach ln (cdr lines)
    (setq content (strcat content "\\P" ln))
  )
  (setq maxlen 0)
  (foreach ln lines
    (if (> (strlen ln) maxlen) (setq maxlen (strlen ln)))
  )
  (setq refW (* ht 0.85 maxlen))
  (setq inswcs (trans ins 1 0))
  (setq dxf
    (list
      (cons 0   "MTEXT")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbMText")
      (cons 10  inswcs)
      (cons 40  ht)
      (cons 41  refW)
      (cons 71  1)
      (cons 50  0.0)
      (cons 7   stylename)
      (cons 1   content)
      (cons 90  3)
      (cons 45  (RC:maskoffset))
    )
  )
  (setq ename (entmakex dxf))
  (if ename
    (progn
      (setq eobj (vlax-ename->vla-object ename))
      (vla-put-BackgroundFill eobj :vlax-true)
    )
  )
  ename
)

(defun c:RCQTO ( / ss n i ename ident remcount instcount unrescount ins curht curstyle)
  (RC:defaults)
  (setq ss (RC:qtoselection))
  (if (or (not ss) (= (sslength ss) 0))
    (princ "\nNothing to tally.")
    (progn
      (setq remcount 0 instcount 0 unrescount 0)
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ename (ssname ss i))
        (setq ident (RC:identify ename))
        (cond
          ((= ident "REMOVE")  (setq remcount (1+ remcount)))
          ((= ident "INSTALL") (setq instcount (1+ instcount)))
          (T (setq unrescount (1+ unrescount)))
        )
        (setq i (1+ i))
      )
      (princ "\n==================================")
      (princ "\n   RCQTO RESULTS")
      (princ "\n==================================")
      (princ (strcat "\n  REMOVE:      " (itoa remcount)))
      (princ (strcat "\n  INSTALL:     " (itoa instcount)))
      (princ (strcat "\n  UNRESOLVED:  " (itoa unrescount)
                     (if (> unrescount 0) "  (MTEXT/MULTILEADER present but not identifiable as REMOVE/INSTALL)" "")))
      (princ "\n==================================")
      (setq curht (RC:resolveht))
      (setq curstyle (RC:resolvestyle))
      (setq ins (getpoint "\nSpecify insertion point for summary table: "))
      (if ins
        (if (RC:qtotable ins remcount instcount unrescount curht curstyle)
          (princ "\nSummary table placed.")
          (princ "\nSummary table creation failed.")
        )
        (princ "\nNo point given -- summary table not placed (command-line results above still valid).")
      )
    )
  )
  (princ)
)

(defun RCGREEN:ACI () 3)

(defun RCGREEN:rawtext (ent etype / edata s pair raw)
  (setq edata (entget ent))
  (cond
    ((= etype "MTEXT")
     (setq s "")
     (foreach pair edata
       (if (member (car pair) '(1 3)) (setq s (strcat s (cdr pair))))
     )
     (if (= s "") nil s)
    )
    ((= etype "TEXT")
     (cdr (assoc 1 edata))
    )
    ((= etype "MULTILEADER")
     (cdr (assoc 304 edata))
    )
    ((= etype "DIMENSION")
     (setq raw (cdr (assoc 1 edata)))
     (if (and raw (/= raw "") (/= raw " ")) raw nil)
    )
    (T nil)
  )
)

(defun RCGREEN:writetext (ent etype newcontent / edata newdata pair parts result)
  (setq edata (entget ent))
  (cond
    ((= etype "MTEXT")
     (setq newdata nil)
     (foreach pair edata
       (if (not (member (car pair) '(1 3))) (setq newdata (cons pair newdata)))
     )
     (setq newdata (reverse newdata))
     (setq parts (UWT:chunks newcontent))
     (setq newdata (append newdata parts))
    )
    ((= etype "MULTILEADER")
     (setq newdata
       (if (assoc 304 edata)
         (subst (cons 304 newcontent) (assoc 304 edata) edata)
         (append edata (list (cons 304 newcontent)))
       )
     )
    )
    ((= etype "DIMENSION")
     (setq newdata
       (if (assoc 1 edata)
         (subst (cons 1 newcontent) (assoc 1 edata) edata)
         (append edata (list (cons 1 newcontent)))
       )
     )
    )
    (T (setq newdata edata))
  )
  (setq result (vl-catch-all-apply 'entmod (list newdata)))
  (if (vl-catch-all-error-p result)
    nil
    (progn (entupd ent) T)
  )
)

(defun RCGREEN:recolor-string (s / up i n word wlen out count matched)
  (setq up (strcase s))
  (setq i 1 n (strlen s) out "" count 0)
  (while (<= i n)
    (setq matched nil)
    (foreach word '("REMOVE" "INSTALL")
      (setq wlen (strlen word))
      (if (and (not matched) (<= (+ i wlen -1) n)
               (= (substr up i wlen) word))
        (progn
          (setq out (strcat out "{\\C" (itoa (RCGREEN:ACI)) ";" (substr s i wlen) "}"))
          (setq i (+ i wlen))
          (setq count (1+ count))
          (setq matched T)
        )
      )
    )
    (if (not matched)
      (progn
        (setq out (strcat out (substr s i 1)))
        (setq i (1+ i))
      )
    )
  )
  (cons out count)
)

(defun RCGREEN:already-green-p (ent / edata clr lyr tblrec lyrclr)
  (setq edata (entget ent))
  (setq clr (cdr (assoc 62 edata)))
  (cond
    ((and clr (= clr 3)) T)
    ((or (null clr) (= clr 256))
     (setq lyr (cdr (assoc 8 edata)))
     (setq tblrec (tblsearch "LAYER" lyr))
     (setq lyrclr (if tblrec (cdr (assoc 62 tblrec)) nil))
     (and lyrclr (= (abs lyrclr) 3))
    )
    (T nil)
  )
)

(defun RCGREEN:count-matches (ent etype / raw)
  (setq raw (RCGREEN:rawtext ent etype))
  (if (null raw) 0 (cdr (RCGREEN:recolor-string raw)))
)

(defun RCGREEN:process-one (ent etype / raw result newtext count)
  (setq raw (RCGREEN:rawtext ent etype))
  (if (null raw)
    (cons 'none 0)
    (progn
      (setq result (RCGREEN:recolor-string raw))
      (setq newtext (car result) count (cdr result))
      (cond
        ((= count 0) (cons 'none 0))
        ((RCGREEN:already-green-p ent) (cons 'already-green count))
        (T
         (if (RCGREEN:writetext ent etype newtext)
           (cons 'colored count)
           (progn
             (princ (strcat "\n  " etype " handle=" (cdr (assoc 5 (entget ent)))
                            ": entmod failed -- left unchanged."))
             (cons 'none 0)
           )
         )
        )
      )
    )
  )
)

(defun c:RCGREEN ( / *error* ss n i ent etype old-cmdecho
                        mtextcount mleadercount dimcount textskip
                        alreadygreen matchtotal cnt result)
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if (and msg (not (member msg '("Function cancelled" "quit / exit abort"))))
      (princ (strcat "\nRCGREEN ERROR: " msg))
    )
    (princ)
  )

  (setq ss (ssget "_I" '((0 . "MTEXT,TEXT,DIMENSION,MULTILEADER"))))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect MTEXT/TEXT/DIMENSION/MULTILEADER to scan for REMOVE/INSTALL, then Enter: ")
      (setq ss (ssget '((0 . "MTEXT,TEXT,DIMENSION,MULTILEADER"))))
    )
  )

  (if (or (null ss) (= (sslength ss) 0))
    (princ "\nRCGREEN: nothing selected.")
    (progn
      (setq old-cmdecho (getvar "CMDECHO"))
      (setvar "CMDECHO" 0)
      (command "_.UNDO" "_Begin")

      (setq n (sslength ss) i 0)
      (setq mtextcount 0 mleadercount 0 dimcount 0 textskip 0 alreadygreen 0 matchtotal 0)

      (while (< i n)
        (setq ent (ssname ss i))
        (setq etype (cdr (assoc 0 (entget ent))))
        (cond
          ((member etype '("MTEXT" "MULTILEADER" "DIMENSION"))
           (setq result (RCGREEN:process-one ent etype))
           (cond
             ((eq (car result) 'colored)
              (setq matchtotal (+ matchtotal (cdr result)))
              (cond
                ((= etype "MTEXT") (setq mtextcount (1+ mtextcount)))
                ((= etype "MULTILEADER") (setq mleadercount (1+ mleadercount)))
                ((= etype "DIMENSION") (setq dimcount (1+ dimcount)))
              )
             )
             ((eq (car result) 'already-green)
              (setq alreadygreen (1+ alreadygreen))
              (princ (strcat "\n  " etype " handle=" (cdr (assoc 5 (entget ent)))
                             ": already green -- no change made."))
             )
           )
          )
          ((= etype "TEXT")
           (setq cnt (RCGREEN:count-matches ent etype))
           (cond
             ((= cnt 0))
             ((RCGREEN:already-green-p ent)
              (setq alreadygreen (1+ alreadygreen))
              (princ (strcat "\n  TEXT handle=" (cdr (assoc 5 (entget ent)))
                             ": already green -- no change made."))
             )
             (T
              (setq textskip (1+ textskip))
              (princ (strcat "\n  TEXT handle=" (cdr (assoc 5 (entget ent)))
                             " contains REMOVE/INSTALL but TEXT entities can't be"
                             " partially colored -- skipped (convert to MTEXT first if needed)."))
             )
           )
          )
        )
        (setq i (1+ i))
      )

      (command "_.UNDO" "_End")
      (setvar "CMDECHO" old-cmdecho)

      (princ (strcat "\nRCGREEN done.  " (itoa matchtotal) " match(es) colored green -- "
                     (itoa mtextcount) " MTEXT, " (itoa mleadercount) " MULTILEADER, "
                     (itoa dimcount) " DIMENSION updated"
                     (if (> alreadygreen 0)
                       (strcat "; " (itoa alreadygreen) " already green (no change)")
                       ""
                     )
                     (if (> textskip 0)
                       (strcat "; " (itoa textskip) " TEXT entity(ies) skipped (can't partially color TEXT)")
                       ""
                     )
                     "."
              )
      )
    )
  )
  (princ)
)

(defun TXTMRG:defaults ()
  (if (null *txtmrg:delete*) (setq *txtmrg:delete* T))
  (princ)
)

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
                    (vla-put-Layer (vlax-ename->vla-object result) targetlyr)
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

(defun ET:cmd-TXTMRGROT ()
  (TXTMRG:run T)
)

(defun c:TXTMRGROT () (ET:guard 'ET:cmd-TXTMRGROT))

(defun QM:mask-mleader (ent / vlaobj r1 r2 verify vscale ok)
  (setq ok nil)
  (setq vlaobj (vlax-ename->vla-object ent))
  (cond
    ((not (vlax-property-available-p vlaobj 'TextBackgroundFill))
      (princ "\n  [skip] MLeader ActiveX interface has no TextBackgroundFill property in this AutoCAD version.")
    )
    (T

      (if (vlax-property-available-p vlaobj 'TextBackgroundScaleFactor)
        (progn
          (setq r2 (vl-catch-all-apply 'vla-put-TextBackgroundScaleFactor (list vlaobj (RC:maskoffset))))
          (if (vl-catch-all-error-p r2)
            (princ (strcat "\n  [note] TextBackgroundScaleFactor write failed: " (vl-catch-all-error-message r2)))
          )
        )
      )
      (setq r1 (vl-catch-all-apply 'vla-put-TextBackgroundFill (list vlaobj :vlax-true)))
      (if (vl-catch-all-error-p r1)
        (princ (strcat "\n  [skip] TextBackgroundFill write failed: " (vl-catch-all-error-message r1)))
        (progn
          (setq verify (vl-catch-all-apply 'vla-get-TextBackgroundFill (list vlaobj)))
          (if (or (vl-catch-all-error-p verify) (/= verify :vlax-true))
            (princ "\n  [skip] Read-back verification failed -- TextBackgroundFill did not stick.")
            (progn
              (setq ok T)
              (if (vlax-property-available-p vlaobj 'TextBackgroundScaleFactor)
                (progn
                  (setq vscale (vl-catch-all-apply 'vla-get-TextBackgroundScaleFactor (list vlaobj)))
                  (if (and (not (vl-catch-all-error-p vscale)) (> (abs (- vscale (RC:maskoffset))) 0.01))
                    (princ (strcat "\n  [note] TextBackgroundScaleFactor read back as " (rtos vscale 2 3)
                                   " (requested " (rtos (RC:maskoffset) 2 2) ") -- offset may still look different than expected."))
                  )
                )
              )
            )
          )
        )
      )
    )
  )
  ok
)

(defun QM:filter-mask-types (ss / ssout i ent etype)
  (setq ssout (ssadd))
  (if ss
    (progn
      (setq i 0)
      (repeat (sslength ss)
        (setq ent (ssname ss i))
        (setq etype (cdr (assoc 0 (entget ent))))
        (if (member etype '("MTEXT" "MULTILEADER"))
          (ssadd ent ssout)
        )
        (setq i (1+ i))
      )
    )
  )
  ssout
)

(defun QM:mask-mtext (ent / edata newdata pair raw ht stylename lines maxw w ln)
  (setq edata (entget ent))
  (setq raw (cdr (assoc 1 edata)))
  (setq ht (cdr (assoc 40 edata)))
  (setq stylename (cdr (assoc 7 edata)))
  (if (not stylename) (setq stylename (getvar "TEXTSTYLE")))
  (setq maxw nil)
  (if (and raw ht)
    (progn
      (setq lines (RC:splitlines (RC:stripcodes raw)))
      (setq maxw 0.0)
      (foreach ln lines
        (setq w (RC:textwidth ln ht stylename))
        (if (> w maxw) (setq maxw w))
      )
      (setq maxw (+ maxw (* ht 0.05)))
    )
  )
  (setq newdata nil)
  (foreach pair edata
    (if (not (member (car pair) '(90 45 63 41)))
      (setq newdata (cons pair newdata))
    )
  )
  (setq newdata (reverse newdata))
  (if maxw
    (setq newdata (append newdata (list (cons 41 maxw))))
  )
  (setq newdata (append newdata (list (cons 90 3) (cons 45 (RC:maskoffset)))))
  (entmod newdata)
  (entupd ent)
  T
)

(defun c:QUICKMASK ( / ss ssf i ent etype mcount lcount lfailcount cmdecho)
  (RC:defaults)
  (setq ss (ssget "_I"))
  (if ss
    (sssetfirst nil nil)
    (progn
      (prompt "\nSelect MTEXT and/or MULTILEADER to mask: ")
      (setq ss (ssget '((-4 . "<OR") (0 . "MTEXT") (0 . "MULTILEADER") (-4 . "OR>"))))
    )
  )
  (setq ssf (QM:filter-mask-types ss))
  (if (= (sslength ssf) 0)
    (princ "\nNO MTEXT/MULTILEADER ENTITIES IN SELECTION.")
    (progn
      (setq cmdecho (getvar "CMDECHO"))
      (setvar "CMDECHO" 0)
      (command "._undo" "_begin")

      (setq mcount 0 lcount 0 lfailcount 0)
      (setq i 0)
      (repeat (sslength ssf)
        (setq ent (ssname ssf i))
        (setq etype (cdr (assoc 0 (entget ent))))
        (cond
          ((= etype "MTEXT")
            (QM:mask-mtext ent)
            (setq mcount (1+ mcount))
          )
          ((= etype "MULTILEADER")
            (if (QM:mask-mleader ent)
              (setq lcount (1+ lcount))
              (setq lfailcount (1+ lfailcount))
            )
          )
        )
        (setq i (1+ i))
      )

      (command "._undo" "_end")
      (setvar "CMDECHO" cmdecho)
      (command "_.REGEN")

      (princ (strcat "\nQUICKMASK: " (itoa mcount) " MTEXT masked (background color, offset 1.33)."))
      (if (> lcount 0)
        (princ (strcat "\n  " (itoa lcount) " MULTILEADER(s) masked (TextBackgroundFill, offset 1.33)."))
      )
      (if (> lfailcount 0)
        (princ (strcat "\n  " (itoa lfailcount) " MULTILEADER(s) NOT masked -- see [skip] lines above for cause."))
      )
    )
  )
  (princ)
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

(defun c:TXTLIST ( / ss n i ename layer info etype lines cnt skipped first ln)
  (setq ss (ssget "_I" '((0 . "TEXT,MTEXT,MULTILEADER"))))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect TEXT, MTEXT, and/or MULTILEADER entities to list, then Enter: ")
      (setq ss (ssget '((0 . "TEXT,MTEXT,MULTILEADER"))))
    )
  )
  (if (or (not ss) (= (sslength ss) 0))
    (princ "\nTXTLIST: nothing selected.")
    (progn
      (setq n (sslength ss) i 0 cnt 0 skipped 0)
      (princ "\n==================================")
      (princ "\n   TXTLIST RESULTS")
      (princ "\n==================================")
      (while (< i n)
        (setq ename (ssname ss i))
        (setq layer (cdr (assoc 8 (entget ename))))
        (setq info (RC:readtext ename))
        (setq etype (nth 0 info))
        (setq lines (nth 1 info))
        (if (not lines)
          (progn
            (setq skipped (1+ skipped))
            (princ (strcat "\n  [skip] " etype " on layer " layer ": no usable text."))
          )
          (progn
            (setq cnt (1+ cnt))
            (princ (strcat "\n  " (itoa cnt) ". [" layer "] " etype ": "))
            (setq first T)
            (foreach ln lines
              (if first
                (progn (princ ln) (setq first nil))
                (princ (strcat "  /  " ln))
              )
            )
          )
        )
        (setq i (1+ i))
      )
      (princ "\n==================================")
      (princ (strcat "\n  Listed: " (itoa cnt)
                     (if (> skipped 0) (strcat "   Skipped: " (itoa skipped)) "")))
      (princ "\n==================================")
    )
  )
  (princ)
)

(defun UWT:rawtext (edata / s pair)
  (setq s "")
  (foreach pair edata
    (if (member (car pair) '(1 3))
      (setq s (strcat s (cdr pair)))
    )
  )
  s
)

(defun UWT:replacebreaks (s / out i len ch brkcount)
  (setq out "" i 1 len (strlen s) brkcount 0)
  (while (<= i len)
    (setq ch (substr s i 1))
    (cond
      ((and (= ch "\\") (<= (1+ i) len)
            (or (= (substr s (1+ i) 1) "P") (= (substr s (1+ i) 1) "p")))
        (setq out (strcat out " "))
        (setq brkcount (1+ brkcount))
        (setq i (+ i 2))
      )
      ((or (= ch "\r") (= ch "\n"))
        (setq out (strcat out " "))
        (setq brkcount (1+ brkcount))
        (setq i (1+ i))
      )
      (T
        (setq out (strcat out ch))
        (setq i (1+ i))
      )
    )
  )
  (list out brkcount)
)

(defun UWT:collapsespaces (s / out i len ch lastwasspace)
  (setq out "" i 1 len (strlen s) lastwasspace nil)
  (while (<= i len)
    (setq ch (substr s i 1))
    (if (= ch " ")
      (progn
        (if (not lastwasspace) (setq out (strcat out " ")))
        (setq lastwasspace T)
      )
      (progn
        (setq out (strcat out ch))
        (setq lastwasspace nil)
      )
    )
    (setq i (1+ i))
  )
  out
)

(defun UWT:trim (s / len)
  (setq len (strlen s))
  (while (and (> len 0) (= (substr s 1 1) " "))
    (setq s (substr s 2))
    (setq len (1- len))
  )
  (while (and (> len 0) (= (substr s len 1) " "))
    (setq s (substr s 1 (1- len)))
    (setq len (1- len))
  )
  s
)

(defun UWT:unwrap (s / r)
  (setq r (UWT:replacebreaks s))
  (list (UWT:trim (UWT:collapsespaces (nth 0 r))) (nth 1 r))
)

(defun UWT:chunks (s / len chunks pos piece)
  (setq len (strlen s))
  (if (<= len 250)
    (list (cons 1 s))
    (progn
      (setq chunks nil pos 1)
      (while (> (- (1+ len) pos) 250)
        (setq piece (substr s pos 250))
        (setq chunks (cons (cons 3 piece) chunks))
        (setq pos (+ pos 250))
      )
      (setq piece (substr s pos))
      (setq chunks (cons (cons 1 piece) chunks))
      (reverse chunks)
    )
  )
)

(defun UWT:process (ent / edata raw ur newtext brk parts newdata pair target widthfailed modresult)
  (setq edata (entget ent))
  (setq raw (UWT:rawtext edata))
  (setq ur (UWT:unwrap raw))
  (setq newtext (nth 0 ur))
  (setq brk (nth 1 ur))
  (setq parts (UWT:chunks newtext))
  (setq newdata nil)
  (foreach pair edata
    (if (not (member (car pair) '(1 3)))
      (setq newdata (cons pair newdata))
    )
  )
  (setq newdata (reverse newdata))
  (setq newdata (append newdata parts))

  (setq target (MTF:targetwidth newdata T))
  (setq widthfailed (not target))
  (if target
    (setq newdata (subst (cons 41 target) (assoc 41 newdata) newdata))
  )

  (setq newdata (MTF:fixmaskoffset newdata))
  (setq modresult (vl-catch-all-apply 'entmod (list newdata)))
  (if (vl-catch-all-error-p modresult)
    (setq widthfailed T)
    (entupd ent)
  )
  (list brk widthfailed)
)

(defun c:UNWRAPTEXT ( / ss ssf n i ent result totalbrk failcount
                          widthfailcount cmdecho skippedcount)
  (RC:defaults)
  (setq ss (ssget "_I"))
  (if ss
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect MTEXT to unwrap (window/crossing/fence): ")
      (setq ss (ssget '((0 . "MTEXT"))))
    )
  )
  (setq ssf (ssadd))
  (setq skippedcount 0)
  (if ss
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (if (= (cdr (assoc 0 (entget ent))) "MTEXT")
          (ssadd ent ssf)
          (setq skippedcount (1+ skippedcount))
        )
        (setq i (1+ i))
      )
    )
  )
  (if (= (sslength ssf) 0)
    (princ "\nUNWRAPTEXT: no MTEXT entities in selection.")
    (progn
      (setq cmdecho (getvar "CMDECHO"))
      (setvar "CMDECHO" 0)
      (command "_.UNDO" "_Begin")
      (setq totalbrk 0 failcount 0 widthfailcount 0)
      (setq n (sslength ssf) i 0)
      (while (< i n)
        (setq ent (ssname ssf i))
        (setq result (vl-catch-all-apply 'UWT:process (list ent)))
        (if (vl-catch-all-error-p result)
          (progn
            (setq failcount (1+ failcount))
            (princ (strcat "\n  [skip] entity failed: " (vl-catch-all-error-message result)))
          )
          (progn
            (setq totalbrk (+ totalbrk (nth 0 result)))
            (if (nth 1 result) (setq widthfailcount (1+ widthfailcount)))
          )
        )
        (setq i (1+ i))
      )
      (command "_.UNDO" "_End")
      (setvar "CMDECHO" cmdecho)
      (command "_.REGEN")
      (princ (strcat "\nUNWRAPTEXT: " (itoa (sslength ssf)) " MTEXT unwrapped to single line.  "
                     (itoa totalbrk) " line break(s) replaced total."))
      (if (> skippedcount 0)
        (princ (strcat "\n  " (itoa skippedcount) " non-MTEXT entity(ies) in selection skipped."))
      )
      (if (> failcount 0)
        (princ (strcat "\n  " (itoa failcount) " entity(ies) failed and were left unchanged."))
      )
      (if (> widthfailcount 0)
        (princ (strcat "\n  " (itoa widthfailcount) " entity(ies): width measurement failed (style not in this drawing?) -- original width kept, text still unwrapped."))
      )
    )
  )
  (princ)
)

(defun MTF:targetwidth (edata forcesingle / raw stylename ht g42 widthresult
                             lines maxw w ln pair target stripped measured heuristic)
  (setq raw "")
  (foreach pair edata
    (if (member (car pair) '(1 3))
      (setq raw (strcat raw (cdr pair)))
    )
  )
  (setq ht (cdr (assoc 40 edata)))
  (if (not ht) (setq ht (getvar "TEXTSIZE")))
  (setq stylename (cdr (assoc 7 edata)))
  (if (or (not stylename) (not (tblsearch "STYLE" stylename)))
    (setq stylename (getvar "TEXTSTYLE"))
  )
  (setq target nil)
  (if forcesingle
    (progn
      (setq stripped (RC:stripcodes raw))
      (setq widthresult (vl-catch-all-apply 'RC:textwidth (list stripped ht stylename)))
      (setq measured
        (if (and (not (vl-catch-all-error-p widthresult)) (numberp widthresult))
          widthresult
          0.0
        )
      )
      (setq heuristic (* ht 0.85 (strlen stripped)))
      (setq target (+ (max measured heuristic) (* ht 0.3)))
    )
    (progn
      (setq g42 (cdr (assoc 42 edata)))
      (if (and g42 (numberp g42) (> g42 0.0))
        (setq target (+ g42 (* ht 0.05)))
        (progn
          (setq lines (RC:splitlines (RC:stripcodes raw)))
          (setq widthresult (vl-catch-all-apply 'RC:textwidth (list (car lines) ht stylename)))
          (if (and (not (vl-catch-all-error-p widthresult)) (numberp widthresult))
            (progn
              (setq maxw widthresult)
              (foreach ln (cdr lines)
                (setq w (vl-catch-all-apply 'RC:textwidth (list ln ht stylename)))
                (if (and (not (vl-catch-all-error-p w)) (numberp w) (> w maxw))
                  (setq maxw w)
                )
              )
              (setq target (+ maxw (* ht 0.05)))
            )
          )
        )
      )
    )
  )
  target
)

(defun MTF:process (ent forcesingle / edata target newdata modresult)
  (setq edata (entget ent))
  (setq target (MTF:targetwidth edata forcesingle))
  (if (not target)
    (list nil "width measurement failed (style not in this drawing, or no usable content)")
    (progn
      (setq newdata (subst (cons 41 target) (assoc 41 edata) edata))

      (setq newdata (MTF:fixmaskoffset newdata))
      (setq modresult (vl-catch-all-apply 'entmod (list newdata)))
      (if (vl-catch-all-error-p modresult)
        (list nil (strcat "entmod failed: " (vl-catch-all-error-message modresult)))
        (progn
          (entupd ent)
          (list T target)
        )
      )
    )
  )
)

(defun c:MTFIT ( / ss ssf n i ent result total skipped failcount cmdecho)
  (RC:defaults)
  (setq ss (ssget "_I" '((0 . "MTEXT"))))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect MTEXT to auto-fit width to contents (window/crossing/fence): ")
      (setq ss (ssget '((0 . "MTEXT"))))
    )
  )
  (setq ssf (ssadd))
  (setq skipped 0)
  (if ss
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (if (= (cdr (assoc 0 (entget ent))) "MTEXT")
          (ssadd ent ssf)
          (setq skipped (1+ skipped))
        )
        (setq i (1+ i))
      )
    )
  )
  (if (= (sslength ssf) 0)
    (princ "\nMTFIT: no MTEXT entities in selection.")
    (progn
      (setq cmdecho (getvar "CMDECHO"))
      (setvar "CMDECHO" 0)
      (command "_.UNDO" "_Begin")
      (setq total 0 failcount 0)
      (setq n (sslength ssf) i 0)
      (while (< i n)
        (setq ent (ssname ssf i))

        (setq result (vl-catch-all-apply 'MTF:process (list ent nil)))
        (cond
          ((vl-catch-all-error-p result)
            (setq failcount (1+ failcount))
            (princ (strcat "\n  [skip] entity failed: " (vl-catch-all-error-message result)))
          )
          ((car result)
            (setq total (1+ total))
          )
          (T
            (setq failcount (1+ failcount))
            (princ (strcat "\n  [skip] entity: " (cadr result)))
          )
        )
        (setq i (1+ i))
      )
      (command "_.UNDO" "_End")
      (setvar "CMDECHO" cmdecho)
      (command "_.REGEN")
      (princ (strcat "\nMTFIT: " (itoa total) " MTEXT width-fit to contents."))
      (if (> skipped 0)
        (princ (strcat "\n  " (itoa skipped) " non-MTEXT entity(ies) in selection skipped."))
      )
      (if (> failcount 0)
        (princ (strcat "\n  " (itoa failcount) " entity(ies) failed width measurement -- left unchanged."))
      )
    )
  )
  (princ)
)

(RC:defaults)

(TXTMRG:defaults)

(ATT2M:defaults)

(defun t2m:att (h v)
  (cond
    ((and (= h 4) (= v 0)) 5)
    ((= v 3) (+ 1 h))
    ((= v 2) (+ 4 h))
    ((= v 1) (+ 7 h))
    ((= v 0) (+ 4 h))
    (t 1)))

(defun t2m:width (str ht stylename / p1p2 w)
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
  (setq w (- (car (cadr p1p2)) (car (car p1p2))))
  (+ w (* ht 0.3))
)

(defun t2m:anchor (basept rawwidth ht ang h v / dx dy capht cosang sinang)
  (setq capht (* ht 0.7))
  (setq dx
    (cond
      ((= h 0) 0.0)
      ((= h 2) rawwidth)
      (t (/ rawwidth 2.0))
    )
  )
  (setq dy
    (cond
      ((= v 3) capht)
      ((= v 2) (/ capht 2.0))
      (t 0.0)
    )
  )
  (setq cosang (cos ang) sinang (sin ang))
  (list
    (+ (car basept)  (- (* dx cosang) (* dy sinang)))
    (+ (cadr basept) (+ (* dx sinang) (* dy cosang)))
    (caddr basept)
  )
)

(defun c:T2M (/ *error* oce ss i src sd h v att ang basept rawwidth tightw
              anchorpt srcstr srcht srcstyle srccolor srclayer dxf newm eobj n)

  (defun *error* (msg)
    (if oce (setvar "CMDECHO" oce))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*ABORT*")))
      (princ (strcat "\nT2M error: " msg)))
    (princ))

  (vl-load-com)
  (setq oce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq n 0)

  (if (setq ss (ssget '((0 . "TEXT,MTEXT"))))
    (progn
      (setq i 0)
      (repeat (sslength ss)
        (setq src (ssname ss i) sd (entget src))

        (if (= "TEXT" (cdr (assoc 0 sd)))
          (progn
            (setq h        (cond ((cdr (assoc 72 sd))) (0))
                  v        (cond ((cdr (assoc 73 sd))) (0))
                  att      (t2m:att h v)
                  basept   (cdr (assoc 10 sd))
                  ang      (cond ((cdr (assoc 50 sd))) (0.0))
                  srcstr   (cdr (assoc 1 sd))
                  srcht    (cdr (assoc 40 sd))
                  srcstyle (cond ((cdr (assoc 7 sd))) ("Standard"))
                  srccolor (cdr (assoc 62 sd))
                  srclayer (cdr (assoc 8 sd)))

            (if (and basept srcstr srcht)
              (progn
                (setq rawwidth
                  (- (t2m:width srcstr srcht srcstyle) (* srcht 0.3))
                )
                (setq tightw (+ rawwidth (* srcht 0.3)))
                (setq anchorpt (t2m:anchor basept rawwidth srcht ang h v))

                (setq dxf
                  (list
                    (cons 0   "MTEXT")
                    (cons 100 "AcDbEntity")
                    (cons 100 "AcDbMText")
                    (cons 10  anchorpt)
                    (cons 40  srcht)
                    (cons 41  tightw)
                    (cons 71  att)
                    (cons 50  ang)
                    (cons 7   srcstyle)
                    (cons 1   srcstr)
                    (cons 90  3)
                    (cons 45  1.0)
                  )
                )
                (if srclayer (setq dxf (append dxf (list (cons 8 srclayer)))))
                (if srccolor (setq dxf (append dxf (list (cons 62 srccolor)))))

                (setq newm (entmakex dxf))
                (if newm
                  (progn
                    (setq eobj (vlax-ename->vla-object newm))
                    (vl-catch-all-apply 'vla-put-BackgroundFill (list eobj :vlax-true))
                    (entdel src)
                    (setq n (1+ n))
                  )
                  (princ (strcat "\nT2M: entmakex failed on one entity -- source left unchanged."))
                )
              )
              (princ "\nT2M: source TEXT missing position/string/height -- skipped.")
            )
          )
          (princ "\nT2M: source is already MTEXT -- skipped (this version only converts TEXT).")
        )
        (setq i (1+ i))
      )
      (princ (strcat "\n" (itoa n) " object(s) converted to MTEXT, justified, positioned, masked."))
    )
    (princ "\nNothing selected.")
  )

  (setvar "CMDECHO" oce)
  (princ))

(defun PSFR:wcmatch-ci (str pat)
  (wcmatch (strcase str) (strcase pat))
)

(defun PSFR:has-wildcard (s)
  (or (vl-string-search "*" s)
      (vl-string-search "?" s)
      (vl-string-search "#" s)
      (vl-string-search "@" s)
      (vl-string-search "~" s)
      (vl-string-search "[" s)
      (vl-string-search "," s)
      (vl-string-search "`" s)
  )
)

(defun PSFR:str-replace-all (str old new / pos result oldlen)
  (setq oldlen (strlen old))
  (setq result "")
  (setq pos 1)
  (while (<= pos (strlen str))
    (if (and (<= (+ (1- pos) oldlen) (strlen str))
             (= (substr str pos oldlen) old)
        )
      (progn
        (setq result (strcat result new))
        (setq pos (+ pos oldlen))
      )
      (progn
        (setq result (strcat result (substr str pos 1)))
        (setq pos (1+ pos))
      )
    )
  )
  result
)

(defun PSFR:process-vla-ent (obj find new wildmode / oname grp1 newval changed)
  (setq changed nil)
  (if (not (vl-catch-all-error-p
             (setq oname (vl-catch-all-apply 'vla-get-ObjectName (list obj)))
           )
      )
    (progn
      (if (member oname '("AcDbText" "AcDbMText"))
        (progn
          (setq grp1 (vl-catch-all-apply 'vla-get-TextString (list obj)))
          (if (and grp1 (not (vl-catch-all-error-p grp1)))
            (progn
              (if wildmode
                (if (PSFR:wcmatch-ci grp1 find)
                  (progn (setq newval new) (setq changed T))
                )
                (if (vl-string-search (strcase find) (strcase grp1))
                  (progn
                    (setq newval (PSFR:str-replace-all grp1 find new))
                    (if (/= newval grp1) (setq changed T))
                  )
                )
              )
              (if changed
                (vla-put-TextString obj newval)
              )
            )
          )
        )
      )
    )
  )
  changed
)

(defun PSFR:process-doc-layouts (doc find new wildmode / layouts lo blk obj i cnt docerr)
  (setq cnt 0)
  (setq docerr nil)
  (setq layouts (vl-catch-all-apply 'vla-get-Layouts (list doc)))
  (if (vl-catch-all-error-p layouts)
    (setq docerr T)
    (vlax-for lo layouts
      (if (/= (strcase (vla-get-Name lo)) "MODEL")
        (progn
          (setq blk (vl-catch-all-apply 'vla-get-Block (list lo)))
          (if (not (vl-catch-all-error-p blk))
            (vlax-for obj blk
              (if (PSFR:process-vla-ent obj find new wildmode)
                (setq cnt (1+ cnt))
              )
            )
          )
        )
      )
    )
  )
  (cons cnt docerr)
)

(defun PSFR:verify-doc-layouts (doc find wildmode / layouts lo blk obj grp1 remaining docerr oname)
  (setq remaining 0)
  (setq docerr nil)
  (setq layouts (vl-catch-all-apply 'vla-get-Layouts (list doc)))
  (if (vl-catch-all-error-p layouts)
    (setq docerr T)
    (vlax-for lo layouts
      (if (/= (strcase (vla-get-Name lo)) "MODEL")
        (progn
          (setq blk (vl-catch-all-apply 'vla-get-Block (list lo)))
          (if (not (vl-catch-all-error-p blk))
            (vlax-for obj blk
              (setq oname (vl-catch-all-apply 'vla-get-ObjectName (list obj)))
              (if (and (not (vl-catch-all-error-p oname))
                       (member oname '("AcDbText" "AcDbMText"))
                  )
                (progn
                  (setq grp1 (vl-catch-all-apply 'vla-get-TextString (list obj)))
                  (if (and grp1 (not (vl-catch-all-error-p grp1)))
                    (if wildmode
                      (if (PSFR:wcmatch-ci grp1 find) (setq remaining (1+ remaining)))
                      (if (vl-string-search (strcase find) (strcase grp1))
                        (setq remaining (1+ remaining))
                      )
                    )
                  )
                )
              )
            )
          )
        )
      )
    )
  )
  (cons remaining docerr)
)

(defun C:PSFR (/ find new wildmode docs doc total result cnt docerr errdocs
                 vresult vremaining vdocerr vtotal vflagged)

  (setq find (getstring T "\nFIND text/wildcard pattern: "))
  (if (= find "")
    (progn (princ "\nNo pattern entered. Command cancelled.") (princ) (exit))
  )

  (setq new (getstring T "\nREPLACE with (blank = delete match): "))

  (setq wildmode (PSFR:has-wildcard find))
  (if wildmode
    (princ "\n[Wildcard mode: whole TEXT/MTEXT string must match pattern; entire string content is replaced.]")
    (princ "\n[Literal mode: substring replace within TEXT/MTEXT content.]")
  )

  (setq docs (vla-get-Documents (vlax-get-acad-object)))
  (setq total 0)
  (setq errdocs '())

  (vlax-for doc docs
    (setq result (PSFR:process-doc-layouts doc find new wildmode))
    (setq cnt (car result))
    (setq docerr (cdr result))
    (if docerr
      (setq errdocs (cons (vla-get-Name doc) errdocs))
      (progn
        (setq total (+ total cnt))
        (if (> cnt 0)
          (princ (strcat "\n  " (vla-get-Name doc) ": " (itoa cnt) " replaced"))
        )
      )
    )
  )

  (princ (strcat "\nPSFR replace pass complete. Total replaced: " (itoa total) " across "
                 (itoa (fix (vla-get-Count docs))) " open drawing(s)."))
  (if errdocs
    (princ (strcat "\nSkipped (locked/inaccessible): "
                   (apply 'strcat (mapcar '(lambda (x) (strcat x " ")) errdocs))))
  )

  (princ "\n\n--- HARD VERIFY: rescanning all open drawings for original FIND pattern ---")
  (setq vtotal 0)
  (setq vflagged '())
  (vlax-for doc docs
    (setq vresult (PSFR:verify-doc-layouts doc find wildmode))
    (setq vremaining (car vresult))
    (setq vdocerr (cdr vresult))
    (cond
      (vdocerr
        (princ (strcat "\n  " (vla-get-Name doc) ": VERIFY SKIPPED (locked/inaccessible)"))
      )
      ((> vremaining 0)
        (setq vtotal (+ vtotal vremaining))
        (setq vflagged (cons (vla-get-Name doc) vflagged))
        (princ (strcat "\n  " (vla-get-Name doc) ": " (itoa vremaining)
                        " MATCH(ES) STILL PRESENT - NOT REPLACED"))
      )
      (T
        (princ (strcat "\n  " (vla-get-Name doc) ": clean (0 matches remain)"))
      )
    )
  )

  (if (> vtotal 0)
    (princ (strcat "\n\nVERIFY RESULT: FAILED. " (itoa vtotal)
                    " unreplaced match(es) remain in: "
                    (apply 'strcat (mapcar '(lambda (x) (strcat x " ")) (reverse vflagged)))))
    (princ "\n\nVERIFY RESULT: PASSED. No remaining matches in any open drawing.")
  )

  (princ)
)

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

(defun c:ROTALIGN () (c:RTA))
(defun c:TXTM () (c:TXTMRG))
(defun c:TEXTMERGE () (c:TXTMRG))
(defun c:TXTMR () (c:TXTMRGROT))
(defun c:T2D () (c:TXT2DIM))
(defun c:UWTX () (c:UNWRAPTEXT))
(defun c:MTF () (c:MTFIT))
(defun c:MT2ML () (c:MTEXT2MLEADER))
(defun c:QMASK () (c:QUICKMASK))

(defun c:EASYTEXT ( / cmds aliases kw n hit)
  (setq cmds '("RTA" "RTAX" "TEXTFLIP" "T2M" "TXTMRG" "TXTMRGROT" "TXTMRGCFG" "TXT2DIM" "UNWRAPTEXT" "MTFIT" "RCR" "RCI" "MTEXT2MLEADER" "PREREM" "RCGREEN" "RCQTO" "RCCFG" "CREP" "CIREP" "CAPP" "ATT2M" "QUICKMASK" "TXTLIST" "PSFR"))
  (setq aliases '(("ROTALIGN" . "RTA") ("TXTM" . "TXTMRG") ("TEXTMERGE" . "TXTMRG") ("TXTMR" . "TXTMRGROT") ("T2D" . "TXT2DIM") ("UWTX" . "UNWRAPTEXT") ("MTF" . "MTFIT") ("MT2ML" . "MTEXT2MLEADER") ("QMASK" . "QUICKMASK")))
  (princ "\n==================================================================")
  (princ "\n EASYTEXT  |  TEXT AND CALLOUT TOOLS")
  (princ "\n==================================================================")
  (princ "\n ROTATE AND FLIP")
  (princ "\n    1  RTA ............ Rotate text to a picked angle")
  (princ "\n    2  RTAX ........... Rotate text to match a line")
  (princ "\n    3  TEXTFLIP ....... Flip text upside down")
  (princ "\n CONVERT AND MERGE")
  (princ "\n    4  T2M ............ TEXT to masked MTEXT")
  (princ "\n    5  TXTMRG ......... Merge text into one MText")
  (princ "\n    6  TXTMRGROT ...... Merge text, then rotate")
  (princ "\n    7  TXTMRGCFG ...... TXTMRG settings")
  (princ "\n    8  TXT2DIM ........ Text into a dimension override")
  (princ "\n    9  UNWRAPTEXT ..... MText to a single line")
  (princ "\n   10  MTFIT .......... Fit MText width to contents")
  (princ "\n CALLOUTS")
  (princ "\n   11  RCR ............ Place a REMOVE callout")
  (princ "\n   12  RCI ............ Place an INSTALL callout")
  (princ "\n   13  MTEXT2MLEADER .. Callout from existing text")
  (princ "\n   14  PREREM ......... Tag text as REMOVE in place")
  (princ "\n   15  RCGREEN ........ Color REMOVE and INSTALL words")
  (princ "\n   16  RCQTO .......... Count REMOVE and INSTALL callouts")
  (princ "\n   17  RCCFG .......... Callout settings")
  (princ "\n COPY AND EDIT")
  (princ "\n   18  CREP ........... Copy text into another object")
  (princ "\n   19  CIREP .......... Copy text with an INSTALL line")
  (princ "\n   20  CAPP ........... Append text, delete source")
  (princ "\n   21  ATT2M .......... Attribute values to MText")
  (princ "\n   22  QUICKMASK ...... Add a background mask")
  (princ "\n   23  TXTLIST ........ List text and layers")
  (princ "\n   24  PSFR ........... Find and replace in all open drawings")
  (princ "\n------------------------------------------------------------------")
  (setq kw (strcase (vl-string-trim " " (getstring "\nNumber or command name <exit>: "))))
  (cond
    ((= kw "") (setq hit nil))
    ((and (= kw (itoa (setq n (atoi kw)))) (> n 0) (<= n (length cmds)))
     (setq hit (nth (1- n) cmds)))
    ((member kw cmds) (setq hit kw))
    ((assoc kw aliases) (setq hit (cdr (assoc kw aliases))))
    (T (princ (strcat "\n" kw " is not on the EASYTEXT menu.")))
  )
  (if hit
    (progn
      (princ (strcat "\n" hit))
      (eval (list (read (strcat "C:" hit))))
    )
  )
  (princ)
)

(defun c:EASYTXT () (c:EASYTEXT))

(princ "\nEASYTEXT loaded. Type EASYTEXT for the menu.")
(princ)
