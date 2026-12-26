;;; SDSCONDSCH.lsp — Generate signal conductor schedule table from conduit run labels
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:condsch-clean-text (s / out)
  (if (not (= (type s) 'STR))
    ""
    (progn
      (setq out s)
      (while (vl-string-search "\\P" out)
        (setq out (vl-string-subst " " "\\P" out))
      )
      (while (vl-string-search "\\p" out)
        (setq out (vl-string-subst " " "\\p" out))
      )
      (vl-string-trim " \t\r\n" out)
    )
  )
)

(defun sds:condsch-extract-text (ent / edata etype acc tail pair)
  (setq edata (entget ent)
        etype (cdr (assoc 0 edata))
  )
  (cond
    ((= etype "TEXT")
     (sds:condsch-clean-text (cdr (assoc 1 edata)))
    )
    ((= etype "MTEXT")
     (setq acc "")
     (foreach pair edata
       (if (and (= (car pair) 3) (= (type (cdr pair)) 'STR))
         (setq acc (strcat acc (cdr pair)))
       )
     )
     (setq tail (cdr (assoc 1 edata)))
     (if (= (type tail) 'STR)
       (setq acc (strcat acc tail))
     )
     (sds:condsch-clean-text acc)
    )
    (T "")
  )
)

(defun sds:condsch-pt (org ux uy lx ly)
  (list
    (+ (float (car org)) (* (float lx) (car ux)) (* (float ly) (car uy)))
    (+ (float (cadr org)) (* (float lx) (cadr ux)) (* (float ly) (cadr uy)))
    0.0
  )
)

(defun sds:condsch-make-line (p1 p2)
  (entmakex
    (list (cons 0 "LINE")
          (cons 100 "AcDbEntity")
          (cons 100 "AcDbLine")
          (list 10 (float (car p1)) (float (cadr p1)) 0.0)
          (list 11 (float (car p2)) (float (cadr p2)) 0.0)
    )
  )
)

(defun sds:condsch-make-text (pt h str halign rot / p3)
  ;; halign: 1 = Middle-Center, 0 = Middle-Left
  (setq p3 (list (float (car pt)) (float (cadr pt)) 0.0))
  (entmakex
    (list (cons 0 "TEXT")
          (cons 100 "AcDbEntity")
          (cons 100 "AcDbText")
          (cons 10 p3)
          (cons 40 (float h))
          (cons 1 str)
          (cons 50 (float rot))
          (cons 72 halign)
          (cons 11 p3)
          (cons 100 "AcDbText")
          (cons 73 2)
    )
  )
)

(defun C:SDSCONDSCH (/ *error* old-cmdecho undo-open ss i n ent txt items
                       pIns pInsW ux uy ucsRot rowH w1 w2 totalW nRows totalH r ly
                       hdrH bodyH idx yc sds-undo-doc)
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

  (princ "\nSelect conduit callout TEXT/MTEXT entities: ")
  (setq ss (ssget '((0 . "TEXT,MTEXT"))))
  (if (or (not ss) (= (sslength ss) 0))
    (princ "\nNo conduit callout text entities selected.")
    (progn
      (setq i 0
            n (sslength ss)
            items nil
      )
      (while (< i n)
        (setq ent (ssname ss i)
              txt (sds:condsch-extract-text ent)
        )
        (if (and (= (type txt) 'STR) (> (strlen txt) 0))
          (setq items (cons txt items))
        )
        (setq i (1+ i))
      )
      (if (not items)
        (princ "\nSelected entities contain no non-empty conduit text.")
        (progn
          (setq pIns (getpoint "\nSpecify schedule upper-left insertion point: "))
          (if (not pIns)
            (princ "\nInsertion point not specified; command cancelled.")
            (progn
              (setq rowH (getreal "\nTable row height <4.0>: "))
              (if (null rowH) (setq rowH 4.0))
              (if (<= rowH 0.0)
                (princ "\nRow height must be positive.")
                (progn
                  (setq items (vl-sort items
                                       (function
                                         (lambda (a b) (< (strcase a) (strcase b)))
                                       )
                              )
                        pInsW (trans pIns 1 0)
                        ux (trans '(1.0 0.0 0.0) 1 0 T)
                        uy (trans '(0.0 1.0 0.0) 1 0 T)
                        ucsRot (angle '(0.0 0.0 0.0) ux)
                        w1 (* 12.0 (/ rowH 4.0))
                        w2 (* 48.0 (/ rowH 4.0))
                        totalW (+ w1 w2)
                        nRows (+ 2 (length items))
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
                    (sds:condsch-make-line
                      (sds:condsch-pt pInsW ux uy 0.0 ly)
                      (sds:condsch-pt pInsW ux uy totalW ly)
                    )
                    (setq r (1+ r))
                  )
                  ;; Vertical border and column divider lines
                  (sds:condsch-make-line
                    (sds:condsch-pt pInsW ux uy 0.0 0.0)
                    (sds:condsch-pt pInsW ux uy 0.0 (- totalH))
                  )
                  (sds:condsch-make-line
                    (sds:condsch-pt pInsW ux uy totalW 0.0)
                    (sds:condsch-pt pInsW ux uy totalW (- totalH))
                  )
                  (sds:condsch-make-line
                    (sds:condsch-pt pInsW ux uy w1 (- rowH))
                    (sds:condsch-pt pInsW ux uy w1 (- totalH))
                  )
                  ;; Title and column headers
                  (sds:condsch-make-text
                    (sds:condsch-pt pInsW ux uy (* 0.5 totalW) (- (* 0.5 rowH)))
                    hdrH "SIGNAL CONDUIT SCHEDULE" 1 ucsRot
                  )
                  (sds:condsch-make-text
                    (sds:condsch-pt pInsW ux uy (* 0.5 w1) (- (* 1.5 rowH)))
                    hdrH "ITEM #" 1 ucsRot
                  )
                  (sds:condsch-make-text
                    (sds:condsch-pt pInsW ux uy (+ w1 (* 0.5 w2)) (- (* 1.5 rowH)))
                    hdrH "CONDUIT RUN / SPEC" 1 ucsRot
                  )
                  ;; Data rows
                  (setq idx 1)
                  (foreach txt items
                    (setq yc (- (* (+ idx 1.5) rowH)))
                    (sds:condsch-make-text
                      (sds:condsch-pt pInsW ux uy (* 0.5 w1) yc)
                      bodyH (itoa idx) 1 ucsRot
                    )
                    (sds:condsch-make-text
                      (sds:condsch-pt pInsW ux uy (+ w1 (* 0.3 rowH)) yc)
                      bodyH txt 0 ucsRot
                    )
                    (setq idx (1+ idx))
                  )
                  (if undo-open
                    (progn
                      (setq undo-open nil)
                      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                    )
                  )
                  (princ (strcat "\nCreated signal conduit schedule with "
                                 (itoa (length items))
                                 " item(s)."
                         )
                  )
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
