; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R005
; Command : C:SDSCHLEN
; Title   : Total length of selected curves
; Usage   : Run SDSCHLEN and select lines, polylines, arcs, circles, ellipses,
;           or splines to compute and report their combined length.

(vl-load-com)

(defun sds:chlen-layer-locked-p (lay / tbl g70)
  (if (and lay (= (type lay) 'STR) (setq tbl (tblsearch "LAYER" lay)) (setq g70 (assoc 70 tbl)))
    (= 4 (logand 4 (cdr g70)))
    nil
  )
)

(defun C:SDSCHLEN ( / *error* old-cmdecho old-dimzin undo-flag ss i n ent
                      end-param seg-len total-len cnt sds-undo-doc)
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
      (princ (strcat "\nSDSCHLEN error: " msg))
    )
    (princ)
  )

  (vl-load-com)
  (setq old-cmdecho (getvar "CMDECHO")
        old-dimzin  (getvar "DIMZIN")
        undo-flag   nil
        total-len   0.0
        cnt         0
  )
  (if old-cmdecho (setvar "CMDECHO" 0))
  (if old-dimzin (setvar "DIMZIN" 0))

  (princ "\nSelect curves to measure total length: ")
  (setq ss (ssget '((0 . "LINE,LWPOLYLINE,POLYLINE,ARC,CIRCLE,ELLIPSE,SPLINE"))))
  (if (null ss)
    (princ "\nNo curves selected.")
    (progn
      (vla-StartUndoMark sds-undo-doc)
      (setq undo-flag T)
      (setq i 0
            n (sslength ss)
      )
      (while (< i n)
        (setq ent       (ssname ss i)
              end-param (vlax-curve-getEndParam ent)
              seg-len   (if end-param (vlax-curve-getDistAtParam ent end-param) nil)
        )
        (if (and seg-len (numberp seg-len))
          (setq total-len (+ total-len (float seg-len))
                cnt       (+ cnt 1)
          )
        )
        (setq i (+ i 1))
      )
      (setq undo-flag nil)
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (princ (strcat "\nCurves measured: " (itoa cnt)
                     " | Total length: " (rtos total-len 2 4)))
    )
  )

  (if old-dimzin (setvar "DIMZIN" old-dimzin))
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
