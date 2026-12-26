;; att-extract.lsp - Export block attributes to CSV
;; Command: ATTEXTRACT
;; Usage: APPLOAD -> ATTEXTRACT -> pick blocks -> choose CSV file
(defun c:ATTEXTRACT ( / ss i ent atts name line f path )
  (setq ss (ssget '((0 . "INSERT"))))
  (if ss
    (progn
      (setq path (getfiled "Save CSV" "" "csv" 1))
      (if path
        (progn
          (setq f (open path "w"))
          (write-line "BlockName,Tag,Value" f)
          (setq i 0)
          (repeat (sslength ss)
            (setq ent (ssname ss i))
            (setq atts (entget ent))
            (setq name (cdr (assoc 2 atts)))
            (if (assoc 66 atts)
              (progn
                (setq ent (entnext ent))
                (while (and ent (= "ATTRIB" (cdr (assoc 0 (entget ent)))))
                  (setq line (strcat name "," (cdr (assoc 2 (entget ent))) "," (cdr (assoc 1 (entget ent)))))
                  (write-line line f)
                  (setq ent (entnext ent))
                )
              )
            )
            (setq i (1+ i))
          )
          (close f)
          (princ (strcat "\nAttributes exported to " path))
        )
      )
    )
  )
  (princ)
)
(princ "\natt-extract.lsp loaded. Type ATTEXTRACT to run.")
(princ)
