;;; SDSXABSCHK.lsp — Flag Xrefs using hard-coded absolute drive paths before submittal
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:xabs-classify-path (rawPath / clean prefix2)
  (setq clean (if (= (type rawPath) 'STR) (vl-string-trim " \t\r\n" rawPath) ""))
  (cond
    ((= clean "")
      (list "EMPTY" clean)
    )
    ((vl-string-search ":" clean)
      (list "ABS-DRIVE" clean)
    )
    ((and (>= (strlen clean) 2)
          (progn
            (setq prefix2 (substr clean 1 2))
            (or (= prefix2 "\\\\") (= prefix2 "//"))
          )
     )
      (list "ABS-UNC" clean)
    )
    (T
      (list "RELATIVE" clean)
    )
  )
)

(defun C:SDSXABSCHK (/ *error* oldCmdEcho row flg xname rawPath res kind cleanPath
                       totalXrefs relCnt emptyCnt driveCnt uncCnt absList sortedAbs item)
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSXABSCHK] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq totalXrefs 0
        relCnt     0
        emptyCnt   0
        driveCnt   0
        uncCnt     0
        absList    '()
        row        (tblnext "BLOCK" T)
  )

  (while row
    (setq flg (cond ((cdr (assoc 70 row))) (T 0)))
    ;; Bit 4 denotes an external reference definition in the BLOCK table
    (if (= 4 (logand 4 flg))
      (progn
        (setq totalXrefs (1+ totalXrefs)
              xname      (cond ((cdr (assoc 2 row))) (T "<unnamed>"))
              rawPath    (cond ((cdr (assoc 1 row))) (T ""))
              res        (sds:xabs-classify-path rawPath)
              kind       (car res)
              cleanPath  (cadr res)
        )
        (cond
          ((= kind "ABS-DRIVE")
            (setq driveCnt (1+ driveCnt)
                  absList  (cons (list xname "Drive Path" cleanPath) absList)
            )
          )
          ((= kind "ABS-UNC")
            (setq uncCnt  (1+ uncCnt)
                  absList (cons (list xname "UNC Network" cleanPath) absList)
            )
          )
          ((= kind "EMPTY")
            (setq emptyCnt (1+ emptyCnt))
          )
          (T
            (setq relCnt (1+ relCnt))
          )
        )
      )
    )
    (setq row (tblnext "BLOCK"))
  )

  (setq sortedAbs
    (vl-sort absList
      (function (lambda (a b) (< (strcase (car a)) (strcase (car b)))))
    )
  )

  (princ "\n========================================================")
  (princ "\n[SDSXABSCHK] Xref Absolute Path Submittal QA Audit")
  (princ "\n--------------------------------------------------------")
  (princ (strcat "\n  Total Xrefs audited : " (itoa totalXrefs)))
  (princ (strcat "\n  Relative paths      : " (itoa relCnt)
                 (if (> emptyCnt 0) (strcat " | Empty paths: " (itoa emptyCnt)) "")))
  (princ (strcat "\n  Absolute-path Xrefs : " (itoa (length sortedAbs))
                 " (Drive letter: " (itoa driveCnt)
                 ", UNC network: " (itoa uncCnt) ")"))
  (if (> (length sortedAbs) 0)
    (progn
      (princ "\n  Offending Xrefs with hard-coded absolute paths:")
      (foreach item sortedAbs
        (princ (strcat "\n    - Xref [" (nth 0 item) "]"
                       " | " (nth 1 item)
                       " | Path: " (nth 2 item)))
      )
    )
    (princ "\n  Result: PASS — 0 absolute-path Xrefs found (all paths are relative or clean).")
  )
  (princ "\n========================================================")

  (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
  (sssetfirst nil nil)
  (princ)
)

(princ)
