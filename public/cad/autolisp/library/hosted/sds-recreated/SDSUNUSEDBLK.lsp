;;; SDSUNUSEDBLK.lsp — Report unreferenced non-Xref block definitions with zero insertions
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:unusedblk-add-name (rawName lst / up)
  (if (and (= (type rawName) 'STR) (/= rawName ""))
    (progn
      (setq up (strcase rawName))
      (if (not (member up lst))
        (cons up lst)
        lst
      )
    )
    lst
  )
)

(defun sds:unusedblk-effname (en / vObj effRes)
  (setq vObj (vl-catch-all-apply 'vlax-ename->vla-object (list en)))
  (if (and (not (vl-catch-all-error-p vObj))
           (vlax-property-available-p vObj 'EffectiveName)
      )
    (progn
      (setq effRes (vl-catch-all-apply 'vla-get-EffectiveName (list vObj)))
      (if (and (not (vl-catch-all-error-p effRes)) (= (type effRes) 'STR))
        effRes
        nil
      )
    )
    nil
  )
)

(defun sds:unusedblk-expand-nested (seedUsed / used queue curName blkEnt subEnt subEd subName effName)
  (setq used  seedUsed
        queue seedUsed
  )
  (while queue
    (setq curName (car queue)
          queue   (cdr queue)
          blkEnt  (tblobjname "BLOCK" curName)
    )
    (if blkEnt
      (progn
        (setq subEnt (entnext blkEnt))
        (while subEnt
          (setq subEd (entget subEnt))
          (if (and subEd (= (cdr (assoc 0 subEd)) "INSERT"))
            (progn
              (setq subName (cdr (assoc 2 subEd)))
              (if (and (= (type subName) 'STR) (/= subName ""))
                (progn
                  (setq subName (strcase subName))
                  (if (not (member subName used))
                    (setq used  (cons subName used)
                          queue (cons subName queue)
                    )
                  )
                )
              )
              (setq effName (sds:unusedblk-effname subEnt))
              (if (and (= (type effName) 'STR) (/= effName ""))
                (progn
                  (setq effName (strcase effName))
                  (if (not (member effName used))
                    (setq used  (cons effName used)
                          queue (cons effName queue)
                    )
                  )
                )
              )
            )
          )
          (setq subEnt (entnext subEnt))
        )
      )
    )
  )
  used
)

(defun sds:unusedblk-def-entcount (bname / blkEnt subEnt cnt)
  (setq blkEnt (tblobjname "BLOCK" bname)
        cnt    0
  )
  (if blkEnt
    (progn
      (setq subEnt (entnext blkEnt))
      (while subEnt
        (setq cnt    (1+ cnt)
              subEnt (entnext subEnt)
        )
      )
    )
  )
  cnt
)

(defun C:SDSUNUSEDBLK (/ *error* oldCmdEcho en ed etype bname effName
                         insertCnt seedUsed usedList row flg
                         totalUserBlks skippedAnon skippedXref
                         usedCount unusedList sortedUnused item)
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSUNUSEDBLK] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  ;; Pass 1: collect all INSERT references across Model and all Paper Space layouts
  (setq insertCnt 0
        seedUsed  '()
        en        (entnext)
  )
  (while en
    (setq ed (entget en))
    (if ed
      (progn
        (setq etype (cdr (assoc 0 ed)))
        (if (= etype "INSERT")
          (progn
            (setq insertCnt (1+ insertCnt)
                  bname     (cdr (assoc 2 ed))
                  seedUsed  (sds:unusedblk-add-name bname seedUsed)
                  effName   (sds:unusedblk-effname en)
            )
            (if effName
              (setq seedUsed (sds:unusedblk-add-name effName seedUsed))
            )
          )
        )
      )
    )
    (setq en (entnext en))
  )

  ;; Mark nested blocks referenced inside active inserted blocks
  (setq usedList (sds:unusedblk-expand-nested seedUsed))

  ;; Pass 2: walk BLOCK symbol table skipping anonymous (*), Xrefs (bit 4), and Xref-dependent blocks
  (setq totalUserBlks 0
        skippedAnon   0
        skippedXref   0
        usedCount     0
        unusedList    '()
        row           (tblnext "BLOCK" T)
  )
  (while row
    (setq bname (cond ((cdr (assoc 2 row))) (T ""))
          flg   (cond ((cdr (assoc 70 row))) (T 0))
    )
    (cond
      ((or (= bname "") (= (substr bname 1 1) "*"))
        (setq skippedAnon (1+ skippedAnon))
      )
      ((or (/= 0 (logand 4 flg)) (/= 0 (logand 16 flg)) (vl-string-search "|" bname))
        (setq skippedXref (1+ skippedXref))
      )
      (T
        (setq totalUserBlks (1+ totalUserBlks))
        (if (member (strcase bname) usedList)
          (setq usedCount (1+ usedCount))
          (setq unusedList
            (cons (list bname (sds:unusedblk-def-entcount bname)) unusedList)
          )
        )
      )
    )
    (setq row (tblnext "BLOCK"))
  )

  (setq sortedUnused
    (vl-sort unusedList
      (function (lambda (a b) (< (strcase (car a)) (strcase (car b)))))
    )
  )

  (princ "\n========================================================")
  (princ "\n[SDSUNUSEDBLK] Unreferenced Block Definitions QA Audit")
  (princ "\n--------------------------------------------------------")
  (princ (strcat "\n  INSERTs scanned     : " (itoa insertCnt)))
  (princ (strcat "\n  User block defs     : " (itoa totalUserBlks)
                 " (Skipped: " (itoa skippedAnon) " anonymous/space, "
                 (itoa skippedXref) " Xref/dependent)"))
  (princ (strcat "\n  Referenced blocks   : " (itoa usedCount)))
  (princ (strcat "\n  Unused blocks found : " (itoa (length sortedUnused))))
  (if (> (length sortedUnused) 0)
    (progn
      (princ "\n  Unreferenced block definitions (0 insertions):")
      (foreach item sortedUnused
        (princ (strcat "\n    - " (car item) " (" (itoa (cadr item)) " sub-entities)"))
      )
    )
    (princ "\n  Result: PASS — 0 unused user block definitions found.")
  )
  (princ "\n========================================================")

  (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
  (sssetfirst nil nil)
  (princ)
)

(princ)
