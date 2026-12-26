; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R029
; Command : C:SDSSUMNUM
; Title   : Sum numeric values in text objects
; Usage   : Select TEXT and MTEXT entities to parse numeric values and
;           report their count, sum, and average without modifying the
;           drawing.
(vl-load-com)

(defun sds:sumnum-get-text-str (edata / res pair)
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

(defun sds:convert-stack-sep (s / i len ch out)
  (setq i   1
        len (strlen s)
        out "")
  (while (<= i len)
    (setq ch (substr s i 1))
    (if (or (= ch "^") (= ch "#"))
      (setq out (strcat out "/"))
      (setq out (strcat out ch))
    )
    (setq i (1+ i))
  )
  out
)

(defun sds:strip-mtext (str / len i out ch nxt j payload)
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
             ((member nxt '("{" "}" "\\"))
              (setq out (strcat out nxt)
                    i   (+ i 2)))
             ((member nxt '("P" "~" "N"))
              (setq out (strcat out " ")
                    i   (+ i 2)))
             ((member nxt '("L" "l" "O" "o" "K" "k"))
              (setq i (+ i 2)))
             ((= nxt "S")
              (setq j (+ i 2))
              (while (and (<= j len) (/= (substr str j 1) ";"))
                (setq j (1+ j))
              )
              (setq payload (if (> j (+ i 2))
                              (substr str (+ i 2) (- j (+ i 2)))
                              ""))
              (setq out (strcat out (sds:convert-stack-sep payload)))
              (setq i (if (<= j len) (1+ j) (1+ len))))
             ((member nxt '("H" "W" "C" "c" "F" "f" "A" "Q" "T" "p"))
              (setq j (+ i 2))
              (while (and (<= j len) (/= (substr str j 1) ";"))
                (setq j (1+ j))
              )
              (setq i (if (<= j len) (1+ j) (1+ len))))
             (T
              (setq out (strcat out ch)
                    i   (1+ i)))
           ))
          ((or (= ch "{") (= ch "}"))
           (setq i (1+ i)))
          (T
           (setq out (strcat out ch)
                 i   (1+ i)))
        )
      )
      out
    )
  )
)

(defun sds:sumnum-trim-str (str / s e len)
  (if (or (null str) (/= (type str) 'STR))
    ""
    (progn
      (setq len (strlen str)
            s   1
            e   len)
      (while (and (<= s e) (member (substr str s 1) '(" " "\t" "\r" "\n")))
        (setq s (1+ s))
      )
      (while (and (>= e s) (member (substr str e 1) '(" " "\t" "\r" "\n")))
        (setq e (1- e))
      )
      (if (> s e)
        ""
        (substr str s (+ (- e s) 1))
      )
    )
  )
)

(defun C:SDSSUMNUM ( / *error* old-cmdecho undo-flag ss i ent edata etype
                       rawStr cleaned val total numCnt avg sds-undo-doc)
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

  (princ "\nSelect TEXT and MTEXT entities to sum: ")
  (setq ss (ssget '((0 . "TEXT,MTEXT"))))

  (if (and ss (> (sslength ss) 0))
    (progn
      (vla-StartUndoMark sds-undo-doc)
      (setq undo-flag T
            i         0
            total     0.0
            numCnt    0)

      (while (< i (sslength ss))
        (setq ent    (ssname ss i)
              edata  (entget ent)
              etype  (cdr (assoc 0 edata))
              rawStr (sds:sumnum-get-text-str edata))
        (if (= etype "MTEXT")
          (setq rawStr (sds:strip-mtext rawStr))
        )
        (setq cleaned (sds:sumnum-trim-str rawStr))
        (if (and (/= cleaned "") (setq val (distof cleaned)))
          (setq total  (+ total (float val))
                numCnt (1+ numCnt))
        )
        (setq i (1+ i))
      )

      (if undo-flag
        (progn
          (setq undo-flag nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        )
      )

      (if (> numCnt 0)
        (progn
          (setq avg (/ total (float numCnt)))
          (princ (strcat "\nCount: " (itoa numCnt)
                         " | Sum: " (rtos total 2 4)
                         " | Average: " (rtos avg 2 4)))
        )
        (princ "\nNo numeric values found in selected text entities.")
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
