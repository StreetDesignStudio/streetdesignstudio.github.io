;;; SDSALNCSV.lsp — Export centerline alignment stations, PIs, bearings, and curve radii to CSV
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:alncsv-pad2 (n)
  (if (< n 10)
    (strcat "0" (itoa n))
    (itoa n)
  )
)

(defun sds:alncsv-fmt-sta (val / neg aval hund remv cents whole frac)
  (setq neg   (< val 0.0)
        aval  (abs val)
        hund  (fix (/ aval 100.0))
        remv  (- aval (* 100.0 hund))
        cents (fix (+ (* remv 100.0) 0.5))
  )
  (if (>= cents 10000)
    (setq hund  (1+ hund)
          cents (- cents 10000)
    )
  )
  (setq whole (/ cents 100)
        frac  (rem cents 100)
  )
  (strcat (if neg "-" "")
          (itoa hund) "+"
          (sds:alncsv-pad2 whole) "."
          (sds:alncsv-pad2 frac))
)

(defun sds:alncsv-bearing (p1 p2 / ang-deg az ns ew bdeg tsec d m s)
  (setq ang-deg (* (/ 180.0 pi) (angle p1 p2))
        az      (rem (- 90.0 ang-deg) 360.0)
  )
  (if (< az 0.0) (setq az (+ az 360.0)))
  (cond
    ((<= az 90.0)  (setq ns "N" ew "E" bdeg az))
    ((<= az 180.0) (setq ns "S" ew "E" bdeg (- 180.0 az)))
    ((<= az 270.0) (setq ns "S" ew "W" bdeg (- az 180.0)))
    (t             (setq ns "N" ew "W" bdeg (- 360.0 az)))
  )
  (setq tsec (fix (+ (* bdeg 3600.0) 0.5))
        d    (/ tsec 3600)
        m    (/ (rem tsec 3600) 60)
        s    (rem tsec 60)
  )
  (strcat ns " "
          (sds:alncsv-pad2 d) "d"
          (sds:alncsv-pad2 m) "'"
          (sds:alncsv-pad2 s) "\" "
          ew)
)

(defun sds:alncsv-csv-quote (txt / pos out ch)
  (if (or (vl-string-search "," txt)
          (vl-string-search "\"" txt))
    (progn
      (setq out "\""
            pos 1
      )
      (while (<= pos (strlen txt))
        (setq ch (substr txt pos 1))
        (if (= ch "\"")
          (setq out (strcat out "\"\""))
          (setq out (strcat out ch))
        )
        (setq pos (1+ pos))
      )
      (strcat out "\"")
    )
    txt
  )
)

(defun sds:alncsv-read-verts (ent ed / elev verts cur-p cur-b pair)
  (setq elev  (if (cdr (assoc 38 ed)) (cdr (assoc 38 ed)) 0.0)
        verts '()
        cur-p nil
        cur-b 0.0
  )
  (foreach pair ed
    (cond
      ((= (car pair) 10)
       (if cur-p (setq verts (cons (list cur-p cur-b) verts)))
       (setq cur-p (trans (list (cadr pair) (caddr pair) elev) ent 0)
             cur-b 0.0
       )
      )
      ((and cur-p (= (car pair) 42))
       (setq cur-b (cdr pair))
      )
    )
  )
  (if cur-p (setq verts (cons (list cur-p cur-b) verts)))
  (reverse verts)
)

(defun C:SDSALNCSV (/ *error* old-echo fp sel pl-ent ed start-sta raw-path
                      out-path closed verts n cur-sta i v1 v2 p1 p2 b chord
                      delta rad seg-len seg-type rad-str line)
  (setq old-echo (getvar "CMDECHO")
        fp       nil
  )

  (defun *error* (msg)
    (if fp
      (progn
        (close fp)
        (setq fp nil)
      )
    )
    (if old-echo (setvar "CMDECHO" old-echo))
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSALNCSV error: " msg))
    )
    (princ)
  )

  (setq sel (entsel "\nSelect centerline LWPOLYLINE: "))
  (cond
    ((null sel)
     (princ "\nNo polyline selected.")
    )
    ((/= "LWPOLYLINE" (cdr (assoc 0 (setq ed (entget (setq pl-ent (car sel)))))))
     (princ "\nSelected object must be an LWPOLYLINE.")
    )
    (t
     (setq start-sta (getreal "\nStarting station <0.0>: "))
     (if (null start-sta) (setq start-sta 0.0))
     (setq raw-path (getstring T "\nOutput CSV file path: "))
     (setq out-path (if (= (type raw-path) 'STR)
                      (vl-string-trim " \t\r\n\"" raw-path)
                      ""
                    ))
     (if (= out-path "")
       (princ "\nOutput file path is empty; export cancelled.")
       (progn
         (setq verts  (sds:alncsv-read-verts pl-ent ed)
               n      (length verts)
               closed (= 1 (logand 1 (if (cdr (assoc 70 ed)) (cdr (assoc 70 ed)) 0)))
         )
         (if (< n 2)
           (princ "\nPolyline has fewer than 2 vertices.")
           (progn
             (setq fp (open out-path "w"))
             (if (null fp)
               (princ (strcat "\nUnable to open CSV file for writing: " out-path))
               (progn
                 (write-line "Vertex,Station,X,Y,SegType,SegLength,Radius" fp)
                 (setq cur-sta start-sta
                       i       0
                 )
                 (while (< i n)
                   (setq v1 (nth i verts)
                         p1 (car v1)
                         b  (cadr v1)
                         v2 (cond
                              ((< i (1- n)) (nth (1+ i) verts))
                              (closed (car verts))
                              (t nil)
                            )
                   )
                   (if (null v2)
                     (setq seg-type "END"
                           seg-len  0.0
                           rad-str  ""
                     )
                     (progn
                       (setq p2    (car v2)
                             chord (distance p1 p2)
                       )
                       (cond
                         ((<= chord 1e-9)
                          (setq seg-type "LINE"
                                seg-len  0.0
                                rad-str  ""
                          )
                         )
                         ((<= (abs b) 1e-6)
                          (setq seg-type (sds:alncsv-csv-quote
                                           (strcat "LINE " (sds:alncsv-bearing p1 p2)))
                                seg-len  chord
                                rad-str  ""
                          )
                         )
                         (t
                          (setq delta    (* 4.0 (atan (abs b)))
                                rad      (/ chord (* 2.0 (sin (* 0.5 delta))))
                                seg-len  (* rad delta)
                                seg-type "ARC"
                                rad-str  (rtos rad 2 4)
                          )
                         )
                       )
                     )
                   )
                   (setq line (strcat (itoa (1+ i)) ","
                                      (sds:alncsv-fmt-sta cur-sta) ","
                                      (rtos (car p1) 2 4) ","
                                      (rtos (cadr p1) 2 4) ","
                                      seg-type ","
                                      (rtos seg-len 2 4) ","
                                      rad-str))
                   (write-line line fp)
                   (setq cur-sta (+ cur-sta seg-len)
                         i       (1+ i)
                   )
                 )
                 (close fp)
                 (setq fp nil)
                 (princ (strcat "\nExported " (itoa n) " alignment vertices to " out-path))
               )
             )
           )
         )
       )
     )
    )
  )

  (if old-echo (setvar "CMDECHO" old-echo))
  (princ)
)

(princ)
