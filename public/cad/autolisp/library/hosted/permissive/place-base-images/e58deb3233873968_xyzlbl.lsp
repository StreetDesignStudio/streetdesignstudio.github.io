<code id="lispCodeBlock">;;; ==========================================================================
;;; XYZLBL.LSP — Survey Coordinate Leader Annotator (WCS Easting/Northing)
;;; Command : XYZLBL
;;; Author  : Binod Bhatt (imtechboss.com/autocad-lisp/coordinate-label-lisp/)
;;; ==========================================================================
(vl-load-com)

(defun c:XYZLBL ( / *error* doc oldCmd th prec incZ ptUcs lpUcs ptWcs lpWcs lblStr count)
  (defun *error* (msg)
    (if oldCmd (setvar "CMDECHO" oldCmd))
    (if doc (vla-EndUndoMark doc))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*")))
      (princ (strcat "\nXYZLBL Error: " msg))
    )
    (princ)
  )

  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vla-StartUndoMark doc)
  (setq oldCmd (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (initget 4)
  (setq prec (getint "\nCoordinate decimal places <3>: "))
  (if (null prec) (setq prec 3))

  (initget "Yes No")
  (setq incZ (getkword "\nInclude Z elevation? [Yes/No] <No>: "))
  (if (null incZ) (setq incZ "No"))

  (initget 6)
  (setq th (getreal (strcat "\nText height <" (rtos (getvar "TEXTSIZE") 2 2) ">: ")))
  (if (null th) (setq th (getvar "TEXTSIZE")))

  (setq count 0)
  (while (setq ptUcs (getpoint "\nPick survey point [Enter to finish]: "))
    (setq lpUcs (getpoint ptUcs "\nPick label placement point [Enter for auto-offset]: "))
    (if (null lpUcs)
      (setq lpUcs (list (+ (car ptUcs) (* th 3.0)) (+ (cadr ptUcs) (* th 3.0)) (caddr ptUcs)))
    )
    (setq ptWcs (trans ptUcs 1 0)
          lpWcs (trans lpUcs 1 0))
    (setq lblStr (strcat "E: " (rtos (car ptWcs) 2 prec)
                         "\\PN: " (rtos (cadr ptWcs) 2 prec)))
    (if (= incZ "Yes")
      (setq lblStr (strcat lblStr "\\PZ: " (rtos (caddr ptWcs) 2 prec)))
    )

    ;; Draw non-snapping leader line in WCS via entmakex
    (entmakex
      (list
        (cons 0 "LINE")
        (cons 10 ptWcs)
        (cons 11 lpWcs)
      )
    )
    ;; Place small target circle at pick point
    (entmakex
      (list
        (cons 0 "CIRCLE")
        (cons 10 ptWcs)
        (cons 40 (* th 0.25))
      )
    )
    ;; Place formatted MTEXT beside leader tip
    (entmakex
      (list
        (cons 0 "MTEXT")
        (cons 100 "AcDbEntity")
        (cons 100 "AcDbMText")
        (cons 10 (list (+ (car lpWcs) (* th 0.4)) (cadr lpWcs) 0.0))
        (cons 40 th)
        (cons 71 4) ; Middle-Left justification
        (cons 1 lblStr)
      )
    )
    (setq count (1+ count))
  )

  (princ (strcat "\nXYZLBL finished: placed " (itoa count) " WCS coordinate label(s)."))
  (setvar "CMDECHO" oldCmd)
  (vla-EndUndoMark doc)
  (princ)
)</code>
