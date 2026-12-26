;;; SDSXTREE.lsp — Print Xref hierarchy, mode, dependent-layer counts, and unresolved status
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:xtr-count-dep-layers (/ rec layName barPos key counts pair)
  (setq counts nil
        rec (tblnext "LAYER" T)
  )
  (while rec
    (setq layName (cdr (assoc 2 rec)))
    (if (= (type layName) 'STR)
      (progn
        (setq barPos (vl-string-search "|" layName))
        (if (and barPos (> barPos 0))
          (progn
            (setq key (strcase (substr layName 1 barPos))
                  pair (assoc key counts)
            )
            (if pair
              (setq counts (subst (cons key (1+ (cdr pair))) pair counts))
              (setq counts (cons (cons key 1) counts))
            )
          )
        )
      )
    )
    (setq rec (tblnext "LAYER"))
  )
  counts
)

(defun sds:xtr-get-path (rec xname / p bEnt ed)
  (setq p (cdr (assoc 1 rec)))
  (if (and (= (type p) 'STR) (> (strlen p) 0))
    p
    (progn
      (setq bEnt (tblobjname "BLOCK" xname))
      (if bEnt
        (progn
          (setq ed (entget bEnt)
                p (cdr (assoc 1 ed))
          )
          (if (= (type p) 'STR) p "")
        )
        ""
      )
    )
  )
)

(defun sds:xtr-pad-right (s width / out)
  (setq out (if (= (type s) 'STR) s ""))
  (while (< (strlen out) width)
    (setq out (strcat out " "))
  )
  out
)

(defun sds:xtr-collect-xrefs (layCounts / rec flg xname mode loaded status depCnt pair xpath flagText res)
  (setq res nil
        rec (tblnext "BLOCK" T)
  )
  (while rec
    (setq flg (cdr (assoc 70 rec)))
    (if (and (= (type flg) 'INT) (= 4 (logand 4 flg)))
      (progn
        (setq xname (cdr (assoc 2 rec)))
        (if (= (type xname) 'STR)
          (progn
            (setq mode   (if (= 8 (logand 8 flg)) "Overlay" "Attach")
                  loaded (= 32 (logand 32 flg))
                  status (if loaded "Loaded" "Unloaded")
                  pair   (assoc (strcase xname) layCounts)
                  depCnt (if pair (cdr pair) 0)
                  xpath  (sds:xtr-get-path rec xname)
                  flagText
                    (cond
                      ((and (not loaded) (= xpath "")) " [UNRESOLVED: UNLOADED + EMPTY PATH]")
                      ((not loaded) " [UNLOADED/UNRESOLVED]")
                      ((= xpath "") " [EMPTY PATH]")
                      (T "")
                    )
                  res (cons (list xname mode status depCnt xpath flagText) res)
            )
          )
        )
      )
    )
    (setq rec (tblnext "BLOCK"))
  )
  (reverse res)
)

(defun C:SDSXTREE (/ *error* layCounts xrefs item totalCnt loadedCnt flaggedCnt totalDep)
  (defun *error* (msg)
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSXTREE error: " msg))
    )
    (princ)
  )

  (setq layCounts (sds:xtr-count-dep-layers)
        xrefs (sds:xtr-collect-xrefs layCounts)
  )

  (if (null xrefs)
    (princ "\nSDSXTREE: No Xrefs found in this drawing.")
    (progn
      (setq totalCnt 0
            loadedCnt 0
            flaggedCnt 0
            totalDep 0
      )
      (princ "\n--- SDSXTREE: Xref Hierarchy & Status Audit ---")
      (princ
        (strcat
          "\n"
          (sds:xtr-pad-right "Name" 24)
          (sds:xtr-pad-right "Mode" 10)
          (sds:xtr-pad-right "Status" 10)
          (sds:xtr-pad-right "Layers" 8)
          "Path"
        )
      )
      (princ "\n------------------------------------------------------------------------")
      (foreach item xrefs
        (setq totalCnt (1+ totalCnt)
              totalDep (+ totalDep (nth 3 item))
        )
        (if (= (nth 2 item) "Loaded")
          (setq loadedCnt (1+ loadedCnt))
        )
        (if (/= (nth 5 item) "")
          (setq flaggedCnt (1+ flaggedCnt))
        )
        (princ
          (strcat
            "\n"
            (sds:xtr-pad-right (nth 0 item) 24)
            (sds:xtr-pad-right (nth 1 item) 10)
            (sds:xtr-pad-right (nth 2 item) 10)
            (sds:xtr-pad-right (itoa (nth 3 item)) 8)
            (if (= (nth 4 item) "") "<none>" (nth 4 item))
            (nth 5 item)
          )
        )
      )
      (princ "\n------------------------------------------------------------------------")
      (princ
        (strcat
          "\nSummary: "
          (itoa totalCnt)
          " Xref(s), "
          (itoa loadedCnt)
          " loaded, "
          (itoa flaggedCnt)
          " flagged/unresolved, "
          (itoa totalDep)
          " dependent layer(s)."
        )
      )
    )
  )

  (princ)
)

(princ)
