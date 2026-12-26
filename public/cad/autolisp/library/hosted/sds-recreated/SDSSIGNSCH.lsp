;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSSIGNSCH — Generate MUTCD sign schedule and quantity count table from sign blocks
;; License: MIT (Street Design Studio)
;; Reference: FHWA MUTCD 11th Edition (2023), Part 2 (Signs — Chapters 2B, 2C, 2D).
;; Sign codes (e.g., R1-1, W11-2), sizes, and actions are user-entered designations; agency standards govern.

(vl-load-com)

(defun sds:sgnsch-read-sign (insEn / ed sub sed tag val sCode sSize sAct)
  (setq ed (entget insEn))
  (if (and ed (= (cdr (assoc 0 ed)) "INSERT") (= (cdr (assoc 66 ed)) 1))
    (progn
      (setq sub   (entnext insEn)
            sCode ""
            sSize ""
            sAct  ""
      )
      (while (and sub (setq sed (entget sub)) (/= (cdr (assoc 0 sed)) "SEQEND"))
        (if (= (cdr (assoc 0 sed)) "ATTRIB")
          (progn
            (setq tag (strcase (vl-string-trim " \t" (cdr (assoc 2 sed))))
                  val (vl-string-trim " \t" (cdr (assoc 1 sed)))
            )
            (cond
              ((= tag "SIGN_CODE") (setq sCode val))
              ((= tag "SIZE")      (setq sSize val))
              ((= tag "ACTION")    (setq sAct  val))
            )
          )
        )
        (setq sub (entnext sub))
      )
      (if (/= sCode "")
        (list
          sCode
          (if (/= sSize "") sSize "-")
          (if (/= sAct  "") sAct  "-")
        )
        nil
      )
    )
    nil
  )
)

(defun sds:sgnsch-tally (ss / idx cnt rec key hit counts)
  (setq idx    0
        cnt    (sslength ss)
        counts nil
  )
  (while (< idx cnt)
    (setq rec (sds:sgnsch-read-sign (ssname ss idx)))
    (if rec
      (progn
        (setq hit (assoc rec counts))
        (if hit
          (setq counts (subst (cons rec (1+ (cdr hit))) hit counts))
          (setq counts (cons (cons rec 1) counts))
        )
      )
    )
    (setq idx (1+ idx))
  )
  (vl-sort
    counts
    (function
      (lambda (a b / ka kb)
        (setq ka (car a)
              kb (car b)
        )
        (cond
          ((/= (strcase (car ka)) (strcase (car kb)))
           (< (strcase (car ka)) (strcase (car kb)))
          )
          ((/= (strcase (cadr ka)) (strcase (cadr kb)))
           (< (strcase (cadr ka)) (strcase (cadr kb)))
          )
          (T
           (< (strcase (caddr ka)) (strcase (caddr kb)))
          )
        )
      )
    )
  )
)

(defun sds:sgnsch-pt3d (base ux uy u v)
  (list
    (+ (car base) (* u (car ux)) (* v (car uy)))
    (+ (cadr base) (* u (cadr ux)) (* v (cadr uy)))
    (+ (if (caddr base) (caddr base) 0.0)
       (* u (if (caddr ux) (caddr ux) 0.0))
       (* v (if (caddr uy) (caddr uy) 0.0))
    )
  )
)

(defun sds:sgnsch-line (p1 p2)
  (entmakex
    (list
      (cons 0 "LINE")
      (cons 10 p1)
      (cons 11 p2)
    )
  )
)

(defun sds:sgnsch-text (pt str txtH rot)
  (entmakex
    (list
      (cons 0 "TEXT")
      (cons 10 pt)
      (cons 40 txtH)
      (cons 1 str)
      (cons 50 rot)
      (cons 72 0)
      (cons 73 0)
      (cons 210 '(0.0 0.0 1.0))
    )
  )
)

(defun sds:sgnsch-draw-table (pIns rowH rows ux uy ucsRot
                              / txtH padX padY c0 c1 c2 c3 totW nRows totH
                                rIdx yPos xCol entry key rowVals cIdx colStarts)
  (setq txtH      (* 0.45 rowH)
        padX      (* 0.30 rowH)
        padY      (* 0.275 rowH)
        c0        (* 5.0 rowH)
        c1        (* 4.5 rowH)
        c2        (* 5.5 rowH)
        c3        (* 3.0 rowH)
        totW      (+ c0 c1 c2 c3)
        colStarts (list 0.0 c0 (+ c0 c1) (+ c0 c1 c2))
        nRows     (+ 2 (length rows))
        totH      (* nRows rowH)
  )
  ;; Horizontal rules
  (setq rIdx 0)
  (while (<= rIdx nRows)
    (setq yPos (- (* rIdx rowH)))
    (sds:sgnsch-line
      (sds:sgnsch-pt3d pIns ux uy 0.0 yPos)
      (sds:sgnsch-pt3d pIns ux uy totW yPos)
    )
    (setq rIdx (1+ rIdx))
  )
  ;; Outer vertical borders
  (sds:sgnsch-line
    (sds:sgnsch-pt3d pIns ux uy 0.0 0.0)
    (sds:sgnsch-pt3d pIns ux uy 0.0 (- totH))
  )
  (sds:sgnsch-line
    (sds:sgnsch-pt3d pIns ux uy totW 0.0)
    (sds:sgnsch-pt3d pIns ux uy totW (- totH))
  )
  ;; Inner column dividers (below title header band)
  (foreach xCol (cdr colStarts)
    (sds:sgnsch-line
      (sds:sgnsch-pt3d pIns ux uy xCol (- rowH))
      (sds:sgnsch-pt3d pIns ux uy xCol (- totH))
    )
  )
  ;; Title row
  (sds:sgnsch-text
    (sds:sgnsch-pt3d pIns ux uy padX (+ (- rowH) padY))
    "MUTCD SIGN SCHEDULE"
    txtH
    ucsRot
  )
  ;; Column header row
  (setq rowVals '("SIGN CODE" "SIZE" "ACTION" "QTY")
        cIdx    0
  )
  (while (< cIdx 4)
    (sds:sgnsch-text
      (sds:sgnsch-pt3d pIns ux uy (+ (nth cIdx colStarts) padX) (+ (* -2.0 rowH) padY))
      (nth cIdx rowVals)
      txtH
      ucsRot
    )
    (setq cIdx (1+ cIdx))
  )
  ;; Data rows
  (setq rIdx 2)
  (foreach entry rows
    (setq key     (car entry)
          rowVals (list (car key) (cadr key) (caddr key) (itoa (cdr entry)))
          yPos    (+ (- (* (1+ rIdx) rowH)) padY)
          cIdx    0
    )
    (while (< cIdx 4)
      (sds:sgnsch-text
        (sds:sgnsch-pt3d pIns ux uy (+ (nth cIdx colStarts) padX) yPos)
        (nth cIdx rowVals)
        txtH
        ucsRot
      )
      (setq cIdx (1+ cIdx))
    )
    (setq rIdx (1+ rIdx))
  )
)

(defun C:SDSSIGNSCH ( / *error* old-ce sds-undo-doc undo-on defH defRowH ss
                        rows pInsRaw pIns rowH ux uy ucsRot totQty item)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*"))
        )
      (princ (strcat "\nSDSSIGNSCH error: " msg))
    )
    (princ)
  )

  (setq old-ce       (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on      nil
        defH         (getvar "TEXTSIZE")
  )
  (if (or (null defH) (<= defH 0.0)) (setq defH 2.0))
  (setq defRowH (* 2.0 defH))
  (setvar "CMDECHO" 0)

  (princ "\nSelect attributed sign blocks: ")
  (setq ss (ssget '((0 . "INSERT") (66 . 1))))
  (cond
    ((null ss)
     (princ "\nSDSSIGNSCH: No attributed sign blocks selected.")
    )
    ((null (setq rows (sds:sgnsch-tally ss)))
     (princ "\nSDSSIGNSCH: No blocks containing SIGN_CODE attribute found.")
    )
    (T
     (setq pInsRaw (getpoint "\nSpecify schedule upper-left insertion point: "))
     (if (null pInsRaw)
       (princ "\nSDSSIGNSCH: Cancelled.")
       (progn
         (setq pIns (trans pInsRaw 1 0)
               rowH (getreal (strcat "\nEnter table row height <" (rtos defRowH 2 2) ">: "))
         )
         (if (null rowH) (setq rowH defRowH))
         (if (<= rowH 0.0)
           (princ "\nSDSSIGNSCH: Row height must be greater than zero.")
           (progn
             (setq ux     (trans '(1.0 0.0 0.0) 1 0 T)
                   uy     (trans '(0.0 1.0 0.0) 1 0 T)
                   ucsRot (angle '(0.0 0.0 0.0) ux)
             )
             (vla-StartUndoMark sds-undo-doc)
             (setq undo-on T)
             (sds:sgnsch-draw-table pIns rowH rows ux uy ucsRot)
             (setq totQty 0)
             (foreach item rows
               (setq totQty (+ totQty (cdr item)))
             )
             (princ
               (strcat
                 "\nSDSSIGNSCH: Created schedule with "
                 (itoa (length rows))
                 " unique sign row(s), "
                 (itoa totQty)
                 " total sign(s)."
               )
             )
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
