;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSLENTBL — Draw in-drawing CAD quantity table of curve lengths by layer
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:lentbl-curve-len (ename / ep distVal)
  (setq ep (vl-catch-all-apply 'vlax-curve-getEndParam (list ename)))
  (if (and (not (vl-catch-all-error-p ep)) (numberp ep))
    (progn
      (setq distVal (vl-catch-all-apply 'vlax-curve-getDistAtParam (list ename ep)))
      (if (and (not (vl-catch-all-error-p distVal)) (numberp distVal))
        (abs (float distVal))
        0.0
      )
    )
    0.0
  )
)

(defun sds:lentbl-collect-curves (ss / total idx ename ed layName segLen items)
  (setq total (sslength ss)
        idx 0
        items nil)
  (while (< idx total)
    (setq ename (ssname ss idx)
          ed (entget ename)
          layName (cdr (assoc 8 ed)))
    (if (not (= (type layName) 'STR))
      (setq layName "0")
    )
    (setq segLen (sds:lentbl-curve-len ename)
          items (cons (list idx layName segLen) items)
          idx (1+ idx))
  )
  items
)

(defun sds:lentbl-sort-items (items)
  (vl-sort items
    '(lambda (a b)
       (if (= (cadr a) (cadr b))
         (< (car a) (car b))
         (< (cadr a) (cadr b))
       )
     )
  )
)

(defun sds:lentbl-aggregate (ordered / remVal rec curLay curCnt curLen rows)
  (setq remVal ordered
        curLay nil
        curCnt 0
        curLen 0.0
        rows nil)
  (while remVal
    (setq rec (car remVal)
          remVal (cdr remVal))
    (if (and curLay (= curLay (cadr rec)))
      (setq curCnt (1+ curCnt)
            curLen (+ curLen (caddr rec)))
      (progn
        (if curLay
          (setq rows (cons (list curLay curCnt curLen) rows))
        )
        (setq curLay (cadr rec)
              curCnt 1
              curLen (caddr rec))
      )
    )
  )
  (if curLay
    (setq rows (cons (list curLay curCnt curLen) rows))
  )
  (reverse rows)
)

(defun sds:lentbl-wcs-pt (baseW ux uy dx dy / z0 uxZ uyZ)
  (setq z0 (if (caddr baseW) (float (caddr baseW)) 0.0)
        uxZ (if (caddr ux) (float (caddr ux)) 0.0)
        uyZ (if (caddr uy) (float (caddr uy)) 0.0))
  (list
    (+ (float (car baseW)) (* (float dx) (float (car ux))) (* (float dy) (float (car uy))))
    (+ (float (cadr baseW)) (* (float dx) (float (cadr ux))) (* (float dy) (float (cadr uy))))
    (+ z0 (* (float dx) uxZ) (* (float dy) uyZ))
  )
)

(defun sds:lentbl-make-line (baseW ux uy x1 y1 x2 y2 / p1W p2W)
  (setq p1W (sds:lentbl-wcs-pt baseW ux uy x1 y1)
        p2W (sds:lentbl-wcs-pt baseW ux uy x2 y2))
  (entmakex (list '(0 . "LINE") (cons 10 p1W) (cons 11 p2W)))
)

(defun sds:lentbl-make-text (baseW ux uy ucsRot x y txtH content / insW)
  (setq insW (sds:lentbl-wcs-pt baseW ux uy x y))
  (entmakex
    (list
      '(0 . "TEXT")
      (cons 10 insW)
      (cons 40 txtH)
      (cons 1 content)
      (cons 50 ucsRot)
    )
  )
)

(defun sds:lentbl-max-strlen (rows / best row n)
  (setq best 8)
  (foreach row rows
    (setq n (strlen (car row)))
    (if (> n best) (setq best n))
  )
  best
)

(defun sds:lentbl-draw-table (rows baseW ux uy ucsRot rowH / txtH maxChars col1W col2W col3W totW
                              numRows totH padX padY r yLine grandCnt grandLen row yBot)
  (setq txtH (* 0.45 rowH)
        maxChars (sds:lentbl-max-strlen rows)
        col1W (max (* 12.0 rowH) (* (+ maxChars 4) txtH 0.85))
        col2W (* 4.5 rowH)
        col3W (* 7.5 rowH)
        totW (+ col1W col2W col3W)
        numRows (+ 3 (length rows))
        totH (* (float numRows) rowH)
        padX (* 0.35 rowH)
        padY (* 0.5 (- rowH txtH)))

  ;; Horizontal grid lines
  (setq r 0)
  (while (<= r numRows)
    (setq yLine (- (* (float r) rowH)))
    (sds:lentbl-make-line baseW ux uy 0.0 yLine totW yLine)
    (setq r (1+ r))
  )

  ;; Outer vertical borders and inner column dividers below title row
  (sds:lentbl-make-line baseW ux uy 0.0 0.0 0.0 (- totH))
  (sds:lentbl-make-line baseW ux uy totW 0.0 totW (- totH))
  (sds:lentbl-make-line baseW ux uy col1W (- rowH) col1W (- totH))
  (sds:lentbl-make-line baseW ux uy (+ col1W col2W) (- rowH) (+ col1W col2W) (- totH))

  ;; Row 0: Table title
  (sds:lentbl-make-text baseW ux uy ucsRot padX (+ (- rowH) padY) txtH "LINEAR QUANTITY TABLE")

  ;; Row 1: Column headers
  (setq yBot (- (* 2.0 rowH)))
  (sds:lentbl-make-text baseW ux uy ucsRot padX (+ yBot padY) txtH "LAYER")
  (sds:lentbl-make-text baseW ux uy ucsRot (+ col1W padX) (+ yBot padY) txtH "COUNT")
  (sds:lentbl-make-text baseW ux uy ucsRot (+ col1W col2W padX) (+ yBot padY) txtH "LENGTH LF")

  ;; Data rows
  (setq r 2
        grandCnt 0
        grandLen 0.0)
  (foreach row rows
    (setq grandCnt (+ grandCnt (cadr row))
          grandLen (+ grandLen (caddr row))
          yBot (- (* (float (1+ r)) rowH)))
    (sds:lentbl-make-text baseW ux uy ucsRot padX (+ yBot padY) txtH (car row))
    (sds:lentbl-make-text baseW ux uy ucsRot (+ col1W padX) (+ yBot padY) txtH (itoa (cadr row)))
    (sds:lentbl-make-text baseW ux uy ucsRot (+ col1W col2W padX) (+ yBot padY) txtH (rtos (caddr row) 2 2))
    (setq r (1+ r))
  )

  ;; Total row
  (setq yBot (- (* (float (1+ r)) rowH)))
  (sds:lentbl-make-text baseW ux uy ucsRot padX (+ yBot padY) txtH "TOTAL")
  (sds:lentbl-make-text baseW ux uy ucsRot (+ col1W padX) (+ yBot padY) txtH (itoa grandCnt))
  (sds:lentbl-make-text baseW ux uy ucsRot (+ col1W col2W padX) (+ yBot padY) txtH (rtos grandLen 2 2))

  (list grandCnt grandLen)
)

(defun C:SDSLENTBL (/ *error* old-ce sds-undo-doc undo-on ss pIns defH defRowH rawRowH rowH
                      baseW ux uy ucsRot records ordered rows totals)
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
      (princ (strcat "\nSDSLENTBL error: " msg))
    )
    (princ)
  )
  (princ "\nSelect curve entities (LINE, ARC, LWPOLYLINE, CIRCLE): ")
  (setq ss (ssget '((0 . "LINE,ARC,LWPOLYLINE,CIRCLE"))))
  (cond
    ((or (null ss) (= (sslength ss) 0))
     (princ "\nSDSLENTBL: No curve entities selected.")
    )
    (T
     (setq pIns (getpoint "\nPick upper-left table insertion point: "))
     (if (null pIns)
       (princ "\nSDSLENTBL: Insertion point cancelled.")
       (progn
         (setq defH (getvar "TEXTSIZE"))
         (if (or (null defH) (<= defH 0.0))
           (setq defH 2.0)
         )
         (setq defRowH (* 2.0 (float defH))
               rawRowH (getreal (strcat "\nTable row height <" (rtos defRowH 2 2) ">: "))
               rowH (if rawRowH (float rawRowH) defRowH))
         (if (<= rowH 0.0)
           (princ "\nSDSLENTBL: Row height must be greater than zero.")
           (progn
             (setq baseW (trans pIns 1 0)
                   ux (trans '(1.0 0.0 0.0) 1 0 T)
                   uy (trans '(0.0 1.0 0.0) 1 0 T)
                   ucsRot (angle '(0.0 0.0 0.0) ux)
                   records (sds:lentbl-collect-curves ss)
                   ordered (sds:lentbl-sort-items records)
                   rows (sds:lentbl-aggregate ordered))
             (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
             (vla-StartUndoMark sds-undo-doc)
             (setq undo-on T)
             (setq totals (sds:lentbl-draw-table rows baseW ux uy ucsRot rowH))
             (princ (strcat "\nSDSLENTBL: Drew table with " (itoa (length rows))
                            " layer(s), " (itoa (car totals)) " curve(s), total "
                            (rtos (cadr totals) 2 2) " LF."))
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
