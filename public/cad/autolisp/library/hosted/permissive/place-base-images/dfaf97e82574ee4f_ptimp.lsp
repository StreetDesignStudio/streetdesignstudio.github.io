<code id="lispCodeBlock">;;; ==========================================================================
;;; PTIMP.LSP — Import Survey CSV Points (ID,Easting,Northing,Elev,Code)
;;; Command : PTIMP
;;; Author  : Binod Bhatt (imtechboss.com/autocad-lisp/csv-coordinate-import-lisp/)
;;; ==========================================================================
(vl-load-com)

(defun _ptimp-split (str delim / pos out)
  (setq out '())
  (while (setq pos (vl-string-search delim str))
    (setq out (cons (vl-string-trim " \t\r\n" (substr str 1 pos)) out)
          str (substr str (+ pos 1 (strlen delim))))
  )
  (reverse (cons (vl-string-trim " \t\r\n" str) out))
)

(defun _ptimp-mkpt (pt lay)
  (entmakex
    (list
      (cons 0 "POINT")
      (cons 8 lay)
      (cons 10 pt)
    )
  )
)

(defun _ptimp-mktxt (pt h lay txtStr)
  (entmakex
    (list
      (cons 0 "TEXT")
      (cons 8 lay)
      (cons 10 pt)
      (cons 40 h)
      (cons 1 txtStr)
    )
  )
)

(defun c:PTIMP ( / *error* doc oldCmd fname fp line cols sep idStr eVal nVal zVal codeStr pt h layPt layLbl okCount skipCount firstChar)
  (defun *error* (msg)
    (if fp (close fp))
    (if oldCmd (setvar "CMDECHO" oldCmd))
    (if doc (vla-EndUndoMark doc))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*")))
      (princ (strcat "\nPTIMP Error: " msg))
    )
    (princ)
  )

  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vla-StartUndoMark doc)
  (setq oldCmd (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq fname (getfiled "Select Survey Point CSV File" "" "csv;txt" 4))
  (if fname
    (progn
      (initget 6)
      (setq h (getreal (strcat "\nLabel text height <" (rtos (getvar "TEXTSIZE") 2 2) ">: ")))
      (if (null h) (setq h (getvar "TEXTSIZE")))
      (setq layPt "SURV-PTS"
            layLbl "SURV-LBLS"
            okCount 0
            skipCount 0
            fp (open fname "r"))
      (while (setq line (read-line fp))
        (setq line (vl-string-trim " \t\r\n" line))
        (if (/= line "")
          (progn
            (setq sep (if (vl-string-search "," line) "," "\t")
                  cols (_ptimp-split line sep))
            (if (>= (length cols) 3)
              (progn
                (setq idStr (nth 0 cols)
                      eVal  (distof (nth 1 cols) 2)
                      nVal  (distof (nth 2 cols) 2)
                      zVal  (if (and (>= (length cols) 4) (distof (nth 3 cols) 2))
                              (distof (nth 3 cols) 2)
                              0.0)
                      codeStr (if (>= (length cols) 5) (nth 4 cols) ""))
                (if (and eVal nVal)
                  (progn
                    (setq pt (list eVal nVal zVal))
                    (_ptimp-mkpt pt layPt)
                    (_ptimp-mktxt (list (+ eVal (* 0.5 h)) (+ nVal (* 0.4 h)) zVal)
                                  h
                                  layLbl
                                  (strcat idStr
                                          (if (/= codeStr "") (strcat " (" codeStr ")") "")
                                          " [" (rtos zVal 2 3) "]"))
                    (setq okCount (1+ okCount))
                  )
                  (setq skipCount (1+ skipCount))
                )
              )
              (setq skipCount (1+ skipCount))
            )
          )
        )
      )
      (close fp)
      (setq fp nil)
      (setvar "PDMODE" 34)
      (setvar "PDSIZE" (* 0.8 h))
      (princ (strcat "\nPTIMP complete: imported " (itoa okCount) " points (skipped " (itoa skipCount) " header/blank rows)."))
    )
    (princ "\nFile selection cancelled.")
  )

  (setvar "CMDECHO" oldCmd)
  (vla-EndUndoMark doc)
  (princ)
)</code>
