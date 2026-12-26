;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSSUBPREP — Prepare clean submittal package (audit CTB, lock check, zoom extents all tabs)
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:subprp-ps-layouts (doc / acc nm lay)
  (setq acc nil)
  (vlax-for lay (vla-get-Layouts doc)
    (setq nm (vla-get-Name lay))
    (if (and (= (type nm) 'STR) (/= (strcase nm) "MODEL"))
      (setq acc (cons (list (vla-get-TabOrder lay) nm lay) acc))
    )
  )
  (vl-sort acc (function (lambda (a b) (< (car a) (car b)))))
)

(defun sds:subprp-bump-stat (stats tabKey isLocked / entry curTot curLck)
  (setq entry (assoc tabKey stats))
  (if entry
    (progn
      (setq curTot (cadr entry)
            curLck (caddr entry))
      (subst
        (list tabKey (1+ curTot) (if isLocked (1+ curLck) curLck))
        entry
        stats
      )
    )
    (cons (list tabKey 1 (if isLocked 1 0)) stats)
  )
)

(defun sds:subprp-scan-vps ( / en ed vpId tabName flags isLocked stats)
  (setq stats nil
        en (entnext))
  (while en
    (setq ed (entget en))
    (if (= (cdr (assoc 0 ed)) "VIEWPORT")
      (progn
        (setq vpId (cdr (assoc 69 ed))
              tabName (cdr (assoc 410 ed))
              flags (cdr (assoc 90 ed)))
        (if (and (numberp vpId)
                 (> vpId 1)
                 (= (type tabName) 'STR)
                 (/= (strcase tabName) "MODEL"))
          (progn
            (setq isLocked (and (numberp flags)
                                (/= (logand flags 16384) 0)))
            (setq stats (sds:subprp-bump-stat stats (strcase tabName) isLocked))
          )
        )
      )
    )
    (setq en (entnext en))
  )
  stats
)

(defun C:SDSSUBPREP ( / *error* old-ce old-tab sds-undo-doc undo-on
                        vpStats layouts item tabOrd layName lay
                        ctb ctbKey uniqueCtbs rec totVps lckVps
                        sumVps sumLck rows row ctbStatus)
  (defun *error* (msg)
    (if old-tab (setvar "CTAB" old-tab))
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSSUBPREP error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        old-tab (getvar "CTAB")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on nil
        uniqueCtbs nil
        rows nil
        sumVps 0
        sumLck 0)
  (setvar "CMDECHO" 0)

  (setq vpStats (sds:subprp-scan-vps)
        layouts (sds:subprp-ps-layouts sds-undo-doc))

  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (foreach item layouts
    (setq tabOrd (car item)
          layName (cadr item)
          lay (caddr item))
    (setvar "CTAB" layName)
    (command "_.ZOOM" "_E")
    (setq ctb (vla-get-StyleSheet lay))
    (setq ctb (if (= (type ctb) 'STR) (vl-string-trim " \t" ctb) ""))
    (if (/= ctb "")
      (progn
        (setq ctbKey (strcase ctb))
        (if (not (member ctbKey uniqueCtbs))
          (setq uniqueCtbs (cons ctbKey uniqueCtbs))
        )
      )
    )
    (setq rec (assoc (strcase layName) vpStats)
          totVps (if rec (cadr rec) 0)
          lckVps (if rec (caddr rec) 0)
          sumVps (+ sumVps totVps)
          sumLck (+ sumLck lckVps))
    (setq rows (cons (list tabOrd layName ctb lckVps totVps) rows))
  )

  (if old-tab (setvar "CTAB" old-tab))
  (if old-ce (setvar "CMDECHO" old-ce))
  (if (and undo-on sds-undo-doc)
    (progn
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-on nil)
    )
  )

  (setq rows (reverse rows)
        ctbStatus (if (> (length uniqueCtbs) 1) "INCONSISTENT CTB" "CONSISTENT CTB"))
  (princ "\n=== SDSSUBPREP: Pre-Submittal Readiness Summary ===")
  (if (null rows)
    (princ "\n  (No Paper Space layouts found)")
    (foreach row rows
      (princ (strcat "\n  Tab " (itoa (car row))
                     " | " (cadr row)
                     " | CTB: " (if (/= (caddr row) "") (caddr row) "<None>")
                     " | VPs Locked: " (itoa (nth 3 row)) "/" (itoa (nth 4 row))
                     (if (< (nth 3 row) (nth 4 row)) " [UNLOCKED]" " [OK]")))
    )
  )
  (princ (strcat "\nTotals: " (itoa (length rows)) " tab(s) zoomed | "
                 "VPs Locked: " (itoa sumLck) "/" (itoa sumVps) " | "
                 ctbStatus))
  (princ)
)

(princ)
