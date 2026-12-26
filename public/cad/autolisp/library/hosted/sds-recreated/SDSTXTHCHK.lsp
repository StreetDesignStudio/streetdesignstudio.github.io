;;; SDSTXTHCHK.lsp — Check annotation text height against minimum readable plotted size
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:txth-preview (ed / raw clean)
  (setq raw (cdr (assoc 1 ed)))
  (if (= (type raw) 'STR)
    (progn
      (setq clean (vl-string-trim " \t\r\n" raw))
      (if (> (strlen clean) 24)
        (strcat (substr clean 1 21) "...")
        clean
      )
    )
    ""
  )
)

(defun C:SDSTXTHCHK (/ *error* oldCmdEcho rawMin minH curTab en ed etype tabName
                       h outSS scanText scanMtext hitText hitMtext
                       smallestH detailLog item shown)
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSTXTHCHK] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq rawMin (getreal "\nMinimum allowed text height > 0 <1.6>: "))
  (setq minH (if (null rawMin) 1.6 (float rawMin)))

  (if (<= minH 0.0)
    (progn
      (princ "\n[SDSTXTHCHK] Rejected: minimum text height threshold must be greater than 0.")
      (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
      (sssetfirst nil nil)
    )
    (progn
      (setq curTab    (strcase (getvar "CTAB"))
            outSS     (ssadd)
            scanText  0
            scanMtext 0
            hitText   0
            hitMtext  0
            smallestH nil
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
                (setq h (cdr (assoc 40 ed)))
                (if (and (numberp h) (< (float h) (- minH 1e-6)))
                  (progn
                    (if (not (ssmemb en outSS))
                      (ssadd en outSS)
                    )
                    (if (= etype "TEXT")
                      (setq hitText (1+ hitText))
                      (setq hitMtext (1+ hitMtext))
                    )
                    (if (or (null smallestH) (< (float h) smallestH))
                      (setq smallestH (float h))
                    )
                    (setq detailLog
                      (cons (list (cond ((cdr (assoc 5 ed))) (T "?"))
                                  etype
                                  (cond ((cdr (assoc 8 ed))) (T "0"))
                                  (float h)
                                  (sds:txth-preview ed))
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
      (princ (strcat "\n[SDSTXTHCHK] Minimum Text Height QA Audit — Space: " curTab))
      (princ "\n--------------------------------------------------------")
      (princ (strcat "\n  Min allowed height  : " (rtos minH 2 4)))
      (princ (strcat "\n  Labels audited      : " (itoa (+ scanText scanMtext))
                     " (TEXT: " (itoa scanText) ", MTEXT: " (itoa scanMtext) ")"))
      (princ (strcat "\n  Undersized labels   : " (itoa (sslength outSS))
                     " (TEXT: " (itoa hitText) ", MTEXT: " (itoa hitMtext) ")"))
      (if (> (sslength outSS) 0)
        (progn
          (princ (strcat "\n  Smallest height     : " (rtos smallestH 2 4)))
          (princ "\n  Undersized annotation details:")
          (setq shown 0)
          (foreach item (reverse detailLog)
            (if (< shown 20)
              (progn
                (setq shown (1+ shown))
                (princ (strcat "\n    #" (itoa shown)
                               " Handle " (nth 0 item)
                               " | " (nth 1 item)
                               " | Layer " (nth 2 item)
                               " | H = " (rtos (nth 3 item) 2 4)
                               " | \"" (nth 4 item) "\""))
              )
            )
          )
          (if (> (length detailLog) 20)
            (princ (strcat "\n    ... and " (itoa (- (length detailLog) 20)) " more undersized label(s)."))
          )
        )
        (princ "\n  Result: PASS — All text annotations meet minimum readable height.")
      )
      (princ "\n========================================================")

      (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
      (if (> (sslength outSS) 0)
        (sssetfirst nil outSS)
        (sssetfirst nil nil)
      )
    )
  )
  (princ)
)

(princ)
