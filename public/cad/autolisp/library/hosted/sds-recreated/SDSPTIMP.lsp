;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSPTIMP — Import control points (ID,E,N,Z) from CSV into drawing
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:ptimp-trim (s / res)
  (if (= (type s) 'STR)
    (progn
      (setq res (vl-string-trim " \t\r\n" s))
      (if (and (>= (strlen res) 2)
               (= (substr res 1 1) "\"")
               (= (substr res (strlen res) 1) "\""))
        (setq res (substr res 2 (- (strlen res) 2)))
      )
      (vl-string-trim " \t\r\n" res)
    )
    ""
  )
)

(defun sds:ptimp-strip-bom (s)
  (if (and (= (type s) 'STR)
           (>= (strlen s) 3)
           (= (ascii (substr s 1 1)) 239)
           (= (ascii (substr s 2 1)) 187)
           (= (ascii (substr s 3 1)) 191))
    (substr s 4)
    s
  )
)

(defun sds:ptimp-split (line / pos part out)
  (setq out nil)
  (while (setq pos (vl-string-position 44 line))
    (setq part (sds:ptimp-trim (substr line 1 pos))
          out (cons part out)
          line (substr line (+ pos 2))
    )
  )
  (reverse (cons (sds:ptimp-trim line) out))
)

(defun sds:ptimp-parse-num (s / idx len ch ok hasDig val)
  (setq s (sds:ptimp-trim s))
  (if (or (not (= (type s) 'STR)) (= (strlen s) 0))
    nil
    (progn
      (setq idx 1 len (strlen s) ok T hasDig nil)
      (while (and ok (<= idx len))
        (setq ch (substr s idx 1))
        (cond
          ((and (>= (ascii ch) 48) (<= (ascii ch) 57))
            (setq hasDig T)
          )
          ((member ch '("+" "-" "." "e" "E")) nil)
          (T (setq ok nil))
        )
        (setq idx (1+ idx))
      )
      (if (and ok hasDig)
        (progn
          (setq val (distof s 2))
          (if (numberp val) (float val) nil)
        )
        nil
      )
    )
  )
)

(defun sds:ptimp-add-pt (ptId eastVal nVal zVal lblH / pt pTxt lblStr)
  (setq pt (list eastVal nVal zVal))
  (entmakex (list '(0 . "POINT") (cons 10 pt)))
  (if (> lblH 0.0)
    (progn
      (setq pTxt (list (+ eastVal (* 0.5 lblH)) (+ nVal (* 0.5 lblH)) zVal)
            lblStr (strcat ptId " (" (rtos zVal 2 2) ")")
      )
      (entmakex
        (list '(0 . "TEXT")
              (cons 10 pTxt)
              (cons 40 lblH)
              (cons 1 lblStr)
              '(50 . 0.0)
              '(210 0.0 0.0 1.0)
        )
      )
    )
  )
)

(defun C:SDSPTIMP (/ *error* old-ce sds-undo-doc undo-on fh defH path tmp lblH
                     line firstLine cols ptId eastVal nVal zVal zRaw cnt)
  (defun *error* (msg)
    (if fh (progn (close fh) (setq fh nil)))
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSPTIMP error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq defH (getvar "TEXTSIZE"))
  (if (or (null defH) (<= defH 0.0)) (setq defH 2.0))

  (setq path (getstring T "\nCSV input file path: "))
  (setq path (sds:ptimp-trim path))
  (cond
    ((= path "")
      (princ "\nNo CSV file path entered.")
    )
    ((null (setq fh (open path "r")))
      (princ (strcat "\nUnable to open CSV file: " path))
    )
    (T
      (setq tmp (getreal (strcat "\nLabel text height (0 to skip) <" (rtos defH 2 2) ">: ")))
      (setq lblH (if (null tmp) defH (float tmp)))
      (if (< lblH 0.0)
        (princ "\nLabel height cannot be negative.")
        (progn
          (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-on T
                cnt 0
                firstLine T
          )
          (while (setq line (read-line fh))
            (if firstLine
              (progn
                (setq line (sds:ptimp-strip-bom line)
                      firstLine nil
                )
              )
            )
            (setq line (vl-string-trim " \t\r\n" line))
            (if (> (strlen line) 0)
              (progn
                (setq cols (sds:ptimp-split line))
                (if (>= (length cols) 3)
                  (progn
                    (setq ptId (nth 0 cols)
                          eastVal (sds:ptimp-parse-num (nth 1 cols))
                          nVal (sds:ptimp-parse-num (nth 2 cols))
                          zRaw (if (>= (length cols) 4) (nth 3 cols) "")
                    )
                    (if (and eastVal nVal)
                      (progn
                        (setq zVal (if (> (strlen zRaw) 0) (sds:ptimp-parse-num zRaw) 0.0))
                        (if (null zVal) (setq zVal 0.0))
                        (if (= ptId "") (setq ptId (strcat "PT" (itoa (1+ cnt)))))
                        (sds:ptimp-add-pt ptId eastVal nVal zVal lblH)
                        (setq cnt (1+ cnt))
                      )
                    )
                  )
                )
              )
            )
          )
          (princ (strcat "\nSDSPTIMP: Imported " (itoa cnt) " control point(s)."))
        )
      )
    )
  )

  (if fh (progn (close fh) (setq fh nil)))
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
