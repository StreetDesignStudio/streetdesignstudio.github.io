;;; SDSVPULKCHK.lsp — Find unlocked Paper Space viewports across every layout tab
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:vpulk-inc-layout (layName counts / cell)
  (setq cell (assoc layName counts))
  (if cell
    (subst (cons layName (1+ (cdr cell))) cell counts)
    (cons (cons layName 1) counts)
  )
)

(defun C:SDSVPULKCHK (/ *error* oldCmdEcho curTab en ed etype layName upLay
                        vpId flg isLocked totalVp lockedCnt unlockedCnt
                        layoutCounts unlockedLog curTabSS item)
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSVPULKCHK] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq curTab       (strcase (getvar "CTAB"))
        totalVp      0
        lockedCnt    0
        unlockedCnt  0
        layoutCounts '()
        unlockedLog  '()
        curTabSS     (ssadd)
        en           (entnext)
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
                (setq totalVp      (1+ totalVp)
                      layoutCounts (sds:vpulk-inc-layout layName layoutCounts)
                      flg          (cond ((cdr (assoc 90 ed))) (T 0))
                      isLocked     (= 16384 (logand 16384 flg))
                )
                (if isLocked
                  (setq lockedCnt (1+ lockedCnt))
                  (progn
                    (setq unlockedCnt (1+ unlockedCnt))
                    (if (and (= upLay curTab) (not (ssmemb en curTabSS)))
                      (ssadd en curTabSS)
                    )
                    (setq unlockedLog
                      (cons (list layName
                                  (cond ((cdr (assoc 5 ed))) (T "?"))
                                  vpId
                                  (cond ((cdr (assoc 40 ed))) (T 0.0))
                                  (cond ((cdr (assoc 41 ed))) (T 0.0))
                                  (cond ((cdr (assoc 8 ed))) (T "0")))
                            unlockedLog
                      )
                    )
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

  (setq unlockedLog
    (vl-sort unlockedLog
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
  (princ "\n[SDSVPULKCHK] Cross-Layout Unlocked Viewport QA Audit")
  (princ "\n--------------------------------------------------------")
  (princ (strcat "\n  Layouts w/ viewports: " (itoa (length layoutCounts))))
  (princ (strcat "\n  Sheet VPs audited   : " (itoa totalVp)
                 " (Locked: " (itoa lockedCnt)
                 ", Unlocked: " (itoa unlockedCnt) ")"))
  (if (> unlockedCnt 0)
    (progn
      (princ "\n  Unlocked viewports requiring display lock:")
      (foreach item unlockedLog
        (princ (strcat "\n    - Layout [" (nth 0 item) "]"
                       " | Handle " (nth 1 item)
                       " | VP #" (itoa (nth 2 item))
                       " | Layer " (nth 5 item)
                       " | Size " (rtos (nth 3 item) 2 2) "x" (rtos (nth 4 item) 2 2)))
      )
      (if (> (sslength curTabSS) 0)
        (princ (strcat "\n  Highlighted " (itoa (sslength curTabSS))
                       " unlocked viewport(s) on active layout " curTab "."))
      )
    )
    (princ "\n  Result: PASS — 0 unlocked Paper Space viewports found across all layouts.")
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
