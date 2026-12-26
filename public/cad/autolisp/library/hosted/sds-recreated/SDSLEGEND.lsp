;;; SDSLEGEND.lsp — Place elongated pavement word legend text stretched to MUTCD aspect ratio
;;; Reference: MUTCD 11th Ed. (2023) §3B.20 (Pavement Word, Symbol, and Arrow Markings)
;;; Note: Default dimensions are starting values only — governing agency standards apply.
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:legend-trim (s / i j len)
  (if (not (= (type s) 'STR))
    ""
    (progn
      (setq len (strlen s)
            i 1
            j len
      )
      (while (and (<= i len)
                  (member (substr s i 1) '(" " "\t" "\r" "\n")))
        (setq i (1+ i))
      )
      (while (and (>= j i)
                  (member (substr s j 1) '(" " "\t" "\r" "\n")))
        (setq j (1- j))
      )
      (if (> i j) "" (substr s i (1+ (- j i))))
    )
  )
)

(defun sds:legend-make-text (pt word hgt wFac rot)
  (entmakex
    (list
      '(0 . "TEXT")
      '(100 . "AcDbEntity")
      (cons 8 (getvar "CLAYER"))
      '(100 . "AcDbText")
      (list 10 (car pt) (cadr pt) 0.0)
      (cons 40 hgt)
      (cons 1 (strcase word))
      (cons 50 rot)
      (cons 41 wFac)
    )
  )
)

(defun C:SDSLEGEND (/ *error* old-cmdecho undo-open p1u p2u p1 p2 dx dy dist
                      rawWord word hgt wFac tmp ang txtRot sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-open
      (progn
        (setq undo-open nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*"))
             (not (= msg "Function cancelled"))
             (not (= msg "quit / exit abort")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        undo-open nil
  )
  (setvar "CMDECHO" 0)

  (setq p1u (getpoint "\nLane baseline point: "))
  (if p1u
    (progn
      (setq p1 (trans p1u 1 0)
            p2u (getpoint p1u "\nTraffic direction point: ")
      )
      (if p2u (setq p2 (trans p2u 1 0)))
    )
  )

  (cond
    ((or (null p1) (null p2))
     (princ "\nBaseline and traffic direction points are required.")
    )
    (T
     (setq dx (- (car p2) (car p1))
           dy (- (cadr p2) (cadr p1))
           dist (sqrt (+ (* dx dx) (* dy dy)))
     )
     (if (<= dist 1e-6)
       (princ "\nBaseline and traffic direction points cannot be coincident.")
       (progn
         (setq rawWord (getstring T "\nLegend word <ONLY>: "))
         (if (and (= (type rawWord) 'STR) (= rawWord ""))
           (setq word "ONLY")
           (setq word (sds:legend-trim rawWord))
         )
         (if (= word "")
           (princ "\nLegend word cannot be blank.")
           (progn
             (setq tmp (getreal "\nText height <8.0>: ")
                   hgt (if tmp tmp 8.0)
                   tmp (getreal "\nWidth factor <0.45>: ")
                   wFac (if tmp tmp 0.45)
             )
             (if (or (<= hgt 0.0) (<= wFac 0.0))
               (princ "\nText height and width factor must be positive.")
               (progn
                 (setq ang (angle p1 p2)
                       txtRot (- ang (* 0.5 pi))
                 )
                 (if (< txtRot 0.0)
                   (setq txtRot (+ txtRot (* 2.0 pi)))
                 )

                 (vla-StartUndoMark sds-undo-doc)
                 (setq undo-open T)

                 (sds:legend-make-text p1 word hgt wFac txtRot)

                 (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                 (setq undo-open nil)
                 (princ (strcat "\nPlaced pavement legend \"" (strcase word)
                                "\" (H=" (rtos hgt 2 2) ", W=" (rtos wFac 2 2) ")."))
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
