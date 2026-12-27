;;; BOXBOUND.lsp
;;;
;;; Draws a rectangle around a selection, offset outward by a set
;;; distance.
;;;
;;; Use it: Draw a frame or clip boundary around a group with a set
;;; clearance.
;;;
;;; Command: BOXBOUND
;;; Settings: BOXBOUNDCFG (included in this file)
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (not (boundp '*BB:MODE*)) (setq *BB:MODE* "UCS"))

(if (not (boundp '*BB:OFFSET*)) (setq *BB:OFFSET* 0.0))

(defun bb-fold (pt minpt maxpt)
  (list
    (list (min (car minpt) (car pt)) (min (cadr minpt) (cadr pt)))
    (list (max (car maxpt) (car pt)) (max (cadr maxpt) (cadr pt)))
  )
)

(defun bb-fold-frame-to-wcs (framept)
  (if (= *BB:MODE* "UCS")
    (trans framept 1 0)
    framept
  )
)

(defun bb:print-settings ( / )
  (princ "\n--- BOXBOUND SETTINGS ---")
  (princ (strcat "\n  M  Axis mode      : " *BB:MODE* "  (UCS/WCS)"))
  (princ (strcat "\n  D  Default offset : " (rtos *BB:OFFSET* 2 3)))
  (princ "\n  Q  Done")
)

(defun c:BOXBOUNDCFG ( / kw done newval)
  (setq done nil)
  (while (not done)
    (bb:print-settings)
    (initget "M D Q")
    (setq kw (getkword "\nOption [M/D/Q] <Q>: "))
    (cond
      ((= kw "M")
       (initget "UCS WCS")
       (setq newval (getkword (strcat "\nAxis mode [UCS/WCS] <" *BB:MODE* ">: ")))
       (if newval (setq *BB:MODE* newval))
      )
      ((= kw "D")
       (initget 6)
       (setq newval (getreal (strcat "\nDefault offset <" (rtos *BB:OFFSET* 2 3) ">: ")))
       (if newval (setq *BB:OFFSET* newval))
      )
      ((or (null kw) (= kw "Q")) (setq done T))
    )
  )
  (princ)
)

(defun bb-insert-wcs-extents (ent obj / doc srcarr copyresult tmpobj tmpent
                                subs sub subext minpt maxpt result)
  (setq result nil)
  (setq doc (vla-get-activedocument (vlax-get-acad-object)))
  (setq srcarr (vlax-make-safearray vlax-vbObject '(0 . 0)))
  (vlax-safearray-put-element srcarr 0 obj)
  (setq copyresult (vl-catch-all-apply 'vla-copyobjects
                      (list doc srcarr (vla-get-modelspace doc))))
  (setq tmpobj nil tmpent nil)
  (if (and (not (vl-catch-all-error-p copyresult)) copyresult)
    (progn
      (setq tmpobj (vlax-safearray-get-element (vlax-variant-value copyresult) 0))
      (setq tmpent (vlax-vla-object->ename tmpobj))
    )
  )
  (if tmpent
    (progn
      (setq subs (vl-catch-all-apply 'vlax-invoke (list tmpobj 'explode)))
      (if (and (not (vl-catch-all-error-p subs)) subs)
        (progn
          (setq minpt nil maxpt nil)
          (foreach sub subs
            (setq subext (vl-catch-all-apply 'bb-entity-wcs-extents
                           (list (vlax-vla-object->ename sub))))
            (if (and subext (not (vl-catch-all-error-p subext)))
              (progn
                (if (null minpt)
                  (progn (setq minpt (car subext)) (setq maxpt (cadr subext)))
                  (progn
                    (setq minpt (car (bb-fold (car subext) minpt maxpt)))
                    (setq maxpt (cadr (bb-fold (car subext) minpt maxpt)))
                    (setq minpt (car (bb-fold (cadr subext) minpt maxpt)))
                    (setq maxpt (cadr (bb-fold (cadr subext) minpt maxpt)))
                  )
                )
              )
            )
          )
          (if minpt (setq result (list minpt maxpt)))
          (foreach sub subs
            (vl-catch-all-apply 'vla-delete (list sub))
          )
        )
      )
      (vl-catch-all-apply 'vla-delete (list tmpobj))
    )
  )
  result
)

(defun bb-entity-wcs-extents (ent / obj etype minpt maxpt bb bbmin bbmax
                              corners c curveobj sp ep startparam totparam nsamp k
                              pparam pt result)
  (setq result nil)
  (setq obj (vl-catch-all-apply 'vlax-ename->vla-object (list ent)))
  (if (or (null obj) (vl-catch-all-error-p obj))
    nil
    (progn
      (setq etype (cdr (assoc 0 (entget ent))))
      (cond

        ((member etype '("LINE" "ARC" "CIRCLE" "ELLIPSE" "LWPOLYLINE" "SPLINE" "POLYLINE"))
         (setq curveobj obj)
         (setq sp (vl-catch-all-apply 'vlax-curve-getStartPoint (list curveobj)))
         (setq ep (vl-catch-all-apply 'vlax-curve-getEndPoint (list curveobj)))
         (if (or (vl-catch-all-error-p sp) (vl-catch-all-error-p ep))
           (setq result nil)
           (progn
             (setq totparam (vl-catch-all-apply 'vlax-curve-getEndParam (list curveobj)))
             (if (vl-catch-all-error-p totparam) (setq totparam nil))
             ;; an arc's parameters are angles, so they do not start at 0
             (setq startparam (vl-catch-all-apply 'vlax-curve-getStartParam (list curveobj)))
             (if (or (null startparam) (vl-catch-all-error-p startparam)) (setq startparam 0.0))
             (setq nsamp 24)
             (setq c sp)
             (setq minpt (list (car c) (cadr c)) maxpt (list (car c) (cadr c)))
             (setq c ep)
             (setq minpt (car (bb-fold c minpt maxpt)))
             (setq maxpt (cadr (bb-fold c minpt maxpt)))
             (if totparam
               (progn
                 (setq k 0)
                 (repeat (1+ nsamp)
                   (setq pparam (+ startparam (* (- totparam startparam) (/ (float k) nsamp))))
                   (setq pt (vl-catch-all-apply 'vlax-curve-getPointAtParam (list curveobj pparam)))
                   (if (and pt (not (vl-catch-all-error-p pt)))
                     (progn
                       (setq c pt)
                       (setq minpt (car (bb-fold c minpt maxpt)))
                       (setq maxpt (cadr (bb-fold c minpt maxpt)))
                     )
                   )
                   (setq k (1+ k))
                 )
               )
             )
             (setq result (list minpt maxpt))
           )
         )
        )

        ((= etype "INSERT")
         (setq result (bb-insert-wcs-extents ent obj))
        )

        (T
         (setq bbmin nil bbmax nil)
         (setq bb (vl-catch-all-apply 'vla-getboundingbox (list obj 'bbmin 'bbmax)))
         (if (or (vl-catch-all-error-p bb)
                 (null bbmin) (null bbmax)
                 (not (vlax-safearray-type bbmin))
                 (not (vlax-safearray-type bbmax)))
           (setq result nil)
           (progn
             (setq bbmin (vlax-safearray->list bbmin))
             (setq bbmax (vlax-safearray->list bbmax))
             (setq corners (list
                             (list (car bbmin) (cadr bbmin))
                             (list (car bbmax) (cadr bbmin))
                             (list (car bbmax) (cadr bbmax))
                             (list (car bbmin) (cadr bbmax))
                           ))
             (setq minpt (car corners) maxpt (car corners))
             (foreach c corners
               (setq minpt (car (bb-fold c minpt maxpt)))
               (setq maxpt (cadr (bb-fold c minpt maxpt)))
             )
             (setq result (list minpt maxpt))
           )
         )
        )
      )
      result
    )
  )
)

(defun bb-make-wcs-rect (minpt maxpt / x0 y0 x1 y1 p1 p2 p3 p4)
  (setq x0 (car minpt) y0 (cadr minpt) x1 (car maxpt) y1 (cadr maxpt))
  (setq p1 (bb-fold-frame-to-wcs (list x0 y0 0.0)))
  (setq p2 (bb-fold-frame-to-wcs (list x1 y0 0.0)))
  (setq p3 (bb-fold-frame-to-wcs (list x1 y1 0.0)))
  (setq p4 (bb-fold-frame-to-wcs (list x0 y1 0.0)))
  (entmakex
    (list
      '(0 . "LWPOLYLINE")
      '(100 . "AcDbEntity")
      '(100 . "AcDbPolyline")
      (cons 90 4)
      (cons 70 1)
      (cons 10 (list (car p1) (cadr p1)))
      (cons 10 (list (car p2) (cadr p2)))
      (cons 10 (list (car p3) (cadr p3)))
      (cons 10 (list (car p4) (cadr p4)))
      (cons 210 (list 0.0 0.0 1.0))
    )
  )
)

(defun c:BOXBOUND ( / *error* ss i ent ext minpt maxpt offd obminpt
                    obmaxpt offbox oldos oldcmdecho skipped)

  (defun *error* (msg)
    (if (and oldos (/= (getvar "OSMODE") oldos)) (setvar "OSMODE" oldos))
    (if (and oldcmdecho (/= (getvar "CMDECHO") oldcmdecho)) (setvar "CMDECHO" oldcmdecho))
    (if (not (member msg '("Function cancelled" "quit / exit abort")))
      (princ (strcat "\nBOXBOUND error: " msg))
    )
    (princ)
  )

  (setq ss (ssget))
  (if (null ss)
    (progn (princ "\nNo entities selected.") (princ))
    (progn
      (setq offd (getreal (strcat "\nOffset distance from bounding box <" (rtos *BB:OFFSET* 2 3) ">: ")))
      (if (null offd) (setq offd *BB:OFFSET*))
      (if (< offd 0.0) (setq offd (- offd)))

      (setq oldos (getvar "OSMODE"))
      (setq oldcmdecho (getvar "CMDECHO"))
      (setvar "OSMODE" 0)
      (setvar "CMDECHO" 0)

      (setq minpt nil maxpt nil skipped 0)
      (setq i 0)
      (repeat (sslength ss)
        (setq ent (ssname ss i))
        (setq ext (bb-entity-wcs-extents ent))
        (if ext
          (progn
            (if (null minpt)
              (progn (setq minpt (car ext)) (setq maxpt (cadr ext)))
              (progn
                (setq minpt (car (bb-fold (car ext) minpt maxpt)))
                (setq maxpt (cadr (bb-fold (car ext) minpt maxpt)))
                (setq minpt (car (bb-fold (cadr ext) minpt maxpt)))
                (setq maxpt (cadr (bb-fold (cadr ext) minpt maxpt)))
              )
            )
          )
          (progn
            (setq skipped (1+ skipped))
            (princ (strcat "\n  [entity type " (cdr (assoc 0 (entget ent))) " could not be measured - skipped from extents]"))
          )
        )
        (setq i (1+ i))
      )

      (if (null minpt)
        (progn
          (setvar "OSMODE" oldos) (setvar "CMDECHO" oldcmdecho)
          (princ "\nNo measurable geometry in selection.") (princ)
        )
        (progn
          (setq obminpt (list (- (car minpt) offd) (- (cadr minpt) offd)))
          (setq obmaxpt (list (+ (car maxpt) offd) (+ (cadr maxpt) offd)))
          (setq offbox (bb-make-wcs-rect obminpt obmaxpt))

          (if (null offbox)
            (princ "\n  [FAILED: entmakex returned nil - offset box was not created]")
            (progn
              (vl-catch-all-apply 'vla-put-color (list (vlax-ename->vla-object offbox) 6))
              (command "_.ZOOM" "_Object" ss "")
              (command "_.ZOOM" "0.8X")
              (princ (strcat "\nOffset box created at " (rtos offd 2 3)
                              " (magenta, ename " (vl-princ-to-string offbox) "). "
                              (itoa skipped) " entit"
                              (if (= skipped 1) "y" "ies")
                              " skipped from extents."))
            )
          )

          (setvar "OSMODE" oldos)
          (setvar "CMDECHO" oldcmdecho)
        )
      )
    )
  )
  (princ)
)

(princ "\nBOXBOUND loaded. Type BOXBOUND to run it.")
(princ)
