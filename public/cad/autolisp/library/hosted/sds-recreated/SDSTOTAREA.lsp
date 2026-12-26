; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R012
; Command : C:SDSTOTAREA
; Title   : Sum areas of selected closed shapes
; Usage   : Run SDSTOTAREA and select CIRCLE and LWPOLYLINE objects to sum
;           and report the combined area of all closed shapes.

(vl-load-com)

(defun sds:totarea-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun sds:totarea-closed-p (edata / etype g70 flg)
  (setq etype (cdr (assoc 0 edata)))
  (cond
    ((= etype "CIRCLE") T)
    ((= etype "LWPOLYLINE")
      (setq g70 (assoc 70 edata)
            flg (if g70 (cdr g70) 0)
      )
      (= 1 (logand flg 1))
    )
    (T nil)
  )
)

(defun C:SDSTOTAREA ( / *error* old-cmdecho old-dimzin undo-flag ss i n ent
                        edata area total-area cnt skip-cnt sds-undo-doc)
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
             (not (member (strcase msg)
                          '("FUNCTION CANCELLED" "QUIT / EXIT ABORT" "CONSOLE BREAK"))))
      (princ (strcat "\nSDSTOTAREA error: " msg))
    )
    (princ)
  )

  (vl-load-com)
  (setq old-cmdecho (getvar "CMDECHO")
        old-dimzin  (getvar "DIMZIN")
        undo-flag   nil
        total-area  0.0
        cnt         0
        skip-cnt    0
  )
  (if old-cmdecho (setvar "CMDECHO" 0))
  (if old-dimzin (setvar "DIMZIN" 0))

  (princ "\nSelect circles and closed polylines: ")
  (setq ss (ssget '((0 . "CIRCLE,LWPOLYLINE"))))
  (if (null ss)
    (princ "\nNo circles or polylines selected.")
    (progn
      (vla-StartUndoMark sds-undo-doc)
      (setq undo-flag T)
      (setq i 0
            n (sslength ss)
      )
      (while (< i n)
        (setq ent   (ssname ss i)
              edata (entget ent)
        )
        (if (sds:totarea-closed-p edata)
          (progn
            (setq area (vlax-curve-getArea ent))
            (if (and area (numberp area))
              (setq total-area (+ total-area (abs (float area)))
                    cnt        (+ cnt 1)
              )
            )
          )
          (setq skip-cnt (+ skip-cnt 1))
        )
        (setq i (+ i 1))
      )
      (setq undo-flag nil)
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (princ (strcat "\nClosed shapes: " (itoa cnt)
                     " | Total area: " (rtos total-area 2 3)
                     (if (> skip-cnt 0)
                       (strcat " (skipped " (itoa skip-cnt) " open polyline(s))")
                       ""
                     )))
    )
  )

  (if old-dimzin (setvar "DIMZIN" old-dimzin))
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
