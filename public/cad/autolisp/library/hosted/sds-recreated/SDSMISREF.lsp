;;; SDSMISREF.lsp — Check drawing for missing fonts, unloaded Xrefs, and broken paths
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:misref-std-font-p (fname / up)
  (setq up (strcase fname))
  (if (member up
        '("TXT" "TXT.SHX"
          "SIMPLEX" "SIMPLEX.SHX"
          "ROMANS" "ROMANS.SHX"
          "ROMAND" "ROMAND.SHX"
          "MONOTXT" "MONOTXT.SHX"
          "ISOCP" "ISOCP.SHX"
          "ITALIC" "ITALIC.SHX"
          "COMPLEX" "COMPLEX.SHX"
          "ARIAL" "ARIAL.TTF"
          "ARIALN.TTF" "ARIALBD.TTF"
          "CALIBRI" "CALIBRI.TTF"
          "TIMES" "TIMES.TTF"
          "TAHOMA" "TAHOMA.TTF"
          "VERDANA" "VERDANA.TTF"
          "SWISS" "SWISS.TTF")
      )
    T
    nil
  )
)

(defun sds:misref-font-found-p (fname / clean hasExt)
  (if (not (= (type fname) 'STR))
    nil
    (progn
      (setq clean (vl-string-trim " \t\r\n" fname))
      (cond
        ((= clean "") nil)
        ((sds:misref-std-font-p clean) T)
        ((findfile clean) T)
        (T
          (setq hasExt (vl-string-search "." clean))
          (if (not hasExt)
            (or (findfile (strcat clean ".shx"))
                (findfile (strcat clean ".ttf"))
                (findfile (strcat clean ".otf"))
            )
            nil
          )
        )
      )
    )
  )
)

(defun sds:misref-audit-styles (/ row sname flg font bigf cleanF cleanB totalStyles missingList)
  (setq totalStyles 0
        missingList '()
        row         (tblnext "STYLE" T)
  )
  (while row
    (setq sname (cond ((cdr (assoc 2 row))) (T ""))
          flg   (cond ((cdr (assoc 70 row))) (T 0))
    )
    ;; Skip shape-file pseudo-entries (bit 1) and unnamed entries
    (if (and (/= sname "") (= 0 (logand 1 flg)))
      (progn
        (setq totalStyles (1+ totalStyles)
              font        (cond ((cdr (assoc 3 row))) (T ""))
              bigf        (cond ((cdr (assoc 4 row))) (T ""))
              cleanF      (vl-string-trim " \t\r\n" font)
              cleanB      (vl-string-trim " \t\r\n" bigf)
        )
        (cond
          ((= cleanF "")
            (setq missingList (cons (list sname "<blank>" "Blank primary font filename") missingList))
          )
          ((not (sds:misref-font-found-p cleanF))
            (setq missingList (cons (list sname cleanF "Primary font file not found") missingList))
          )
          ((and (/= cleanB "") (not (sds:misref-font-found-p cleanB)))
            (setq missingList (cons (list sname cleanB "Bigfont file not found") missingList))
          )
        )
      )
    )
    (setq row (tblnext "STYLE"))
  )
  (list totalStyles (reverse missingList))
)

(defun sds:misref-audit-xrefs (/ row bname flg rawPath cleanPath isLoaded totalXrefs badXrefs reason)
  (setq totalXrefs 0
        badXrefs   '()
        row        (tblnext "BLOCK" T)
  )
  (while row
    (setq flg (cond ((cdr (assoc 70 row))) (T 0)))
    ;; Bit 4 indicates an Xref definition in the BLOCK table
    (if (= 4 (logand 4 flg))
      (progn
        (setq totalXrefs (1+ totalXrefs)
              bname      (cond ((cdr (assoc 2 row))) (T "<unnamed>"))
              rawPath    (cond ((cdr (assoc 1 row))) (T ""))
              cleanPath  (vl-string-trim " \t\r\n" rawPath)
              isLoaded   (= 32 (logand 32 flg))
              reason     nil
        )
        (cond
          ((and (= cleanPath "") (not isLoaded))
            (setq reason "Unloaded Xref with empty path")
          )
          ((= cleanPath "")
            (setq reason "Empty/broken Xref path (DXF 1 blank)")
          )
          ((not isLoaded)
            (setq reason "Xref unloaded or unresolved (DXF 70 bit 32 unset)")
          )
        )
        (if reason
          (setq badXrefs (cons (list bname (if (= cleanPath "") "<empty>" cleanPath) reason) badXrefs))
        )
      )
    )
    (setq row (tblnext "BLOCK"))
  )
  (list totalXrefs (reverse badXrefs))
)

(defun C:SDSMISREF (/ *error* oldCmdEcho styleRes totalStyles badStyles
                      xrefRes totalXrefs badXrefs nBadStyles nBadXrefs item)
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSMISREF] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq styleRes    (sds:misref-audit-styles)
        totalStyles (car styleRes)
        badStyles   (cadr styleRes)
        nBadStyles  (length badStyles)
        xrefRes     (sds:misref-audit-xrefs)
        totalXrefs  (car xrefRes)
        badXrefs    (cadr xrefRes)
        nBadXrefs   (length badXrefs)
  )

  (princ "\n========================================================")
  (princ "\n[SDSMISREF] Missing Fonts & Xref Health QA Audit")
  (princ "\n--------------------------------------------------------")
  (princ (strcat "\n  Text styles audited  : " (itoa totalStyles)))
  (princ (strcat "\n  Missing-font styles  : " (itoa nBadStyles)))
  (if (> nBadStyles 0)
    (foreach item badStyles
      (princ (strcat "\n    - Style [" (nth 0 item) "] | Font: " (nth 1 item) " | " (nth 2 item)))
    )
  )
  (princ "\n--------------------------------------------------------")
  (princ (strcat "\n  Xref defs audited    : " (itoa totalXrefs)))
  (princ (strcat "\n  Unloaded/broken Xrefs: " (itoa nBadXrefs)))
  (if (> nBadXrefs 0)
    (foreach item badXrefs
      (princ (strcat "\n    - Xref [" (nth 0 item) "] | Path: " (nth 1 item) " | " (nth 2 item)))
    )
  )
  (princ "\n--------------------------------------------------------")
  (if (and (= nBadStyles 0) (= nBadXrefs 0))
    (princ "\n  Result: PASS — All text style fonts and Xrefs are healthy.")
    (princ (strcat "\n  Result: REVIEW REQUIRED — "
                   (itoa (+ nBadStyles nBadXrefs))
                   " reference issue(s) flagged."))
  )
  (princ "\n========================================================")

  (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
  (sssetfirst nil nil)
  (princ)
)

(princ)
