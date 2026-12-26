; Street Design Studio — Original AutoLISP Utility
; Utility  : SDSOFFLAY
; Spec ID  : SDS-R072
; Purpose  : Read-only audit of active-space geometry left on Layer "0" or "DEFPOINTS".
;            Traverses the drawing database sequentially via entnext, tallies per-layer
;            and per-entity-type totals, prints an audit report, and highlights all
;            matching entities using sssetfirst.
; Notes    : Plain AutoLISP only. Zero drawing modifications, zero UI dialogs,
;            and zero interactive prompts.

(defun sds:offlay-ent-layout (edata / rawTab)
  (setq rawTab (cdr (assoc 410 edata)))
  (if (and (= (type rawTab) 'STR) (> (strlen rawTab) 0))
    rawTab
    "Model"
  )
)

(defun sds:offlay-skip-entity-p (etype edata / vpId)
  (cond
    ((member etype '("VERTEX" "ATTRIB" "SEQEND")) T)
    ((= etype "VIEWPORT")
     (setq vpId (cdr (assoc 69 edata)))
     (and (= (type vpId) 'INT) (= vpId 1))
    )
    (T nil)
  )
)

(defun sds:offlay-layer-locked-p (layName / tbl flags)
  (setq tbl (tblsearch "LAYER" layName))
  (if tbl
    (progn
      (setq flags (cdr (assoc 70 tbl)))
      (and (= (type flags) 'INT) (= 4 (logand 4 flags)))
    )
    nil
  )
)

(defun sds:offlay-tally-type (tally etype layUp / existing totalCnt zeroCnt defpCnt updated)
  (setq existing (assoc etype tally))
  (if existing
    (progn
      (setq totalCnt (1+ (nth 1 existing))
            zeroCnt  (if (= layUp "0") (1+ (nth 2 existing)) (nth 2 existing))
            defpCnt  (if (= layUp "DEFPOINTS") (1+ (nth 3 existing)) (nth 3 existing))
            updated  (list etype totalCnt zeroCnt defpCnt))
      (subst updated existing tally)
    )
    (cons (list etype
                1
                (if (= layUp "0") 1 0)
                (if (= layUp "DEFPOINTS") 1 0))
          tally)
  )
)

(defun sds:offlay-entry-before-p (a b)
  (or (> (nth 1 a) (nth 1 b))
      (and (= (nth 1 a) (nth 1 b))
           (< (car a) (car b))))
)

(defun sds:offlay-insert-sorted (item sorted / out inserted cur)
  (setq out nil
        inserted nil)
  (foreach cur sorted
    (if (and (not inserted) (sds:offlay-entry-before-p item cur))
      (progn
        (setq out (cons item out))
        (setq inserted T)
      )
    )
    (setq out (cons cur out))
  )
  (if (not inserted)
    (setq out (cons item out))
  )
  (reverse out)
)

(defun sds:offlay-sort-tally (tally / sorted item)
  (setq sorted nil)
  (foreach item tally
    (setq sorted (sds:offlay-insert-sorted item sorted))
  )
  sorted
)

(defun sds:offlay-pad-right (str width / out)
  (setq out str)
  (while (< (strlen out) width)
    (setq out (strcat out " "))
  )
  out
)

(defun sds:offlay-print-summary (activeTab totalCount selectedCount cntZero cntDefp
                                 zeroLocked defpLocked sortedTally / entry etype eTotal eZero eDefp)
  (if (= totalCount 0)
    (princ (strcat "\n[SDSOFFLAY] Layout \"" activeTab
                   "\": 0 off-layer objects found (Layer \"0\" or \"DEFPOINTS\")."))
    (progn
      (princ (strcat "\n[SDSOFFLAY] Off-Layer Audit -- Layout \"" activeTab "\""))
      (princ (strcat "\n  Total off-layer objects found : " (itoa totalCount)))
      (princ "\n  By Layer:")
      (princ (strcat "\n    "
                     (sds:offlay-pad-right "Layer \"0\"" 18)
                     ": "
                     (itoa cntZero)
                     (if zeroLocked " [LOCKED]" "")))
      (princ (strcat "\n    "
                     (sds:offlay-pad-right "Layer \"DEFPOINTS\"" 18)
                     ": "
                     (itoa cntDefp)
                     (if defpLocked " [LOCKED]" "")))
      (princ "\n  By Entity Type:")
      (foreach entry sortedTally
        (setq etype  (nth 0 entry)
              eTotal (nth 1 entry)
              eZero  (nth 2 entry)
              eDefp  (nth 3 entry))
        (princ (strcat "\n    "
                       (sds:offlay-pad-right etype 18)
                       ": "
                       (itoa eTotal)
                       " (Layer \"0\": "
                       (itoa eZero)
                       ", DEFPOINTS: "
                       (itoa eDefp)
                       ")"))
      )
      (princ (strcat "\n  Active grip selection set to " (itoa selectedCount) " object(s)."))
    )
  )
  (princ)
)

(defun C:SDSOFFLAY (/ *error* oldEcho activeTab activeTabUp
                      outSS ent edata rawType etype entTab rawLay layUp
                      cntZero cntDefp totalCount selectedCount typeCounts
                      zeroLocked defpLocked)
  (setq oldEcho (getvar "CMDECHO"))

  (defun *error* (msg)
    (if (= (type oldEcho) 'INT)
      (setvar "CMDECHO" oldEcho)
    )
    (if (and (= (type msg) 'STR)
             (not (member (strcase msg)
                          '("FUNCTION CANCELLED" "QUIT / EXIT ABORT" "CONSOLE BREAK"))))
      (princ (strcat "\n[SDSOFFLAY] Error: " msg))
    )
    (princ)
  )

  (setvar "CMDECHO" 0)

  (setq activeTab (getvar "CTAB"))
  (if (not (and (= (type activeTab) 'STR) (> (strlen activeTab) 0)))
    (setq activeTab "Model")
  )
  (setq activeTabUp (strcase activeTab))

  (setq outSS         (ssadd)
        cntZero       0
        cntDefp       0
        totalCount    0
        selectedCount 0
        typeCounts    nil)

  ;; Walk top-level database entities directly via entnext
  (setq ent (entnext))
  (while ent
    (setq edata (entget ent))
    (if edata
      (progn
        (setq rawType (cdr (assoc 0 edata))
              rawLay  (cdr (assoc 8 edata)))
        (if (and (= (type rawType) 'STR) (= (type rawLay) 'STR))
          (progn
            (setq etype (strcase rawType))
            (if (not (sds:offlay-skip-entity-p etype edata))
              (progn
                (setq entTab (sds:offlay-ent-layout edata))
                (if (= (strcase entTab) activeTabUp)
                  (progn
                    (setq layUp (strcase rawLay))
                    (if (or (= layUp "0") (= layUp "DEFPOINTS"))
                      (progn
                        (if (ssadd ent outSS)
                          (setq selectedCount (1+ selectedCount))
                        )
                        (setq totalCount (1+ totalCount))
                        (if (= layUp "0")
                          (setq cntZero (1+ cntZero))
                          (setq cntDefp (1+ cntDefp))
                        )
                        (setq typeCounts (sds:offlay-tally-type typeCounts etype layUp))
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
    (setq ent (entnext ent))
  )

  ;; Restore CMDECHO before updating pickfirst selection
  (if (= (type oldEcho) 'INT)
    (setvar "CMDECHO" oldEcho)
  )

  (if (and (> totalCount 0) (> selectedCount 0))
    (sssetfirst nil outSS)
    (sssetfirst nil nil)
  )

  (setq zeroLocked (sds:offlay-layer-locked-p "0")
        defpLocked (sds:offlay-layer-locked-p "DEFPOINTS"))

  (sds:offlay-print-summary
    activeTab
    totalCount
    selectedCount
    cntZero
    cntDefp
    zeroLocked
    defpLocked
    (sds:offlay-sort-tally typeCounts)
  )

  (princ)
)

(princ)
