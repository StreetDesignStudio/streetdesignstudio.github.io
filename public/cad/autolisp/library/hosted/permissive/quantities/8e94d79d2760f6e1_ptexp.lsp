<code id="lispCodeBlock">;;; ==========================================================================
;;; PTEXP.LSP — Export AutoCAD POINT & LWPOLYLINE Vertices to CSV
;;; Command : PTEXP
;;; Author  : Binod Bhatt (imtechboss.com/autocad-lisp/export-coordinates-csv-lisp/)
;;; ==========================================================================
(vl-load-com)

(defun c:PTEXP ( / *error* doc oldCmd ss prec fname fp i ent ed etype idx pt zVal ptId count)
  (defun *error* (msg)
    (if fp (close fp))
    (if oldCmd (setvar "CMDECHO" oldCmd))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*")))
      (princ (strcat "\nPTEXP Error: " msg))
    )
    (princ)
  )

  (setq oldCmd (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (initget 4)
  (setq prec (getint "\nCoordinate decimal places <3>: "))
  (if (null prec) (setq prec 3))

  (princ "\nSelect POINT or LWPOLYLINE objects to export coordinates: ")
  (setq ss (ssget '((0 . "POINT,LWPOLYLINE"))))
  (if ss
    (progn
      (setq fname (getfiled "Save Survey Coordinates CSV" "survey-coords.csv" "csv" 1))
      (if fname
        (progn
          (setq fp (open fname "w")
                i 0
                count 0)
          (write-line "ID,SourceType,Easting,Northing,Elevation" fp)
          (while (< i (sslength ss))
            (setq ent (ssname ss i)
                  ed  (entget ent)
                  etype (cdr (assoc 0 ed)))
            (cond
              ((= etype "POINT")
                (setq pt (cdr (assoc 10 ed))
                      count (1+ count))
                (write-line
                  (strcat "P" (itoa count) ",POINT,"
                          (rtos (car pt) 2 prec) ","
                          (rtos (cadr pt) 2 prec) ","
                          (rtos (caddr pt) 2 prec))
                  fp)
              )
              ((= etype "LWPOLYLINE")
                (setq zVal (if (cdr (assoc 38 ed)) (cdr (assoc 38 ed)) 0.0)
                      idx 0)
                (foreach grp ed
                  (if (= (car grp) 10)
                    (progn
                      (setq count (1+ count)
                            idx (1+ idx)
                            pt (cdr grp))
                      (write-line
                        (strcat "V" (itoa count) ",POLYLINE_V" (itoa idx) ","
                                (rtos (car pt) 2 prec) ","
                                (rtos (cadr pt) 2 prec) ","
                                (rtos zVal 2 prec))
                        fp)
                    )
                  )
                )
              )
            )
            (setq i (1+ i))
          )
          (close fp)
          (setq fp nil)
          (princ (strcat "\nPTEXP complete: wrote " (itoa count) " coordinate row(s) to " fname))
        )
        (princ "\nSave cancelled.")
      )
    )
    (princ "\nNo POINT or LWPOLYLINE objects selected.")
  )

  (setvar "CMDECHO" oldCmd)
  (princ)
)</code>
