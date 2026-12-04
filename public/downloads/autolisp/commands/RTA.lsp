;;; RTA.lsp
;;;
;;; Rotates selected TEXT, MTEXT and multileaders to one angle defined
;;; by two picked points. Each object turns about its own insertion
;;; point.
;;;
;;; Use it: Rotate dozens of street names or labels to read along a
;;; skewed road in one pass. Native ROTATE turns them as a group about
;;; one point, which moves them; RTA keeps each in place.
;;;
;;; Command: RTA   Aliases: ROTALIGN
;;; From the EASYTEXT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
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

(princ "\nRTA loaded. Type RTA to run it.")
(princ)
