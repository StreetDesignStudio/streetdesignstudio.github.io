;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSRENLAY — Renumber Paper Space layout tabs sequentially with prefix and padding
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:renlay-pad-int (val width / neg s)
  (setq neg (< val 0))
  (setq s (itoa (abs val)))
  (while (< (strlen s) width)
    (setq s (strcat "0" s))
  )
  (if neg (strcat "-" s) s)
)

(defun sds:renlay-name-taken-p (layouts candidate / lay target hit)
  (setq target (strcase candidate))
  (setq hit nil)
  (vlax-for lay layouts
    (if (= (strcase (vla-get-Name lay)) target)
      (setq hit T)
    )
  )
  hit
)

(defun sds:renlay-sorted-papers (layouts / lay pairs)
  (setq pairs nil)
  (vlax-for lay layouts
    (if (/= (strcase (vla-get-Name lay)) "MODEL")
      (setq pairs (cons (cons (vla-get-TabOrder lay) lay) pairs))
    )
  )
  (if pairs
    (vl-sort pairs '(lambda (a b) (< (car a) (car b))))
    nil
  )
)

(defun C:SDSRENLAY ( / *error* old-ce sds-undo-doc undo-on
                       layouts ordered rawPref prefix rawStart startNum
                       rawWidth width idx tmpSeq tmpName pair finalName)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSRENLAY error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (setq layouts (vla-get-Layouts sds-undo-doc))
  (setq ordered (sds:renlay-sorted-papers layouts))
  (if (null ordered)
    (princ "\nSDSRENLAY: No Paper Space layouts to renumber.")
    (progn
      (setq rawPref (getstring T "\nSheet tab prefix <C->: "))
      (setq prefix (if (and (= (type rawPref) 'STR) (> (strlen rawPref) 0)) rawPref "C-"))
      (setq rawStart (getint "\nStarting sheet number <1>: "))
      (setq startNum (if (null rawStart) 1 rawStart))
      (setq rawWidth (getint "\nDigit width (1-4) <2>: "))
      (setq width (if (null rawWidth) 2 rawWidth))
      (if (< width 1) (setq width 1))
      (if (> width 4) (setq width 4))

      ;; Pass 1: assign collision-free temporary tab names
      (setq tmpSeq 0)
      (foreach pair ordered
        (setq tmpName (strcat "__SDS_TMP_" (itoa tmpSeq)))
        (while (sds:renlay-name-taken-p layouts tmpName)
          (setq tmpSeq (1+ tmpSeq))
          (setq tmpName (strcat "__SDS_TMP_" (itoa tmpSeq)))
        )
        (vla-put-Name (cdr pair) tmpName)
        (setq tmpSeq (1+ tmpSeq))
      )

      ;; Pass 2: assign final sequential padded names
      (setq idx 0)
      (foreach pair ordered
        (setq finalName (strcat prefix (sds:renlay-pad-int (+ startNum idx) width)))
        (vla-put-Name (cdr pair) finalName)
        (setq idx (1+ idx))
      )

      (princ (strcat "\nSDSRENLAY: Renamed " (itoa (length ordered))
                     " Paper Space layout(s)."))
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
