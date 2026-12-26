; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R070
; Command : C:SDSCONDUIT
; Title   : Draw traffic signal conduit run polyline with aligned callout
; Usage   : Run SDSCONDUIT, enter run ID and conduit spec, pick start point
;           and subsequent vertices (Enter to finish).

(vl-load-com)

(defun sds:conduit-layer-locked-p (lay / tbl flg)
  (and lay
       (= (type lay) 'STR)
       (setq tbl (tblsearch "LAYER" lay))
       (setq flg (cdr (assoc 70 tbl)))
       (= 4 (logand 4 flg))
  )
)

(defun sds:conduit-readable-angle (ang / two-pi half-pi)
  (setq two-pi (* 2.0 pi)
        half-pi (/ pi 2.0))
  (while (< ang 0.0) (setq ang (+ ang two-pi)))
  (while (>= ang two-pi) (setq ang (- ang two-pi)))
  (if (and (> ang (+ half-pi 1e-6)) (<= ang (+ (* 1.5 pi) 1e-6)))
    (setq ang (- ang pi))
  )
  (while (< ang 0.0) (setq ang (+ ang two-pi)))
  ang
)

(defun sds:conduit-make-lwpoly (pts closed lay width / hdr verts p)
  (setq hdr
    (list
      '(0 . "LWPOLYLINE")
      '(100 . "AcDbEntity")
      (cons 8 lay)
      '(100 . "AcDbPolyline")
      (cons 90 (length pts))
      (cons 70 (if closed 1 0))
    )
  )
  (if (and width (> width 0.0))
    (setq hdr (append hdr (list (cons 43 (float width)))))
  )
  (setq verts nil)
  (foreach p pts
    (setq verts (cons (list 10 (float (car p)) (float (cadr p))) verts))
    (if (and width (> width 0.0))
      (setq verts
        (cons (cons 41 (float width))
          (cons (cons 40 (float width)) verts)
        )
      )
    )
  )
  (entmakex (append hdr (reverse verts)))
)

(defun sds:conduit-make-text (pt txt h rot lay)
  (entmakex
    (list
      '(0 . "TEXT")
      '(100 . "AcDbEntity")
      (cons 8 lay)
      '(100 . "AcDbText")
      (list 10 (float (car pt)) (float (cadr pt)) 0.0)
      (cons 40 (float h))
      (cons 1 txt)
      (cons 50 (float rot))
      (cons 7 (getvar "TEXTSTYLE"))
      '(100 . "AcDbText")
    )
  )
)

(defun sds:conduit-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun c:SDSCONDUIT (/ *error* old-cmdecho old-dimzin undo-flag
                       runId spec pU pLastU pW pLastW pts lay
                       plEnt endParam totalLen midPt midParam deriv
                       tx ty rot nx ny txtHt pLbl lblTxt sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-dimzin (setvar "DIMZIN" old-dimzin))
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and msg
             (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        old-dimzin  (getvar "DIMZIN")
        undo-flag   nil)
  (setvar "CMDECHO" 0)
  (setvar "DIMZIN" 0)

  (setq runId (getstring T "\nConduit run ID <R1>: "))
  (if (or (null runId) (= runId "")) (setq runId "R1"))
  (setq spec (getstring T "\nConduit spec <2\" PVC>: "))
  (if (or (null spec) (= spec "")) (setq spec "2\" PVC"))

  (setq pU (getpoint "\nSelect conduit start point: "))
  (if (null pU)
    (princ "\nNo start point selected.")
    (progn
      (setq pLastU pU
            pLastW (trans pU 1 0)
            pts (list (list (float (car pLastW)) (float (cadr pLastW)))))
      (while (setq pU (getpoint pLastU "\nSelect next conduit vertex <Enter to finish>: "))
        (setq pW (trans pU 1 0))
        (if (> (distance (list (float (car pW)) (float (cadr pW)))
                         (list (float (car pLastW)) (float (cadr pLastW))))
               1e-6)
          (progn
            (setq pts (cons (list (float (car pW)) (float (cadr pW))) pts)
                  pLastU pU
                  pLastW pW)
          )
          (princ "\nDuplicate vertex skipped.")
        )
      )
      (setq pts (reverse pts)
            lay (getvar "CLAYER"))
      (cond
        ((< (length pts) 2)
         (princ "\nAt least 2 distinct vertices are required. Conduit run cancelled.")
        )
        ((sds:conduit-layer-locked-p lay)
         (princ (strcat "\nCurrent layer \"" lay "\" is locked. Unlock or switch layers first."))
        )
        (T
         (vla-StartUndoMark sds-undo-doc)
         (setq undo-flag T)
         (setq plEnt (sds:conduit-make-lwpoly pts nil lay nil))
         (if plEnt
           (progn
             (setq endParam (vlax-curve-getEndParam plEnt)
                   totalLen (vlax-curve-getDistAtParam plEnt endParam)
                   midPt (vlax-curve-getPointAtDist plEnt (/ totalLen 2.0))
                   midParam (vlax-curve-getParamAtDist plEnt (/ totalLen 2.0))
                   deriv (if midParam (vlax-curve-getFirstDeriv plEnt midParam) nil))
             (if (and midPt deriv)
               (progn
                 (setq tx (float (car deriv))
                       ty (float (cadr deriv))
                       rot (sds:conduit-readable-angle (atan ty tx))
                       nx (- (sin rot))
                       ny (cos rot)
                       txtHt (sds:conduit-textsize)
                       pLbl (list (+ (float (car midPt)) (* 0.75 txtHt nx))
                                  (+ (float (cadr midPt)) (* 0.75 txtHt ny))
                                  0.0)
                       lblTxt (strcat runId ": " spec " (" (rtos totalLen 2 2) " FT)"))
                 (sds:conduit-make-text pLbl lblTxt txtHt rot lay)
                 (princ (strcat "\nCreated conduit run: " lblTxt))
               )
             )
           )
         )
         (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
         (setq undo-flag nil)
        )
      )
    )
  )

  (if old-dimzin (setvar "DIMZIN" old-dimzin))
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
