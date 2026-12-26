;;; SDSSPLICE.lsp — Place pull-box conductor splice/pass-through callout with leader
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:splc-split-cables (str / res pos tok)
  (setq res nil)
  (while (setq pos (vl-string-position (ascii ",") str))
    (setq tok (vl-string-trim " \t\r\n" (substr str 1 pos)))
    (if (/= tok "")
      (setq res (append res (list tok)))
    )
    (setq str (substr str (+ pos 2)))
  )
  (setq tok (vl-string-trim " \t\r\n" str))
  (if (/= tok "")
    (setq res (append res (list tok)))
  )
  res
)

(defun sds:splc-build-body (entries / body item)
  (setq body "PULL BOX CABLES:")
  (foreach item entries
    (setq body (strcat body "\\P" item))
  )
  body
)

(defun sds:splc-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun sds:splc-make-line (p1 p2)
  (entmakex
    (list
      (cons 0 "LINE")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbLine")
      (cons 10 (list (float (car p1)) (float (cadr p1)) 0.0))
      (cons 11 (list (float (car p2)) (float (cadr p2)) 0.0))
    )
  )
)

(defun sds:splc-make-mtext (pLbl bodyStr txtH rot)
  (entmakex
    (list
      (cons 0 "MTEXT")
      (cons 100 "AcDbEntity")
      (cons 100 "AcDbMText")
      (cons 10 (list (float (car pLbl)) (float (cadr pLbl)) 0.0))
      (cons 40 (float txtH))
      (cons 41 0.0)
      (cons 71 1)
      (cons 1 bodyStr)
      (cons 50 (float rot))
    )
  )
)

(defun C:SDSSPLICE (/ *error* old-echo undo-open pBox pLbl pBoxW pLblW ucsRot txtH rawStr entries bodyStr sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq old-echo (getvar "CMDECHO")
        undo-open nil
  )
  (defun *error* (msg)
    (if old-echo (setvar "CMDECHO" old-echo))
    (if undo-open
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-open nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (member msg '("Function cancelled" "quit / exit abort")))
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSSPLICE error: " msg))
    )
    (princ)
  )

  (setq pBox (getpoint "\nSpecify pull box location: "))
  (cond
    ((null pBox)
      (princ "\nSDSSPLICE cancelled.")
    )
    ((null (setq pLbl (getpoint pBox "\nSpecify callout landing point: ")))
      (princ "\nSDSSPLICE cancelled.")
    )
    (T
      (setq rawStr (getstring T "\nComma-separated cable list <1-12C,2-5C,2-LP>: "))
      (cond
        ((not (= (type rawStr) 'STR))
          (princ "\nError: Invalid cable list.")
        )
        ((= rawStr "")
          (setq entries (sds:splc-split-cables "1-12C,2-5C,2-LP"))
        )
        (T
          (setq entries (sds:splc-split-cables rawStr))
        )
      )
      (if (null entries)
        (princ "\nError: Cable list cannot be blank.")
        (progn
          (setq pBoxW   (trans pBox 1 0)
                pLblW   (trans pLbl 1 0)
                ucsRot  (angle '(0.0 0.0 0.0) (trans '(1.0 0.0 0.0) 1 0 T))
                txtH    (sds:splc-textsize)
                bodyStr (sds:splc-build-body entries)
          )
          (setvar "CMDECHO" 0)
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-open T)

          (sds:splc-make-line pBoxW pLblW)
          (sds:splc-make-mtext pLblW bodyStr txtH ucsRot)

          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (setq undo-open nil)
          (princ (strcat "\nSDSSPLICE: Placed pull-box splice callout with " (itoa (length entries)) " cable entry/entries."))
        )
      )
    )
  )
  (if old-echo (setvar "CMDECHO" old-echo))
  (princ)
)

(princ)
