;;; SDSLAYSTD.lsp — Validate drawing layer names against user-specified wildcard standards
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:laystd-normalize-patterns (rawStr defaultPat / s pos tok toks out)
  (setq s (if (= (type rawStr) 'STR) (vl-string-trim " \t\r\n" rawStr) ""))
  (if (= s "")
    (strcase defaultPat)
    (progn
      (setq toks '())
      (while (setq pos (vl-string-search "," s))
        (setq tok (vl-string-trim " \t\r\n" (substr s 1 pos)))
        (if (/= tok "")
          (setq toks (cons (strcase tok) toks))
        )
        (setq s (substr s (+ pos 2)))
      )
      (setq tok (vl-string-trim " \t\r\n" s))
      (if (/= tok "")
        (setq toks (cons (strcase tok) toks))
      )
      (if (null toks)
        (strcase defaultPat)
        (progn
          (setq out "")
          (foreach tok (reverse toks)
            (setq out (if (= out "") tok (strcat out "," tok)))
          )
          out
        )
      )
    )
  )
)

(defun sds:laystd-inc-layer (uLay counts / cell)
  (setq cell (assoc uLay counts))
  (if cell
    (subst (cons uLay (1+ (cdr cell))) cell counts)
    (cons (cons uLay 1) counts)
  )
)

(defun sds:laystd-count-entities (/ en ed etype lay counts)
  (setq counts '()
        en     (entnext)
  )
  (while en
    (setq ed (entget en))
    (if ed
      (progn
        (setq etype (cdr (assoc 0 ed)))
        (if (not (member etype '("VERTEX" "ATTRIB" "SEQEND")))
          (progn
            (setq lay (cdr (assoc 8 ed)))
            (if (= (type lay) 'STR)
              (setq counts (sds:laystd-inc-layer (strcase lay) counts))
            )
          )
        )
      )
    )
    (setq en (entnext en))
  )
  counts
)

(defun C:SDSLAYSTD (/ *error* oldCmdEcho defaultPat rawPat normPat
                      entCounts row layName flg colVal isFrozen isOff
                      totalLocal xrefSkipped okCnt badLayers cell entCnt
                      badEntTotal sortedBad item statusStr)
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSLAYSTD] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq defaultPat "0,DEFPOINTS,C-*,G-*,T-*,V-*")
  (setq rawPat (getstring T (strcat "\nAllowed layer wildcards (comma-separated) <" defaultPat ">: ")))
  (setq normPat (sds:laystd-normalize-patterns rawPat defaultPat))

  (setq entCounts   (sds:laystd-count-entities)
        totalLocal  0
        xrefSkipped 0
        okCnt       0
        badLayers   '()
        badEntTotal 0
        row         (tblnext "LAYER" T)
  )

  (while row
    (setq layName (cond ((cdr (assoc 2 row))) (T "")))
    (if (vl-string-search "|" layName)
      (setq xrefSkipped (1+ xrefSkipped))
      (if (/= layName "")
        (progn
          (setq totalLocal (1+ totalLocal))
          (if (wcmatch (strcase layName) normPat)
            (setq okCnt (1+ okCnt))
            (progn
              (setq cell        (assoc (strcase layName) entCounts)
                    entCnt      (if cell (cdr cell) 0)
                    flg         (cond ((cdr (assoc 70 row))) (T 0))
                    colVal      (cond ((cdr (assoc 62 row))) (T 7))
                    isFrozen    (= 1 (logand 1 flg))
                    isOff       (< colVal 0)
                    badEntTotal (+ badEntTotal entCnt)
                    badLayers   (cons (list layName entCnt isOff isFrozen) badLayers)
              )
            )
          )
        )
      )
    )
    (setq row (tblnext "LAYER"))
  )

  (setq sortedBad
    (vl-sort badLayers
      (function (lambda (a b) (< (strcase (car a)) (strcase (car b)))))
    )
  )

  (princ "\n========================================================")
  (princ "\n[SDSLAYSTD] Layer Naming Standards QA Audit")
  (princ "\n--------------------------------------------------------")
  (princ (strcat "\n  Allowed wildcards   : " normPat))
  (princ (strcat "\n  Local layers audited: " (itoa totalLocal)
                 " (Xref layers skipped: " (itoa xrefSkipped) ")"))
  (princ (strcat "\n  Conforming layers   : " (itoa okCnt)))
  (princ (strcat "\n  Non-conforming      : " (itoa (length sortedBad))
                 " layer(s) (" (itoa badEntTotal) " entity(ies))"))
  (if (> (length sortedBad) 0)
    (progn
      (princ "\n  Non-conforming layer listing:")
      (foreach item sortedBad
        (setq statusStr
          (cond
            ((and (nth 2 item) (nth 3 item)) "Off, Frozen")
            ((nth 3 item) "Frozen")
            ((nth 2 item) "Off")
            (T "Active")
          )
        )
        (princ (strcat "\n    - " (nth 0 item)
                       " | Entities: " (itoa (nth 1 item))
                       " | State: " statusStr))
      )
    )
    (princ "\n  Result: PASS — All local drawing layers conform to wildcard standards.")
  )
  (princ "\n========================================================")

  (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
  (sssetfirst nil nil)
  (princ)
)

(princ)
