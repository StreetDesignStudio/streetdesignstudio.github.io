;;; SDSCHKOVR.lsp — Find entities carrying hard-coded non-ByLayer color or linetype overrides
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:chkovr-inc-key (k counts / cell)
  (setq cell (assoc k counts))
  (if cell
    (subst (cons k (1+ (cdr cell))) cell counts)
    (cons (cons k 1) counts)
  )
)

(defun sds:chkovr-inspect (ed / c62 c420 lt6 hasAci hasTrue hasLt tags)
  (setq c62     (assoc 62 ed)
        c420    (assoc 420 ed)
        lt6     (assoc 6 ed)
        hasAci  (and c62 (not (member (cdr c62) '(0 256))))
        hasTrue (if c420 T nil)
        hasLt   (and lt6
                     (= (type (cdr lt6)) 'STR)
                     (not (member (strcase (cdr lt6)) '("BYLAYER" "BYBLOCK")))
                )
        tags    '()
  )
  (if hasAci
    (setq tags (cons (strcat "ACI=" (itoa (cdr c62))) tags))
  )
  (if hasTrue
    (setq tags (cons (strcat "RGB=" (itoa (cdr c420))) tags))
  )
  (if hasLt
    (setq tags (cons (strcat "LT=" (cdr lt6)) tags))
  )
  (list hasAci hasTrue hasLt (reverse tags))
)

(defun sds:chkovr-join (lst / out item)
  (setq out "")
  (foreach item lst
    (setq out (if (= out "") item (strcat out ", " item)))
  )
  out
)

(defun C:SDSCHKOVR (/ *error* oldCmdEcho curTab en ed etype tabName
                      chk hasAci hasTrue hasLt tags outSS scannedCnt
                      aciCnt trueCnt ltCnt typeCounts detailLog item shown)
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSCHKOVR] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq curTab     (strcase (getvar "CTAB"))
        outSS      (ssadd)
        scannedCnt 0
        aciCnt     0
        trueCnt    0
        ltCnt      0
        typeCounts '()
        detailLog  '()
        en         (entnext)
  )

  (while en
    (setq ed (entget en))
    (if ed
      (progn
        (setq etype   (cdr (assoc 0 ed))
              tabName (strcase (cond ((cdr (assoc 410 ed))) (T "MODEL")))
        )
        (if (and (= tabName curTab)
                 (not (member etype '("VERTEX" "ATTRIB" "SEQEND")))
                 (not (and (= etype "VIEWPORT")
                           (<= (cond ((cdr (assoc 69 ed))) (T 0)) 1)
                      )
                 )
            )
          (progn
            (setq scannedCnt (1+ scannedCnt)
                  chk        (sds:chkovr-inspect ed)
                  hasAci     (nth 0 chk)
                  hasTrue    (nth 1 chk)
                  hasLt      (nth 2 chk)
                  tags       (nth 3 chk)
            )
            (if (or hasAci hasTrue hasLt)
              (progn
                (if (not (ssmemb en outSS))
                  (ssadd en outSS)
                )
                (if hasAci  (setq aciCnt  (1+ aciCnt)))
                (if hasTrue (setq trueCnt (1+ trueCnt)))
                (if hasLt   (setq ltCnt   (1+ ltCnt)))
                (setq typeCounts (sds:chkovr-inc-key etype typeCounts))
                (setq detailLog
                  (cons (list (cond ((cdr (assoc 5 ed))) (T "?"))
                              etype
                              (cond ((cdr (assoc 8 ed))) (T "0"))
                              (sds:chkovr-join tags))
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
  (princ (strcat "\n[SDSCHKOVR] Non-ByLayer Property Override QA — Space: " curTab))
  (princ "\n--------------------------------------------------------")
  (princ (strcat "\n  Entities audited    : " (itoa scannedCnt)))
  (princ (strcat "\n  Entities w/ override: " (itoa (sslength outSS))))
  (princ (strcat "\n  Override breakdown  : ACI Color: " (itoa aciCnt)
                 ", TrueColor: " (itoa trueCnt)
                 ", Linetype: " (itoa ltCnt)))
  (if (> (sslength outSS) 0)
    (progn
      (princ "\n  By entity type:")
      (foreach item (vl-sort typeCounts (function (lambda (a b) (< (car a) (car b)))))
        (princ (strcat "\n    - " (car item) ": " (itoa (cdr item))))
      )
      (princ "\n  Sample flagged entities:")
      (setq shown 0)
      (foreach item (reverse detailLog)
        (if (< shown 20)
          (progn
            (setq shown (1+ shown))
            (princ (strcat "\n    #" (itoa shown)
                           " Handle " (nth 0 item)
                           " | " (nth 1 item)
                           " | Layer " (nth 2 item)
                           " | [" (nth 3 item) "]"))
          )
        )
      )
      (if (> (length detailLog) 20)
        (princ (strcat "\n    ... and " (itoa (- (length detailLog) 20)) " additional entity(ies)."))
      )
    )
    (princ "\n  Result: PASS — 0 hard-coded color or linetype overrides found (100% ByLayer).")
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
