; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R031
; Command : C:SDSCASETXT
; Title   : Convert text case (Upper / Lower)
; Usage   : Select TEXT and MTEXT entities and choose Upper or Lower
;           (default Upper) to convert text case while skipping locked
;           layers and preserving MTEXT formatting codes.
(vl-load-com)

(defun sds:casetxt-layer-locked-p (lay / tbl flags)
  (if (and lay
           (= (type lay) 'STR)
           (setq tbl (tblsearch "LAYER" lay))
           (setq flags (cdr (assoc 70 tbl))))
    (= 4 (logand 4 flags))
    nil
  )
)

(defun sds:casetxt-get-text-str (edata / res pair)
  (setq res "")
  (foreach pair edata
    (if (= (car pair) 3)
      (setq res (strcat res (cdr pair)))
    )
  )
  (if (assoc 1 edata)
    (setq res (strcat res (cdr (assoc 1 edata))))
  )
  res
)

(defun sds:casetxt-set-text-str (edata newStr / etype cleaned chunks pos remStr out added pair c)
  (setq etype (cdr (assoc 0 edata)))
  (if (and (= etype "MTEXT") (> (strlen newStr) 250))
    (progn
      (setq chunks nil
            pos    1)
      (while (> (1+ (- (strlen newStr) pos)) 250)
        (setq chunks (cons (cons 3 (substr newStr pos 250)) chunks)
              pos    (+ pos 250))
      )
      (setq chunks (reverse chunks)
            remStr (substr newStr pos)
            out    nil
            added  nil)
      (foreach pair edata
        (cond
          ((= (car pair) 3) nil)
          ((= (car pair) 1)
           (foreach c chunks
             (setq out (cons c out))
           )
           (setq out   (cons (cons 1 remStr) out)
                 added T))
          (T (setq out (cons pair out)))
        )
      )
      (if (not added)
        (progn
          (foreach c chunks
            (setq out (cons c out))
          )
          (setq out (cons (cons 1 remStr) out))
        )
      )
      (reverse out)
    )
    (progn
      (setq cleaned nil)
      (foreach pair edata
        (if (/= (car pair) 3)
          (setq cleaned (cons pair cleaned))
        )
      )
      (setq cleaned (reverse cleaned))
      (if (assoc 1 cleaned)
        (subst (cons 1 newStr) (assoc 1 cleaned) cleaned)
        (append cleaned (list (cons 1 newStr)))
      )
    )
  )
)

(defun sds:mtext-strcase (str toLower / len i out ch nxt j payload)
  (if (or (null str) (/= (type str) 'STR))
    ""
    (progn
      (setq len (strlen str)
            i   1
            out "")
      (while (<= i len)
        (setq ch (substr str i 1))
        (cond
          ((and (= ch "\\") (< i len))
           (setq nxt (substr str (1+ i) 1))
           (cond
             ((member nxt '("{" "}" "\\" "P" "~" "N" "L" "l" "O" "o" "K" "k"))
              (setq out (strcat out ch nxt)
                    i   (+ i 2)))
             ((= nxt "S")
              (setq j (+ i 2))
              (while (and (<= j len) (/= (substr str j 1) ";"))
                (setq j (1+ j))
              )
              (setq payload (if (> j (+ i 2))
                              (substr str (+ i 2) (- j (+ i 2)))
                              ""))
              (setq out (strcat out "\\S" (strcase payload toLower)
                                (if (<= j len) ";" "")))
              (setq i (if (<= j len) (1+ j) (1+ len))))
             ((member nxt '("H" "W" "C" "c" "F" "f" "A" "Q" "T" "p"))
              (setq j (+ i 2))
              (while (and (<= j len) (/= (substr str j 1) ";"))
                (setq j (1+ j))
              )
              (setq out (strcat out (substr str i (- (if (<= j len) (1+ j) (1+ len)) i))))
              (setq i (if (<= j len) (1+ j) (1+ len))))
             (T
              (setq out (strcat out ch)
                    i   (1+ i)))
           ))
          ((or (= ch "{") (= ch "}"))
           (setq out (strcat out ch)
                 i   (1+ i)))
          (T
           (setq out (strcat out (strcase ch toLower))
                 i   (1+ i)))
        )
      )
      out
    )
  )
)

(defun C:SDSCASETXT ( / *error* old-cmdecho undo-flag ss mode toLower
                        i ent edata etype lay oldStr newStr cnt skipped sds-undo-doc)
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

  (princ "\nSelect TEXT and MTEXT entities: ")
  (setq ss (ssget '((0 . "TEXT,MTEXT"))))

  (if (and ss (> (sslength ss) 0))
    (progn
      (initget "Upper Lower")
      (setq mode (getkword "\nConvert case [Upper/Lower] <Upper>: "))
      (if (or (null mode) (= mode ""))
        (setq mode "Upper")
      )
      (setq toLower (= (strcase mode) "LOWER"))

      (vla-StartUndoMark sds-undo-doc)
      (setq undo-flag T
            i         0
            cnt       0
            skipped   0)

      (while (< i (sslength ss))
        (setq ent   (ssname ss i)
              edata (entget ent)
              etype (cdr (assoc 0 edata))
              lay   (cdr (assoc 8 edata)))
        (if (sds:casetxt-layer-locked-p lay)
          (setq skipped (1+ skipped))
          (progn
            (setq oldStr (sds:casetxt-get-text-str edata)
                  newStr (if (= etype "MTEXT")
                           (sds:mtext-strcase oldStr toLower)
                           (strcase oldStr toLower)))
            (if (entmod (sds:casetxt-set-text-str edata newStr))
              (setq cnt (1+ cnt))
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

      (princ (strcat "\nConverted " (itoa cnt) " text entity(ies) to " mode " case."))
      (if (> skipped 0)
        (princ (strcat " Skipped " (itoa skipped) " on locked layer(s)."))
      )
    )
    (princ "\nNo TEXT or MTEXT entities selected.")
  )

  (if old-cmdecho
    (setvar "CMDECHO" old-cmdecho)
  )
  (princ)
)

(princ)
