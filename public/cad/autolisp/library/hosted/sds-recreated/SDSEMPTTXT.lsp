;;; SDSEMPTTXT.lsp — Find blank or whitespace-only TEXT and MTEXT entities
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:empttxt-rawtext (ed / parts item)
  (setq parts '())
  (foreach item ed
    (if (= (car item) 3)
      (setq parts (cons (cdr item) parts))
    )
  )
  (if (assoc 1 ed)
    (setq parts (cons (cdr (assoc 1 ed)) parts))
  )
  (if parts
    (apply 'strcat (reverse parts))
    ""
  )
)

(defun C:SDSEMPTTXT (/ *error* oldCmdEcho curTab en ed etype tabName
                       rawStr trimmed outSS scanText scanMtext
                       hitText hitMtext emptyCnt wsCnt detailLog
                       p10 item shown)
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSEMPTTXT] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq curTab    (strcase (getvar "CTAB"))
        outSS     (ssadd)
        scanText  0
        scanMtext 0
        hitText   0
        hitMtext  0
        emptyCnt  0
        wsCnt     0
        detailLog '()
        en        (entnext)
  )

  (while en
    (setq ed (entget en))
    (if ed
      (progn
        (setq etype   (cdr (assoc 0 ed))
              tabName (strcase (cond ((cdr (assoc 410 ed))) (T "MODEL")))
        )
        (if (and (= tabName curTab)
                 (or (= etype "TEXT") (= etype "MTEXT"))
            )
          (progn
            (if (= etype "TEXT")
              (setq scanText (1+ scanText))
              (setq scanMtext (1+ scanMtext))
            )
            (setq rawStr  (sds:empttxt-rawtext ed)
                  trimmed (if (= (type rawStr) 'STR)
                            (vl-string-trim " \t\r\n" rawStr)
                            ""
                          )
            )
            (if (= trimmed "")
              (progn
                (if (not (ssmemb en outSS))
                  (ssadd en outSS)
                )
                (if (= etype "TEXT")
                  (setq hitText (1+ hitText))
                  (setq hitMtext (1+ hitMtext))
                )
                (if (= (strlen rawStr) 0)
                  (setq emptyCnt (1+ emptyCnt))
                  (setq wsCnt (1+ wsCnt))
                )
                (setq p10 (cdr (assoc 10 ed)))
                (setq detailLog
                  (cons (list (cond ((cdr (assoc 5 ed))) (T "?"))
                              etype
                              (cond ((cdr (assoc 8 ed))) (T "0"))
                              (if (= (strlen rawStr) 0) "Empty" (strcat "Whitespace (" (itoa (strlen rawStr)) " chars)"))
                              (if (and (listp p10) (>= (length p10) 2))
                                (strcat "(" (rtos (car p10) 2 2) ", " (rtos (cadr p10) 2 2) ")")
                                "(?, ?)"
                              ))
                        detailLog
                  )
                )
              )
            )
          )
        )
      )
    )
    (setq en (entnext en))
  )

  (princ "\n========================================================")
  (princ (strcat "\n[SDSEMPTTXT] Blank / Whitespace-Only Text QA — Space: " curTab))
  (princ "\n--------------------------------------------------------")
  (princ (strcat "\n  Labels scanned      : " (itoa (+ scanText scanMtext))
                 " (TEXT: " (itoa scanText) ", MTEXT: " (itoa scanMtext) ")"))
  (princ (strcat "\n  Blank text entities : " (itoa (sslength outSS))
                 " (TEXT: " (itoa hitText) ", MTEXT: " (itoa hitMtext) ")"))
  (if (> (sslength outSS) 0)
    (progn
      (princ (strcat "\n  Classification      : Empty string: " (itoa emptyCnt)
                     ", Whitespace-only: " (itoa wsCnt)))
      (princ "\n  Flagged entity details:")
      (setq shown 0)
      (foreach item (reverse detailLog)
        (if (< shown 20)
          (progn
            (setq shown (1+ shown))
            (princ (strcat "\n    #" (itoa shown)
                           " Handle " (nth 0 item)
                           " | " (nth 1 item)
                           " | Layer " (nth 2 item)
                           " | " (nth 3 item)
                           " @ " (nth 4 item)))
          )
        )
      )
      (if (> (length detailLog) 20)
        (princ (strcat "\n    ... and " (itoa (- (length detailLog) 20)) " more blank label(s)."))
      )
    )
    (princ "\n  Result: PASS — 0 blank or whitespace-only text entities found.")
  )
  (princ "\n========================================================")

  (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
  (if (> (sslength outSS) 0)
    (sssetfirst nil outSS)
    (sssetfirst nil nil)
  )
  (princ)
)

(princ)
