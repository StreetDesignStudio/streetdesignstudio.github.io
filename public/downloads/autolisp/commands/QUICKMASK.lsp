;;; QUICKMASK.lsp
;;;
;;; Adds a background mask to selected MText and text-content
;;; multileaders.
;;;
;;; Use it: Make text readable over hatching or linework in one step.
;;;
;;; Command: QUICKMASK   Aliases: QMASK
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

(defun c:QUICKMASK ( / *error* ss ssf i ent etype mcount lcount lfailcount cmdecho undo-open)
  (defun *error* (msg)
    (if undo-open
      (vl-catch-all-apply 'command-s (list "._undo" "_end")))
    (if cmdecho (setvar "CMDECHO" cmdecho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nQUICKMASK error: " msg)))
    (princ))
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
      (setq undo-open T)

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
      (setq undo-open nil)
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

(defun c:QMASK () (c:QUICKMASK))

(defun vscale (a s) (list (* (car a) s) (* (cadr a) s)))

(princ "\nQUICKMASK loaded. Type QUICKMASK to run it.")
(princ)
