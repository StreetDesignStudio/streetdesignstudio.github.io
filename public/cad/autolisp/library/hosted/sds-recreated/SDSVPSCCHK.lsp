;;; SDSVPSCCHK.lsp — Audit Paper Space viewports for non-standard unrounded scales
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:vpsc-std-scales ()
  '(1.0 5.0 10.0 20.0 30.0 40.0 50.0 60.0 100.0 200.0 400.0 500.0 1000.0)
)

(defun sds:vpsc-match-scale (ratio stdList tol / bestS bestDiff s diff matched)
  (setq bestS    nil
        bestDiff nil
        matched  nil
  )
  (foreach s stdList
    (setq diff (abs (- ratio s)))
    (if (or (null bestDiff) (< diff bestDiff))
      (setq bestDiff diff
            bestS    s
      )
    )
    (if (<= diff tol)
      (setq matched s)
    )
  )
  (list matched bestS bestDiff)
)

(defun C:SDSVPSCCHK (/ *error* oldCmdEcho curTab stdScales scaleTol en ed etype
                       layName upLay vpId paperH viewH ratio chk matched nearest
                       totalVp stdCnt nonStdCnt degenCnt nonStdLog curTabSS item)
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSVPSCCHK] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq curTab    (strcase (getvar "CTAB"))
        stdScales (sds:vpsc-std-scales)
        scaleTol  1e-2
        totalVp   0
        stdCnt    0
        nonStdCnt 0
        degenCnt  0
        nonStdLog '()
        curTabSS  (ssadd)
        en        (entnext)
  )

  (while en
    (setq ed (entget en))
    (if ed
      (progn
        (setq etype (cdr (assoc 0 ed)))
        (if (= etype "VIEWPORT")
          (progn
            (setq layName (cond ((cdr (assoc 410 ed))) (T "Model"))
                  upLay   (strcase layName)
                  vpId    (cond ((cdr (assoc 69 ed))) (T 0))
            )
            ;; Skip Model Space and overall Paper Space viewport #1
            (if (and (/= upLay "MODEL") (> vpId 1))
              (progn
                (setq paperH (cdr (assoc 41 ed))
                      viewH  (cdr (assoc 45 ed))
                )
                (if (and (numberp paperH) (> paperH 1e-9)
                         (numberp viewH)  (> viewH 1e-9)
                    )
                  (progn
                    (setq totalVp (1+ totalVp)
                          ratio   (/ (float viewH) (float paperH))
                          chk     (sds:vpsc-match-scale ratio stdScales scaleTol)
                          matched (nth 0 chk)
                          nearest (nth 1 chk)
                    )
                    (if matched
                      (setq stdCnt (1+ stdCnt))
                      (progn
                        (setq nonStdCnt (1+ nonStdCnt))
                        (if (and (= upLay curTab) (not (ssmemb en curTabSS)))
                          (ssadd en curTabSS)
                        )
                        (setq nonStdLog
                          (cons (list layName
                                      (cond ((cdr (assoc 5 ed))) (T "?"))
                                      vpId
                                      ratio
                                      nearest)
                                nonStdLog
                          )
                        )
                      )
                    )
                  )
                  (setq degenCnt (1+ degenCnt))
                )
              )
            )
          )
        )
      )
    )
    (setq en (entnext en))
  )

  (setq nonStdLog
    (vl-sort nonStdLog
      (function
        (lambda (a b)
          (or (< (strcase (car a)) (strcase (car b)))
              (and (= (strcase (car a)) (strcase (car b)))
                   (< (caddr a) (caddr b))
              )
          )
        )
      )
    )
  )

  (princ "\n========================================================")
  (princ "\n[SDSVPSCCHK] Cross-Layout Viewport Standard Scale QA Audit")
  (princ "\n--------------------------------------------------------")
  (princ "\n  Standard 1:R scales : 1, 5, 10, 20, 30, 40, 50, 60, 100, 200, 400, 500, 1000")
  (princ (strcat "\n  Sheet VPs audited   : " (itoa totalVp)
                 " (Standard: " (itoa stdCnt)
                 ", Non-standard: " (itoa nonStdCnt)
                 (if (> degenCnt 0) (strcat ", Degenerate skipped: " (itoa degenCnt)) "")
                 ")"))
  (if (> nonStdCnt 0)
    (progn
      (princ "\n  Non-standard viewport scales:")
      (foreach item nonStdLog
        (princ (strcat "\n    - Layout [" (nth 0 item) "]"
                       " | Handle " (nth 1 item)
                       " | VP #" (itoa (nth 2 item))
                       " | Scale 1:" (rtos (nth 3 item) 2 4)
                       " (nearest standard 1:" (rtos (nth 4 item) 2 0) ")"))
      )
      (if (> (sslength curTabSS) 0)
        (princ (strcat "\n  Highlighted " (itoa (sslength curTabSS))
                       " non-standard viewport(s) on active layout " curTab "."))
      )
    )
    (princ "\n  Result: PASS — All audited Paper Space viewports use standard scales.")
  )
  (princ "\n========================================================")

  (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
  (if (> (sslength curTabSS) 0)
    (sssetfirst nil curTabSS)
    (sssetfirst nil nil)
  )
  (princ)
)

(princ)
