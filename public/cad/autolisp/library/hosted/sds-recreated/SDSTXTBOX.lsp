; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R021
; Command : C:SDSTXTBOX
; Title   : Draw padded bounding box around text
; Usage   : Select single-line TEXT entities and enter a padding factor
;           (fraction of text height, default 0.35) to draw a closed
;           rectangular LWPOLYLINE frame around each unlocked TEXT entity.
(vl-load-com)

(defun sds:txtbox-layer-locked-p (lay / tbl flags)
  (if (and lay
           (= (type lay) 'STR)
           (setq tbl (tblsearch "LAYER" lay))
           (setq flags (cdr (assoc 70 tbl))))
    (= 4 (logand 4 flags))
    nil
  )
)

(defun sds:xform-pt (ins rot lx ly / c s)
  (setq c (cos rot)
        s (sin rot))
  (list
    (+ (float (car ins)) (- (* lx c) (* ly s)))
    (+ (float (cadr ins)) (+ (* lx s) (* ly c)))
  )
)

(defun C:SDSTXTBOX ( / *error* old-cmdecho undo-flag ss factor i ent edata
                       lay tb h rot ins pad ll ur x1 y1 x2 y2
                       p1 p2 p3 p4 cnt skipped sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho
      (setvar "CMDECHO" old-cmdecho)
    )
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and msg
             (/= msg "")
             (not (member (strcase msg)
                          '("FUNCTION CANCELLED" "QUIT / EXIT ABORT" "CONSOLE BREAK"))))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        undo-flag   nil)
  (setvar "CMDECHO" 0)

  (princ "\nSelect single-line TEXT entities to box: ")
  (setq ss (ssget '((0 . "TEXT"))))

  (if (and ss (> (sslength ss) 0))
    (progn
      (setq factor (getreal "\nPadding factor as fraction of text height <0.35>: "))
      (if (null factor)
        (setq factor 0.35)
        (setq factor (float factor))
      )
      (if (< factor 0.0)
        (setq factor 0.0)
      )

      (vla-StartUndoMark sds-undo-doc)
      (setq undo-flag T
            i         0
            cnt       0
            skipped   0)

      (while (< i (sslength ss))
        (setq ent   (ssname ss i)
              edata (entget ent)
              lay   (cond ((cdr (assoc 8 edata))) ((getvar "CLAYER"))))
        (if (sds:txtbox-layer-locked-p lay)
          (setq skipped (1+ skipped))
          (if (and (setq ins (cdr (assoc 10 edata)))
                   (setq tb (textbox edata)))
            (progn
              (setq h   (float (cond ((cdr (assoc 40 edata))) (2.5)))
                    rot (float (cond ((cdr (assoc 50 edata))) (0.0)))
                    pad (* factor h)
                    ll  (car tb)
                    ur  (cadr tb)
                    x1  (- (float (car ll)) pad)
                    y1  (- (float (cadr ll)) pad)
                    x2  (+ (float (car ur)) pad)
                    y2  (+ (float (cadr ur)) pad)
                    p1  (sds:xform-pt ins rot x1 y1)
                    p2  (sds:xform-pt ins rot x2 y1)
                    p3  (sds:xform-pt ins rot x2 y2)
                    p4  (sds:xform-pt ins rot x1 y2))
              (if (entmakex
                    (list
                      (cons 0 "LWPOLYLINE")
                      (cons 100 "AcDbEntity")
                      (cons 8 lay)
                      (cons 100 "AcDbPolyline")
                      (cons 90 4)
                      (cons 70 1)
                      (list 10 (car p1) (cadr p1))
                      (list 10 (car p2) (cadr p2))
                      (list 10 (car p3) (cadr p3))
                      (list 10 (car p4) (cadr p4))
                    )
                  )
                (setq cnt (1+ cnt))
              )
            )
          )
        )
        (setq i (1+ i))
      )

      (if undo-flag
        (progn
          (setq undo-flag nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        )
      )

      (princ (strcat "\nCreated " (itoa cnt) " text box(es)."))
      (if (> skipped 0)
        (princ (strcat " Skipped " (itoa skipped) " on locked layer(s)."))
      )
    )
    (princ "\nNo TEXT entities selected.")
  )

  (if old-cmdecho
    (setvar "CMDECHO" old-cmdecho)
  )
  (princ)
)

(princ)
