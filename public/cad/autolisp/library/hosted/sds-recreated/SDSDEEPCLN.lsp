;;; SDSDEEPCLN.lsp — Deep clean zero-length lines, blank text, and purge unused tables
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:dcln-layer-locked-p (lay / rec)
  (setq rec (if (= (type lay) 'STR) (tblsearch "LAYER" lay)))
  (and rec (= 4 (logand 4 (cdr (assoc 70 rec)))))
)

(defun sds:dcln-mtext-string (ed / acc pair)
  (setq acc "")
  (foreach pair ed
    (if (and (or (= (car pair) 3) (= (car pair) 1))
             (= (type (cdr pair)) 'STR))
      (setq acc (strcat acc (cdr pair)))
    )
  )
  acc
)

(defun sds:dcln-blank-str-p (s)
  (or (null s)
      (and (= (type s) 'STR)
           (= "" (vl-string-trim " \t\r\n" s))))
)

(defun sds:dcln-classify (ed / et p1 p2 rad)
  (setq et (cdr (assoc 0 ed)))
  (cond
    ((= et "LINE")
     (setq p1 (cdr (assoc 10 ed))
           p2 (cdr (assoc 11 ed))
     )
     (if (and p1 p2 (< (distance p1 p2) 1e-6))
       'GEOM
       nil
     )
    )
    ((or (= et "CIRCLE") (= et "ARC"))
     (setq rad (cdr (assoc 40 ed)))
     (if (and (numberp rad) (<= (abs rad) 1e-6))
       'GEOM
       nil
     )
    )
    ((= et "TEXT")
     (if (sds:dcln-blank-str-p (cdr (assoc 1 ed)))
       'TEXT
       nil
     )
    )
    ((= et "MTEXT")
     (if (sds:dcln-blank-str-p (sds:dcln-mtext-string ed))
       'TEXT
       nil
     )
    )
    (t nil)
  )
)

(defun C:SDSDEEPCLN (/ *error* old-echo undo-open e next-e ed lay kind
                       geom-cnt txt-cnt locked-cnt sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq old-echo   (getvar "CMDECHO")
        undo-open  nil
        geom-cnt   0
        txt-cnt    0
        locked-cnt 0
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
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSDEEPCLN error: " msg))
    )
    (princ)
  )

  (setvar "CMDECHO" 0)
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-open t
        e         (entnext)
  )

  (while e
    (setq next-e (entnext e)
          ed     (entget e)
          lay    (cdr (assoc 8 ed))
    )
    (if (sds:dcln-layer-locked-p lay)
      (setq locked-cnt (1+ locked-cnt))
      (progn
        (setq kind (sds:dcln-classify ed))
        (cond
          ((= kind 'GEOM)
           (entdel e)
           (setq geom-cnt (1+ geom-cnt))
          )
          ((= kind 'TEXT)
           (entdel e)
           (setq txt-cnt (1+ txt-cnt))
          )
        )
      )
    )
    (setq e next-e)
  )

  (command "_.-PURGE" "_A" "*" "_N")
  (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
  (setq undo-open nil)

  (princ "\n--- SDS Deep Clean Summary ---")
  (princ (strcat "\nDegenerate geometry erased (zero-length LINE / zero-radius CIRCLE/ARC): "
                 (itoa geom-cnt)))
  (princ (strcat "\nBlank/whitespace TEXT/MTEXT removed: " (itoa txt-cnt)))
  (if (> locked-cnt 0)
    (princ (strcat "\nEntities on locked layers skipped safely: " (itoa locked-cnt)))
  )
  (princ "\nUnused named tables purged via -PURGE All.")

  (if old-echo (setvar "CMDECHO" old-echo))
  (princ)
)

(princ)
