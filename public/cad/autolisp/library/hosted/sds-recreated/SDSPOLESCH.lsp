;;; SDSPOLESCH.lsp — Build signal pole and mast-arm schedule table from attributed pole blocks
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:polesch-trim (s)
  (if (= (type s) 'STR)
    (vl-string-trim " \t\r\n" s)
    ""
  )
)

(defun sds:polesch-read-pole (blk-ent / edata pole-id ptype mast ped sub sub-data sub-type tag val)
  (setq edata (entget blk-ent)
        pole-id "-"
        ptype "-"
        mast "-"
        ped "-"
  )
  (if (= 1 (cdr (assoc 66 edata)))
    (progn
      (setq sub (entnext blk-ent))
      (while (and sub
                  (setq sub-data (entget sub))
                  (setq sub-type (cdr (assoc 0 sub-data)))
                  (/= sub-type "SEQEND")
             )
        (if (= sub-type "ATTRIB")
          (progn
            (setq tag (strcase (sds:polesch-trim (cdr (assoc 2 sub-data))))
                  val (sds:polesch-trim (cdr (assoc 1 sub-data)))
            )
            (if (= val "") (setq val "-"))
            (cond
              ((= tag "POLE_ID") (setq pole-id val))
              ((= tag "TYPE") (setq ptype val))
              ((= tag "MAST_ARM") (setq mast val))
              ((= tag "PED_HEAD") (setq ped val))
            )
          )
        )
        (setq sub (entnext sub))
      )
    )
  )
  (list pole-id ptype mast ped)
)

(defun sds:polesch-pt (org ux uy lx ly)
  (list
    (+ (float (car org)) (* (float lx) (car ux)) (* (float ly) (car uy)))
    (+ (float (cadr org)) (* (float lx) (cadr ux)) (* (float ly) (cadr uy)))
    0.0
  )
)

(defun sds:polesch-make-line (p1 p2)
  (entmakex
    (list (cons 0 "LINE")
          (cons 100 "AcDbEntity")
          (cons 100 "AcDbLine")
          (list 10 (float (car p1)) (float (cadr p1)) 0.0)
          (list 11 (float (car p2)) (float (cadr p2)) 0.0)
    )
  )
)

(defun sds:polesch-make-text (pt h str rot / p3)
  (setq p3 (list (float (car pt)) (float (cadr pt)) 0.0))
  (entmakex
    (list (cons 0 "TEXT")
          (cons 100 "AcDbEntity")
          (cons 100 "AcDbText")
          (cons 10 p3)
          (cons 40 (float h))
          (cons 1 str)
          (cons 50 (float rot))
          (cons 72 1)
          (cons 11 p3)
          (cons 100 "AcDbText")
          (cons 73 2)
    )
  )
)

(defun C:SDSPOLESCH (/ *error* old-cmdecho undo-open ss i n ent rows pIns pInsW ux uy ucsRot rowH
                       w1 w2 w3 w4 c1 c2 c3 c4 totalW nRows totalH
                       hdrH bodyH r ly row yc sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq old-cmdecho (getvar "CMDECHO")
        undo-open nil
  )
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-open
      (progn
        (setq undo-open nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*,*BREAK*"))
        )
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (princ "\nSelect attributed signal pole INSERT blocks: ")
  (setq ss (ssget '((0 . "INSERT"))))
  (if (or (not ss) (= (sslength ss) 0))
    (princ "\nNo signal pole blocks selected.")
    (progn
      (setq i 0
            n (sslength ss)
            rows nil
      )
      (while (< i n)
        (setq ent (ssname ss i)
              rows (cons (sds:polesch-read-pole ent) rows)
              i (1+ i)
        )
      )
      (setq pIns (getpoint "\nSpecify schedule upper-left insertion point: "))
      (if (not pIns)
        (princ "\nInsertion point not specified; command cancelled.")
        (progn
          (setq rowH (getreal "\nTable row height <4.0>: "))
          (if (null rowH) (setq rowH 4.0))
          (if (<= rowH 0.0)
            (princ "\nRow height must be positive.")
            (progn
              (setq rows (vl-sort rows
                                  (function
                                    (lambda (a b) (< (strcase (car a)) (strcase (car b))))
                                  )
                         )
                    pInsW (trans pIns 1 0)
                    ux (trans '(1.0 0.0 0.0) 1 0 T)
                    uy (trans '(0.0 1.0 0.0) 1 0 T)
                    ucsRot (angle '(0.0 0.0 0.0) ux)
                    w1 (* 3.5 rowH)
                    w2 (* 4.0 rowH)
                    w3 (* 4.0 rowH)
                    w4 (* 3.5 rowH)
                    c1 w1
                    c2 (+ c1 w2)
                    c3 (+ c2 w3)
                    c4 (+ c3 w4)
                    totalW c4
                    nRows (+ 2 (length rows))
                    totalH (* nRows rowH)
                    hdrH (* rowH 0.45)
                    bodyH (* rowH 0.40)
              )
              (setvar "CMDECHO" 0)
              (vla-StartUndoMark sds-undo-doc)
              (setq undo-open T)
              ;; Horizontal grid lines
              (setq r 0)
              (while (<= r nRows)
                (setq ly (- (* r rowH)))
                (sds:polesch-make-line
                  (sds:polesch-pt pInsW ux uy 0.0 ly)
                  (sds:polesch-pt pInsW ux uy c4 ly)
                )
                (setq r (1+ r))
              )
              ;; Outer borders and column dividers
              (sds:polesch-make-line
                (sds:polesch-pt pInsW ux uy 0.0 0.0)
                (sds:polesch-pt pInsW ux uy 0.0 (- totalH))
              )
              (sds:polesch-make-line
                (sds:polesch-pt pInsW ux uy c4 0.0)
                (sds:polesch-pt pInsW ux uy c4 (- totalH))
              )
              (sds:polesch-make-line
                (sds:polesch-pt pInsW ux uy c1 (- rowH))
                (sds:polesch-pt pInsW ux uy c1 (- totalH))
              )
              (sds:polesch-make-line
                (sds:polesch-pt pInsW ux uy c2 (- rowH))
                (sds:polesch-pt pInsW ux uy c2 (- totalH))
              )
              (sds:polesch-make-line
                (sds:polesch-pt pInsW ux uy c3 (- rowH))
                (sds:polesch-pt pInsW ux uy c3 (- totalH))
              )
              ;; Title and column headers
              (sds:polesch-make-text
                (sds:polesch-pt pInsW ux uy (* 0.5 totalW) (- (* 0.5 rowH)))
                hdrH "SIGNAL POLE SCHEDULE" ucsRot
              )
              (sds:polesch-make-text
                (sds:polesch-pt pInsW ux uy (* 0.5 w1) (- (* 1.5 rowH)))
                hdrH "POLE ID" ucsRot
              )
              (sds:polesch-make-text
                (sds:polesch-pt pInsW ux uy (+ c1 (* 0.5 w2)) (- (* 1.5 rowH)))
                hdrH "TYPE" ucsRot
              )
              (sds:polesch-make-text
                (sds:polesch-pt pInsW ux uy (+ c2 (* 0.5 w3)) (- (* 1.5 rowH)))
                hdrH "MAST ARM" ucsRot
              )
              (sds:polesch-make-text
                (sds:polesch-pt pInsW ux uy (+ c3 (* 0.5 w4)) (- (* 1.5 rowH)))
                hdrH "PED HEAD" ucsRot
              )
              ;; Pole data rows
              (setq r 2)
              (foreach row rows
                (setq yc (- (* (+ r 0.5) rowH)))
                (sds:polesch-make-text
                  (sds:polesch-pt pInsW ux uy (* 0.5 w1) yc)
                  bodyH (nth 0 row) ucsRot
                )
                (sds:polesch-make-text
                  (sds:polesch-pt pInsW ux uy (+ c1 (* 0.5 w2)) yc)
                  bodyH (nth 1 row) ucsRot
                )
                (sds:polesch-make-text
                  (sds:polesch-pt pInsW ux uy (+ c2 (* 0.5 w3)) yc)
                  bodyH (nth 2 row) ucsRot
                )
                (sds:polesch-make-text
                  (sds:polesch-pt pInsW ux uy (+ c3 (* 0.5 w4)) yc)
                  bodyH (nth 3 row) ucsRot
                )
                (setq r (1+ r))
              )
              (if undo-open
                (progn
                  (setq undo-open nil)
                  (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                )
              )
              (princ (strcat "\nCreated signal pole schedule with "
                             (itoa (length rows))
                             " pole(s)."
                     )
              )
            )
          )
        )
      )
    )
  )
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
