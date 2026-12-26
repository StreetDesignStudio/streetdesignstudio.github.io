;;; SDSCHKDUP.lsp — Audit exact duplicate overlapping LINE entities (read-only highlight)
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:chkdup-fmtcoord (v / clean)
  (setq clean (if (< (abs v) 5e-5) 0.0 (float v)))
  (rtos clean 2 4)
)

(defun sds:chkdup-ptkey (pt / x y z)
  (setq x (float (car pt))
        y (float (cadr pt))
        z (if (caddr pt) (float (caddr pt)) 0.0)
  )
  (strcat (sds:chkdup-fmtcoord x) ","
          (sds:chkdup-fmtcoord y) ","
          (sds:chkdup-fmtcoord z))
)

(defun sds:chkdup-linekey (p1 p2 / k1 k2)
  (setq k1 (sds:chkdup-ptkey p1)
        k2 (sds:chkdup-ptkey p2)
  )
  (if (<= k1 k2)
    (strcat k1 "|" k2)
    (strcat k2 "|" k1)
  )
)

(defun sds:chkdup-inc-layer (lay counts / cell)
  (setq cell (assoc lay counts))
  (if cell
    (subst (cons lay (1+ (cdr cell))) cell counts)
    (cons (cons lay 1) counts)
  )
)

(defun C:SDSCHKDUP (/ *error* oldCmdEcho curTab en ed etype tabName p1 p2
                      seqIdx items sorted prevKey uniqueGroups dupCnt outSS
                      layerCounts dupLog item shown)
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSCHKDUP] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq curTab (strcase (getvar "CTAB"))
        seqIdx 0
        items  '()
        en     (entnext)
  )

  (while en
    (setq ed (entget en))
    (if ed
      (progn
        (setq etype   (cdr (assoc 0 ed))
              tabName (strcase (cond ((cdr (assoc 410 ed))) (T "MODEL")))
        )
        (if (and (= tabName curTab) (= etype "LINE"))
          (progn
            (setq p1 (cdr (assoc 10 ed))
                  p2 (cdr (assoc 11 ed))
            )
            (if (and p1 p2)
              (progn
                (setq seqIdx (1+ seqIdx))
                (setq items
                  (cons (list (sds:chkdup-linekey p1 p2)
                              seqIdx
                              en
                              (cond ((cdr (assoc 5 ed))) (T "?"))
                              (cond ((cdr (assoc 8 ed))) (T "0"))
                              (distance p1 p2))
                        items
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

  ;; Sort by canonical geometry key, then original DB encounter order
  (setq sorted
    (vl-sort items
      (function
        (lambda (a b)
          (or (< (car a) (car b))
              (and (= (car a) (car b)) (< (cadr a) (cadr b)))
          )
        )
      )
    )
  )

  (setq prevKey      nil
        uniqueGroups 0
        dupCnt       0
        outSS        (ssadd)
        layerCounts  '()
        dupLog       '()
  )

  (foreach item sorted
    (if (and prevKey (= (car item) prevKey))
      (progn
        (setq dupCnt (1+ dupCnt))
        (if (not (ssmemb (nth 2 item) outSS))
          (ssadd (nth 2 item) outSS)
        )
        (setq layerCounts (sds:chkdup-inc-layer (nth 4 item) layerCounts))
        (setq dupLog (cons item dupLog))
      )
      (progn
        (setq prevKey      (car item)
              uniqueGroups (1+ uniqueGroups)
        )
      )
    )
  )

  (princ "\n========================================================")
  (princ (strcat "\n[SDSCHKDUP] Duplicate LINE QA Audit (Read-Only) — Space: " curTab))
  (princ "\n--------------------------------------------------------")
  (princ (strcat "\n  LINE entities scanned : " (itoa seqIdx)))
  (princ (strcat "\n  Unique geometries     : " (itoa uniqueGroups)))
  (princ (strcat "\n  Duplicate LINEs found : " (itoa dupCnt)))
  (if (> dupCnt 0)
    (progn
      (princ "\n  Duplicates by layer:")
      (foreach item (vl-sort layerCounts (function (lambda (a b) (< (car a) (car b)))))
        (princ (strcat "\n    - " (car item) ": " (itoa (cdr item))))
      )
      (princ "\n  Sample duplicate handles (read-only selection, none deleted):")
      (setq shown 0)
      (foreach item (reverse dupLog)
        (if (< shown 20)
          (progn
            (setq shown (1+ shown))
            (princ (strcat "\n    #" (itoa shown)
                           " Handle " (nth 3 item)
                           " | Layer " (nth 4 item)
                           " | Len = " (rtos (nth 5 item) 2 4)))
          )
        )
      )
      (if (> dupCnt 20)
        (princ (strcat "\n    ... and " (itoa (- dupCnt 20)) " additional duplicate LINE(s)."))
      )
    )
    (princ "\n  Result: PASS — 0 exact duplicate LINEs detected.")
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
