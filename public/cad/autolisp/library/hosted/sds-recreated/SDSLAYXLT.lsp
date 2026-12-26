; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R075
; Command : C:SDSLAYXLT
; Title   : Translate drawing layers to agency standards from a user CSV table
; Usage   : Run SDSLAYXLT and enter path to a CSV mapping file with columns:
;           OldLayer,NewLayer,Color,Linetype (optional header row).
(vl-load-com)

(defun sds:layxlt-layer-locked-p (lay / tbl flg)
  (and lay
       (= (type lay) 'STR)
       (setq tbl (tblsearch "LAYER" lay))
       (setq flg (cdr (assoc 70 tbl)))
       (= 4 (logand 4 flg))
  )
)

(defun sds:layxlt-trim-str (s / len i j ch)
  (if (not (= (type s) 'STR))
    ""
    (progn
      (setq len (strlen s)
            i   1
            j   len)
      (while (and (<= i len)
                  (setq ch (ascii (substr s i 1)))
                  (or (= ch 32) (= ch 9) (= ch 13) (= ch 10)))
        (setq i (1+ i))
      )
      (while (and (>= j i)
                  (setq ch (ascii (substr s j 1)))
                  (or (= ch 32) (= ch 9) (= ch 13) (= ch 10)))
        (setq j (1- j))
      )
      (if (> i j)
        ""
        (substr s i (+ (- j i) 1))
      )
    )
  )
)

(defun sds:strip-quotes (s / len)
  (setq s   (sds:layxlt-trim-str s)
        len (strlen s))
  (if (and (>= len 2)
           (= (substr s 1 1) "\"")
           (= (substr s len 1) "\""))
    (sds:layxlt-trim-str (substr s 2 (- len 2)))
    s
  )
)

(defun sds:parse-csv-line (line / len i ch inq cur fields)
  (setq len    (strlen line)
        i      1
        inq    nil
        cur    ""
        fields nil)
  (while (<= i len)
    (setq ch (substr line i 1))
    (cond
      ((= ch "\"")
       (if (and inq (< i len) (= (substr line (1+ i) 1) "\""))
         (progn
           (setq cur (strcat cur "\"")
                 i   (1+ i))
         )
         (setq inq (not inq))
       )
      )
      ((and (= ch ",") (not inq))
       (setq fields (cons (sds:layxlt-trim-str cur) fields)
             cur    "")
      )
      ((or (= (ascii ch) 13) (= (ascii ch) 10))
       nil
      )
      (T
       (setq cur (strcat cur ch))
      )
    )
    (setq i (1+ i))
  )
  (setq fields (cons (sds:layxlt-trim-str cur) fields))
  (reverse fields)
)

(defun sds:make-layer (layName col ltype / useCol useLt)
  (setq useCol (if (and (numberp col) (>= col 1) (<= col 255)) (fix col) 7)
        useLt  (if (and (= (type ltype) 'STR)
                        (> (strlen ltype) 0)
                        (tblsearch "LTYPE" ltype))
                 ltype
                 "Continuous"))
  (entmakex
    (list
      '(0 . "LAYER")
      '(100 . "AcDbSymbolTableRecord")
      '(100 . "AcDbLayerTableRecord")
      (cons 2 layName)
      '(70 . 0)
      (cons 62 useCol)
      (cons 6 useLt)
    )
  )
)

(defun c:SDSLAYXLT (/ *error* old-cmdecho undo-flag fp csvPath line firstLine
                      cols col1 col2 col3 col4 oldUp colInt ltype mapList
                      entry oldRaw newName tbl srcLay ss i total ent ed entLay
                      layersCreated entsMoved lockedSkipped sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if fp
      (progn
        (close fp)
        (setq fp nil)
      )
    )
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and msg
             (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        undo-flag   nil
        fp          nil)
  (setvar "CMDECHO" 0)

  (setq csvPath (getstring T "\nPath to CSV layer mapping file (OldLayer,NewLayer,Color,Linetype): "))
  (setq csvPath (sds:strip-quotes csvPath))

  (cond
    ((or (null csvPath) (= csvPath ""))
     (princ "\nNo CSV file path entered.")
    )
    ((null (setq fp (open csvPath "r")))
     (princ (strcat "\nError: Unable to open CSV file \"" csvPath "\"."))
    )
    (T
     (setq mapList   nil
           firstLine T)
     (while (setq line (read-line fp))
       (if (and firstLine
                (>= (strlen line) 3)
                (= (ascii (substr line 1 1)) 239)
                (= (ascii (substr line 2 1)) 187)
                (= (ascii (substr line 3 1)) 191))
         (setq line (substr line 4))
       )
       (setq firstLine nil
             line      (sds:layxlt-trim-str line))
       (if (> (strlen line) 0)
         (progn
           (setq cols (sds:parse-csv-line line)
                 col1 (if (car cols) (car cols) "")
                 col2 (if (cadr cols) (cadr cols) "")
                 col3 (if (caddr cols) (caddr cols) "")
                 col4 (if (cadddr cols) (cadddr cols) "")
                 oldUp (strcase col1))
           (if (and (> (strlen col1) 0)
                    (> (strlen col2) 0)
                    (not (member oldUp '("OLDLAYER" "SOURCE"))))
             (progn
               (setq colInt (if (> (strlen col3) 0) (atoi col3) 7))
               (if (or (< colInt 1) (> colInt 255))
                 (setq colInt 7)
               )
               (setq ltype (if (> (strlen col4) 0) col4 "Continuous"))
               (setq mapList (cons (list oldUp col1 col2 colInt ltype) mapList))
             )
           )
         )
       )
     )
     (close fp)
     (setq fp nil)

     (setq mapList (reverse mapList))
     (if (null mapList)
       (princ "\nNo valid layer mapping rows found in CSV.")
       (progn
         (setq layersCreated 0
               entsMoved     0
               lockedSkipped 0)
         (vla-StartUndoMark sds-undo-doc)
         (setq undo-flag T)

         (foreach entry mapList
           (setq oldUp   (nth 0 entry)
                 oldRaw  (nth 1 entry)
                 newName (nth 2 entry)
                 colInt  (nth 3 entry)
                 ltype   (nth 4 entry)
                 tbl     (tblsearch "LAYER" oldRaw)
                 srcLay  (if tbl (cdr (assoc 2 tbl)) oldRaw)
                 ss      (ssget "_X" (list (cons 8 srcLay))))
           (if (or tbl ss)
             (if (sds:layxlt-layer-locked-p srcLay)
               (progn
                 (setq lockedSkipped (1+ lockedSkipped))
                 (princ (strcat "\nSkipped locked source layer: \"" srcLay "\""))
               )
               (progn
                 (if (not (tblsearch "LAYER" newName))
                   (if (sds:make-layer newName colInt ltype)
                     (setq layersCreated (1+ layersCreated))
                   )
                 )
                 (if (and ss (/= oldUp (strcase newName)))
                   (progn
                     (setq total (sslength ss)
                           i     0)
                     (while (< i total)
                       (setq ent    (ssname ss i)
                             ed     (entget ent)
                             entLay (cdr (assoc 8 ed)))
                       (if (and (= (strcase entLay) oldUp)
                                (not (sds:layxlt-layer-locked-p entLay)))
                         (if (entmod (subst (cons 8 newName) (assoc 8 ed) ed))
                           (setq entsMoved (1+ entsMoved))
                         )
                       )
                       (setq i (1+ i))
                     )
                   )
                 )
               )
             )
           )
         )

         (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
         (setq undo-flag nil)
         (princ (strcat "\nLayer translation complete: "
                        (itoa layersCreated) " layer(s) created, "
                        (itoa entsMoved) " entity(ies) translated"))
         (if (> lockedSkipped 0)
           (princ (strcat ", " (itoa lockedSkipped) " locked source layer(s) skipped"))
         )
         (princ ".")
       )
     )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
