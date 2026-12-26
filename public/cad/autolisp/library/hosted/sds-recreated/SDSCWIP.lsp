; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R019
; Command : C:SDSCWIP
; Title   : Polygonal circle approximation boundary
; Usage   : Run SDSCWIP, select a CIRCLE, and enter a segment count N
;           (default 36, clamped to 8..128) to create a closed LWPOLYLINE.
(vl-load-com)

(defun sds:cwip-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun C:SDSCWIP ( / *error* old-cmdecho undo-flag sel ent edata lay cen rad
                     cx cy segs step i ang vx vy vtx-list sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and msg
             (not (member (strcase msg)
                          '("FUNCTION CANCELLED" "QUIT / EXIT ABORT" "CONSOLE BREAK"))))
      (princ (strcat "\nSDSCWIP error: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO"))
  (if old-cmdecho (setvar "CMDECHO" 0))
  (setq undo-flag nil)

  (setq sel (entsel "\nSelect circle to approximate: "))
  (cond
    ((null sel)
      (princ "\nNo entity selected.")
    )
    ((progn
       (setq ent   (car sel)
             edata (entget ent)
             lay   (cdr (assoc 8 edata))
       )
       (/= (cdr (assoc 0 edata)) "CIRCLE")
     )
      (princ "\nSelected entity is not a CIRCLE.")
    )
    ((sds:cwip-layer-locked-p lay)
      (princ (strcat "\nLayer \"" lay "\" is locked; boundary not created."))
    )
    (T
      (setq segs (getint "\nEnter number of segments [8-128] <36>: "))
      (if (null segs) (setq segs 36))
      (if (< segs 8) (setq segs 8))
      (if (> segs 128) (setq segs 128))
      (setq cen (cdr (assoc 10 edata))
            rad (float (cdr (assoc 40 edata)))
      )
      (if (<= rad 1e-9)
        (princ "\nInvalid circle radius.")
        (progn
          (setq cx       (float (car cen))
                cy       (float (cadr cen))
                step     (/ (* 2.0 pi) (float segs))
                vtx-list nil
                i        0
          )
          (while (< i segs)
            (setq ang      (* (float i) step)
                  vx       (+ cx (* rad (cos ang)))
                  vy       (+ cy (* rad (sin ang)))
                  vtx-list (append vtx-list
                                   (list
                                     (list 10 vx vy)
                                     '(40 . 0.0)
                                     '(41 . 0.0)
                                     '(42 . 0.0)
                                   ))
                  i        (+ i 1)
            )
          )
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-flag T)
          (entmakex
            (append
              (list
                '(0 . "LWPOLYLINE")
                '(100 . "AcDbEntity")
                (cons 8 lay)
                '(100 . "AcDbPolyline")
                (cons 90 segs)
                '(70 . 1)
              )
              vtx-list
            )
          )
          (setq undo-flag nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (princ (strcat "\nCreated " (itoa segs) "-sided closed polyline on layer \"" lay "\"."))
        )
      )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
