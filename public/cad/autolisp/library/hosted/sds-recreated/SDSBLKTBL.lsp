;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSBLKTBL — Draw in-drawing CAD quantity table of block counts by name
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:blktbl-block-name (ename / obj effName dxfName)
  (setq effName nil)
  (setq obj (vl-catch-all-apply 'vlax-ename->vla-object (list ename)))
  (if (and obj (not (vl-catch-all-error-p obj)))
    (progn
      (setq effName (vl-catch-all-apply 'vla-get-EffectiveName (list obj)))
      (if (or (vl-catch-all-error-p effName)
              (not (= (type effName) 'STR))
              (= (strlen effName) 0))
        (setq effName nil)
      )
    )
  )
  (if (null effName)
    (progn
      (setq dxfName (cdr (assoc 2 (entget ename))))
      (if (and (= (type dxfName) 'STR) (> (strlen dxfName) 0))
        dxfName
        "UNNAMED"
      )
    )
    effName
  )
)

(defun sds:blktbl-harvest (ss / total cursor ename bname records)
  (setq total (sslength ss)
        cursor 0
        records nil)
  (while (< cursor total)
    (setq ename (ssname ss cursor)
          bname (sds:blktbl-block-name ename)
          records (cons (list cursor bname) records)
          cursor (1+ cursor))
  )
  records
)

(defun sds:blktbl-sort-records (records)
  (vl-sort records
    '(lambda (lhs rhs)
       (if (= (cadr lhs) (cadr rhs))
         (< (car lhs) (car rhs))
         (< (cadr lhs) (cadr rhs))
       )
     )
  )
)

(defun sds:blktbl-count-runs (ordered / remVal rec curName curQty summary)
  (setq remVal ordered
        curName nil
        curQty 0
        summary nil)
  (while remVal
    (setq rec (car remVal)
          remVal (cdr remVal))
    (if (and curName (= curName (cadr rec)))
      (setq curQty (1+ curQty))
      (progn
        (if curName
          (setq summary (cons (list curName curQty) summary))
        )
        (setq curName (cadr rec)
              curQty 1)
      )
    )
  )
  (if curName
    (setq summary (cons (list curName curQty) summary))
  )
  (reverse summary)
)

(defun sds:blktbl-to-wcs (baseW ux uy dx dy / z0 uxZ uyZ)
  (setq z0 (if (caddr baseW) (float (caddr baseW)) 0.0)
        uxZ (if (caddr ux) (float (caddr ux)) 0.0)
        uyZ (if (caddr uy) (float (caddr uy)) 0.0))
  (list
    (+ (float (car baseW)) (* (float dx) (float (car ux))) (* (float dy) (float (car uy))))
    (+ (float (cadr baseW)) (* (float dx) (float (cadr ux))) (* (float dy) (float (cadr uy))))
    (+ z0 (* (float dx) uxZ) (* (float dy) uyZ))
  )
)

(defun sds:blktbl-add-line (baseW ux uy x1 y1 x2 y2 / p1W p2W)
  (setq p1W (sds:blktbl-to-wcs baseW ux uy x1 y1)
        p2W (sds:blktbl-to-wcs baseW ux uy x2 y2))
  (entmakex (list '(0 . "LINE") (cons 10 p1W) (cons 11 p2W)))
)

(defun sds:blktbl-add-text (baseW ux uy ucsRot x y txtH txt / ptW)
  (setq ptW (sds:blktbl-to-wcs baseW ux uy x y))
  (entmakex
    (list
      '(0 . "TEXT")
      (cons 10 ptW)
      (cons 40 txtH)
      (cons 1 txt)
      (cons 50 ucsRot)
    )
  )
)

(defun sds:blktbl-widest-name (rows / widest entry len)
  (setq widest 10)
  (foreach entry rows
    (setq len (strlen (car entry)))
    (if (> len widest) (setq widest len))
  )
  widest
)

(defun sds:blktbl-build-grid (rows baseW ux uy ucsRot rowH / txtH maxLen col1W col2W totW
                              numRows totH padX padY r yLine yBot grandQty entry)
  (setq txtH (* 0.45 rowH)
        maxLen (sds:blktbl-widest-name rows)
        col1W (max (* 12.0 rowH) (* (+ maxLen 4) txtH 0.85))
        col2W (* 5.0 rowH)
        totW (+ col1W col2W)
        numRows (+ 3 (length rows))
        totH (* (float numRows) rowH)
        padX (* 0.35 rowH)
        padY (* 0.5 (- rowH txtH)))

  ;; Horizontal borders & row separators
  (setq r 0)
  (while (<= r numRows)
    (setq yLine (- (* (float r) rowH)))
    (sds:blktbl-add-line baseW ux uy 0.0 yLine totW yLine)
    (setq r (1+ r))
  )

  ;; Vertical frame & column divider below title banner
  (sds:blktbl-add-line baseW ux uy 0.0 0.0 0.0 (- totH))
  (sds:blktbl-add-line baseW ux uy totW 0.0 totW (- totH))
  (sds:blktbl-add-line baseW ux uy col1W (- rowH) col1W (- totH))

  ;; Row 0: Title header
  (sds:blktbl-add-text baseW ux uy ucsRot padX (+ (- rowH) padY) txtH "BLOCK QUANTITY TABLE")

  ;; Row 1: Column titles
  (setq yBot (- (* 2.0 rowH)))
  (sds:blktbl-add-text baseW ux uy ucsRot padX (+ yBot padY) txtH "BLOCK NAME")
  (sds:blktbl-add-text baseW ux uy ucsRot (+ col1W padX) (+ yBot padY) txtH "QTY")

  ;; Data rows
  (setq r 2
        grandQty 0)
  (foreach entry rows
    (setq grandQty (+ grandQty (cadr entry))
          yBot (- (* (float (1+ r)) rowH)))
    (sds:blktbl-add-text baseW ux uy ucsRot padX (+ yBot padY) txtH (car entry))
    (sds:blktbl-add-text baseW ux uy ucsRot (+ col1W padX) (+ yBot padY) txtH (itoa (cadr entry)))
    (setq r (1+ r))
  )

  ;; Total footer row
  (setq yBot (- (* (float (1+ r)) rowH)))
  (sds:blktbl-add-text baseW ux uy ucsRot padX (+ yBot padY) txtH "TOTAL")
  (sds:blktbl-add-text baseW ux uy ucsRot (+ col1W padX) (+ yBot padY) txtH (itoa grandQty))

  grandQty
)

(defun C:SDSBLKTBL (/ *error* old-ce sds-undo-doc undo-on ss pIns defH defRowH rawRowH rowH
                      baseW ux uy ucsRot records ordered rows totalBlocks)
  (setq old-ce (getvar "CMDECHO")
        sds-undo-doc nil
        undo-on nil)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg
             (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSBLKTBL error: " msg))
    )
    (princ)
  )
  (princ "\nSelect block INSERT entities for quantity table: ")
  (setq ss (ssget '((0 . "INSERT"))))
  (cond
    ((or (null ss) (= (sslength ss) 0))
     (princ "\nSDSBLKTBL: No block INSERT entities selected.")
    )
    (T
     (setq pIns (getpoint "\nPick upper-left table insertion point: "))
     (if (null pIns)
       (princ "\nSDSBLKTBL: Insertion point cancelled.")
       (progn
         (setq defH (getvar "TEXTSIZE"))
         (if (or (null defH) (<= defH 0.0))
           (setq defH 2.0)
         )
         (setq defRowH (* 2.0 (float defH))
               rawRowH (getreal (strcat "\nTable row height <" (rtos defRowH 2 2) ">: "))
               rowH (if rawRowH (float rawRowH) defRowH))
         (if (<= rowH 0.0)
           (princ "\nSDSBLKTBL: Row height must be greater than zero.")
           (progn
             (setq baseW (trans pIns 1 0)
                   ux (trans '(1.0 0.0 0.0) 1 0 T)
                   uy (trans '(0.0 1.0 0.0) 1 0 T)
                   ucsRot (angle '(0.0 0.0 0.0) ux)
                   records (sds:blktbl-harvest ss)
                   ordered (sds:blktbl-sort-records records)
                   rows (sds:blktbl-count-runs ordered))
             (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
             (vla-StartUndoMark sds-undo-doc)
             (setq undo-on T)
             (setq totalBlocks (sds:blktbl-build-grid rows baseW ux uy ucsRot rowH))
             (princ (strcat "\nSDSBLKTBL: Drew table with " (itoa (length rows))
                            " unique block(s), " (itoa totalBlocks) " total insert(s)."))
           )
         )
       )
     )
    )
  )
  (if old-ce (setvar "CMDECHO" old-ce))
  (if (and undo-on sds-undo-doc)
    (progn
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-on nil)
    )
  )
  (princ)
)

(princ)
