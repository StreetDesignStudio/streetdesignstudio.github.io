;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSPTEXP — Export selected POINT entities and polyline vertices to CSV
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:ptexp-trim-path (s / res)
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

(defun sds:ptexp-csv-cell (s / pos out)
  (if (not (= (type s) 'STR)) (setq s ""))
  (if (or (vl-string-position 44 s) (vl-string-position 34 s))
    (progn
      (setq out "")
      (while (setq pos (vl-string-position 34 s))
        (setq out (strcat out (substr s 1 pos) "\"\"")
              s (substr s (+ pos 2))
        )
      )
      (strcat "\"" out s "\"")
    )
    s
  )
)

(defun sds:ptexp-emit-row (fh ptIdx lay pt / xVal yVal zVal)
  (setq xVal (float (car pt))
        yVal (float (cadr pt))
        zVal (if (cddr pt) (float (caddr pt)) 0.0)
  )
  (write-line
    (strcat "P" (itoa ptIdx) ","
            (sds:ptexp-csv-cell lay) ","
            (rtos xVal 2 4) ","
            (rtos yVal 2 4) ","
            (rtos zVal 2 4)
    )
    fh
  )
)

(defun C:SDSPTEXP (/ *error* old-ce fh ss path idx len en ed etype lay elev pair wpt cnt)
  (defun *error* (msg)
    (if fh (progn (close fh) (setq fh nil)))
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSPTEXP error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (princ "\nSelect POINT and LWPOLYLINE objects to export: ")
  (setq ss (ssget '((0 . "POINT,LWPOLYLINE"))))
  (cond
    ((null ss)
      (princ "\nNo POINT or LWPOLYLINE objects selected.")
    )
    (T
      (setq path (sds:ptexp-trim-path (getstring T "\nOutput CSV file path: ")))
      (cond
        ((= path "")
          (princ "\nNo output CSV path entered.")
        )
        ((null (setq fh (open path "w")))
          (princ (strcat "\nUnable to open CSV file for writing: " path))
        )
        (T
          (write-line "PointID,Layer,X,Y,Z" fh)
          (setq idx 0
                len (sslength ss)
                cnt 0
          )
          (while (< idx len)
            (setq en (ssname ss idx)
                  ed (entget en)
                  etype (cdr (assoc 0 ed))
                  lay (if (cdr (assoc 8 ed)) (cdr (assoc 8 ed)) "0")
            )
            (cond
              ((= etype "POINT")
                (setq cnt (1+ cnt))
                (sds:ptexp-emit-row fh cnt lay (cdr (assoc 10 ed)))
              )
              ((= etype "LWPOLYLINE")
                (setq elev (if (cdr (assoc 38 ed)) (float (cdr (assoc 38 ed))) 0.0))
                (foreach pair ed
                  (if (= (car pair) 10)
                    (progn
                      (setq wpt (trans (list (cadr pair) (caddr pair) elev) en 0)
                            cnt (1+ cnt)
                      )
                      (sds:ptexp-emit-row fh cnt lay wpt)
                    )
                  )
                )
              )
            )
            (setq idx (1+ idx))
          )
          (princ (strcat "\nSDSPTEXP: Exported " (itoa cnt) " point(s) to " path "."))
        )
      )
    )
  )

  (if fh (progn (close fh) (setq fh nil)))
  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
