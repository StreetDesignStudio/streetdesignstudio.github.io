;;; SDSSIGLEG.lsp - Traffic Signal Plan Symbol Legend Grid (SDS-R126)
;;; Street Design Studio — Original AutoLISP Utility
;;; Generates a framed 2-column signal legend with 6 data-driven symbol rows.
(vl-load-com)

(defun sds:slg-rows ()
  '(
    ("SIGNAL POLE"
      (circ (-0.40 0.0) 0.22)
      (seg  (-0.18 0.0) (0.68 0.0)))
    ("PULL BOX"
      (poly ((-0.32 -0.24) (0.32 -0.24) (0.32 0.24) (-0.32 0.24))))
    ("CONTROLLER CABINET"
      (poly ((-0.58 -0.28) (0.58 -0.28) (0.58 0.28) (-0.58 0.28)))
      (seg  (-0.58 -0.28) (0.58 0.28)))
    ("DETECTOR LOOP"
      (poly ((-0.46 -0.28) (0.46 -0.28) (0.60 -0.14) (0.60 0.14)
             (0.46 0.28) (-0.46 0.28) (-0.60 0.14) (-0.60 -0.14))))
    ("PEDESTRIAN HEAD"
      (circ (-0.32 0.0) 0.20)
      (seg  (-0.12 0.0) (0.54 0.0))
      (seg  (0.54 0.0)  (0.36 0.14))
      (seg  (0.54 0.0)  (0.36 -0.14)))
    ("CONDUIT RUN"
      (seg  (-0.72 0.0) (-0.30 0.0))
      (seg  (-0.18 0.0) (0.18 0.0))
      (seg  (0.30 0.0)  (0.72 0.0)))
   )
)

(defun sds:slg-emit (tags vals)
  (entmakex (mapcar 'cons tags vals))
)

(defun sds:slg-pt (base sc ux uy uv / u v)
  (setq u (* (float (car uv)) (float sc))
        v (* (float (cadr uv)) (float sc)))
  (list (+ (float (car base)) (* u (float (car ux))) (* v (float (car uy))))
        (+ (float (cadr base)) (* u (float (cadr ux))) (* v (float (cadr uy))))
        (if (caddr base) (float (caddr base)) 0.0))
)

(defun sds:slg-poly (base sc ux uy uvList)
  (entmakex
    (append
      (mapcar 'cons
        '(0 100 100 90 70 38)
        (list "LWPOLYLINE" "AcDbEntity" "AcDbPolyline"
              (length uvList) 1 (if (caddr base) (float (caddr base)) 0.0)))
      (mapcar
        '(lambda (uv / p)
           (setq p (sds:slg-pt base sc ux uy uv))
           (list 10 (car p) (cadr p)))
        uvList)))
)

(defun sds:slg-text (pt ht rot caption hAlign vAlign)
  (sds:slg-emit
    '(0 10 40 1 50 72 11 73)
    (list "TEXT" pt (float ht) caption (float rot) hAlign pt vAlign))
)

(defun sds:slg-glyph (ctr sc ux uy spec)
  (cond
    ((= (car spec) 'circ)
      (sds:slg-emit
        '(0 10 40)
        (list "CIRCLE" (sds:slg-pt ctr sc ux uy (cadr spec)) (* (caddr spec) sc))))
    ((= (car spec) 'seg)
      (sds:slg-emit
        '(0 10 11)
        (list "LINE"
              (sds:slg-pt ctr sc ux uy (cadr spec))
              (sds:slg-pt ctr sc ux uy (caddr spec)))))
    ((= (car spec) 'poly)
      (sds:slg-poly ctr sc ux uy (cadr spec)))
  )
)

(defun sds:slg-grid (origin rowH rowCnt ux uy ucsRot / totW totH hdrH col1W idx yDiv)
  (setq hdrH  1.2
        col1W 2.4
        totW  10.0
        totH  (+ hdrH rowCnt))
  (sds:slg-poly origin rowH ux uy
    (list (list 0.0 0.0) (list totW 0.0)
          (list totW (- totH)) (list 0.0 (- totH))))
  (sds:slg-emit '(0 10 11)
    (list "LINE"
          (sds:slg-pt origin rowH ux uy (list col1W (- hdrH)))
          (sds:slg-pt origin rowH ux uy (list col1W (- totH)))))
  (setq idx 0)
  (repeat rowCnt
    (setq yDiv (- (+ hdrH idx)))
    (sds:slg-emit '(0 10 11)
      (list "LINE"
            (sds:slg-pt origin rowH ux uy (list 0.0 yDiv))
            (sds:slg-pt origin rowH ux uy (list totW yDiv))))
    (setq idx (1+ idx))
  )
  (sds:slg-text
    (sds:slg-pt origin rowH ux uy (list (* 0.5 totW) (* -0.5 hdrH)))
    (* 0.42 rowH)
    ucsRot
    "TRAFFIC SIGNAL LEGEND"
    1 2)
)

(defun C:SDSSIGLEG (/ *error* savedEcho undoActive pIns pInsW ux uy ucsRot rawH rowH
                      rows idx yMid symCtr lblPt entry spec sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (errMsg)
    (if savedEcho (setvar "CMDECHO" savedEcho))
    (if undoActive
      (progn (setq undoActive nil) (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc)))
    )
    (if (and (= (type errMsg) 'STR)
             (not (member (strcase errMsg)
                    '("FUNCTION CANCELLED" "QUIT / EXIT ABORT" "CONSOLE BREAK"))))
      (princ (strcat "\nSDSSIGLEG aborted: " errMsg))
    )
    (princ)
  )

  (setq pIns (getpoint "\nLegend upper-left insertion point: "))
  (if (null pIns)
    (princ "\nSDSSIGLEG: No insertion point specified.")
    (progn
      (setq rawH (getreal "\nLegend row height <5.0>: "))
      (setq rowH (if (null rawH) 5.0 rawH))
      (if (<= rowH 0.0)
        (princ "\nSDSSIGLEG: Row height must be greater than zero.")
        (progn
          (setq pInsW     (trans pIns 1 0)
                ux        (trans '(1.0 0.0 0.0) 1 0 T)
                uy        (trans '(0.0 1.0 0.0) 1 0 T)
                ucsRot    (angle '(0.0 0.0 0.0) ux)
                rows      (sds:slg-rows)
                savedEcho (getvar "CMDECHO"))
          (setvar "CMDECHO" 0)
          (vla-StartUndoMark sds-undo-doc)
          (setq undoActive T)

          (sds:slg-grid pInsW rowH (length rows) ux uy ucsRot)
          (setq idx 0)
          (foreach entry rows
            (setq yMid   (- (+ 1.7 idx))
                  symCtr (sds:slg-pt pInsW rowH ux uy (list 1.2 yMid))
                  lblPt  (sds:slg-pt pInsW rowH ux uy (list 2.75 yMid)))
            (foreach spec (cdr entry)
              (sds:slg-glyph symCtr rowH ux uy spec)
            )
            (sds:slg-text lblPt (* 0.34 rowH) ucsRot (car entry) 0 2)
            (setq idx (1+ idx))
          )

          (setvar "CMDECHO" savedEcho)
          (setq savedEcho nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (setq undoActive nil)
          (princ (strcat "\nSDSSIGLEG: Created signal legend ("
                         (itoa (length rows)) " rows)."))
        )
      )
    )
  )
  (princ)
)

(princ)
