;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSXATTACH — Convert matching Overlay Xrefs to Attachment via ActiveX Detach + AttachExternalReference
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:xatt-layer-locked-p (layName / tbl flg)
  (setq tbl (if (= (type layName) 'STR) (tblsearch "LAYER" layName) nil))
  (if tbl
    (progn
      (setq flg (cdr (assoc 70 tbl)))
      (and (= (type flg) 'INT) (= 4 (logand 4 flg)))
    )
    nil
  )
)

(defun sds:xatt-basename (p / i ch found)
  (setq i (strlen p) found 0)
  (while (and (> i 0) (= found 0))
    (setq ch (substr p i 1))
    (if (or (= ch "\\") (= ch "/"))
      (setq found i)
      (setq i (1- i))
    )
  )
  (if (> found 0) (substr p (1+ found)) p)
)

(defun sds:xatt-resolve-file (rawPath / hit dwgPref)
  (if (and (= (type rawPath) 'STR) (> (strlen rawPath) 0))
    (cond
      ((setq hit (findfile rawPath)) hit)
      ((and (= (type (setq dwgPref (getvar "DWGPREFIX"))) 'STR)
            (setq hit (findfile (strcat dwgPref rawPath))))
        hit
      )
      ((setq hit (findfile (sds:xatt-basename rawPath))) hit)
      (T nil)
    )
    nil
  )
)

(defun sds:xatt-collect-overlays (pat / rec flg xname res patUp)
  (setq patUp (strcase pat)
        rec (tblnext "BLOCK" T)
        res nil)
  (while rec
    (setq flg (cdr (assoc 70 rec)))
    (if (and (= (type flg) 'INT)
             (= 4 (logand 4 flg))
             (= 8 (logand 8 flg)))
      (progn
        (setq xname (cdr (assoc 2 rec)))
        (if (and (= (type xname) 'STR)
                 (wcmatch (strcase xname) patUp))
          (setq res (cons xname res))
        )
      )
    )
    (setq rec (tblnext "BLOCK"))
  )
  (reverse res)
)

(defun sds:xatt-collect-inserts (xname / uName en ed lay sp pt sx sy sz rot locked out)
  (setq uName (strcase xname)
        en (entnext)
        locked nil
        out nil)
  (while en
    (setq ed (entget en))
    (if (and (= (cdr (assoc 0 ed)) "INSERT")
             (= (strcase (if (assoc 2 ed) (cdr (assoc 2 ed)) "")) uName))
      (progn
        (setq lay (if (assoc 8 ed) (cdr (assoc 8 ed)) "0")
              sp  (if (assoc 410 ed) (cdr (assoc 410 ed)) "Model")
              pt  (if (assoc 10 ed) (cdr (assoc 10 ed)) '(0.0 0.0 0.0))
              sx  (if (assoc 41 ed) (float (cdr (assoc 41 ed))) 1.0)
              sy  (if (assoc 42 ed) (float (cdr (assoc 42 ed))) 1.0)
              sz  (if (assoc 43 ed) (float (cdr (assoc 43 ed))) 1.0)
              rot (if (assoc 50 ed) (float (cdr (assoc 50 ed))) 0.0))
        (if (sds:xatt-layer-locked-p lay)
          (setq locked T)
          (setq out (cons (list sp lay pt sx sy sz rot) out))
        )
      )
    )
    (setq en (entnext en))
  )
  (cons locked (reverse out))
)

(defun sds:xatt-owner-block (doc spaceName / layouts lay found)
  (if (= (strcase spaceName) "MODEL")
    (vla-get-ModelSpace doc)
    (progn
      (setq layouts (vla-get-Layouts doc) found nil)
      (vlax-for lay layouts
        (if (and (null found) (= (strcase (vla-get-Name lay)) (strcase spaceName)))
          (setq found (vla-get-Block lay))
        )
      )
      (if found found (vla-get-ModelSpace doc))
    )
  )
)

(defun sds:xatt-reattach-one (doc xname savedPath resolvedPath insList
                              / blks blkObj detRes firstRec owner insObj newBlk
                                extra pt3 extraObj)
  (setq blks (vla-get-Blocks doc)
        blkObj (vla-Item blks xname))
  (setq detRes (vl-catch-all-apply 'vla-Detach (list blkObj)))
  (if (vl-catch-all-error-p detRes)
    (list nil (vl-catch-all-error-message detRes))
    (progn
      (setq firstRec (if insList (car insList) (list "Model" "0" '(0.0 0.0 0.0) 1.0 1.0 1.0 0.0))
            owner (sds:xatt-owner-block doc (nth 0 firstRec))
            pt3 (vlax-3d-point (nth 2 firstRec))
            insObj (vl-catch-all-apply 'vla-AttachExternalReference
                     (list owner resolvedPath xname pt3
                           (nth 3 firstRec) (nth 4 firstRec) (nth 5 firstRec)
                           (nth 6 firstRec) :vlax-false)))
      (if (vl-catch-all-error-p insObj)
        (list nil (vl-catch-all-error-message insObj))
        (progn
          (if (and (= (type insObj) 'VLA-OBJECT) insList)
            (vl-catch-all-apply 'vla-put-Layer (list insObj (nth 1 firstRec)))
          )
          (if (and (= (type insObj) 'VLA-OBJECT) (null insList))
            (vl-catch-all-apply 'vla-Delete (list insObj))
          )
          (if (and insList (cdr insList))
            (foreach extra (cdr insList)
              (setq owner (sds:xatt-owner-block doc (nth 0 extra))
                    extraObj (vl-catch-all-apply 'vla-InsertBlock
                               (list owner (vlax-3d-point (nth 2 extra)) xname
                                     (nth 3 extra) (nth 4 extra) (nth 5 extra) (nth 6 extra))))
              (if (and (not (vl-catch-all-error-p extraObj)) (= (type extraObj) 'VLA-OBJECT))
                (vl-catch-all-apply 'vla-put-Layer (list extraObj (nth 1 extra)))
              )
            )
          )
          (if (and (= (type savedPath) 'STR) (/= savedPath "") (/= savedPath resolvedPath))
            (progn
              (setq newBlk (vl-catch-all-apply 'vla-Item (list blks xname)))
              (if (and (not (vl-catch-all-error-p newBlk)) (= (type newBlk) 'VLA-OBJECT))
                (vl-catch-all-apply 'vla-put-Path (list newBlk savedPath))
              )
            )
          )
          (list T nil)
        )
      )
    )
  )
)

(defun C:SDSXATTACH ( / *error* old-ce sds-undo-doc undo-on
                        pat xrefs xname blkObj savedPath resolved insInfo
                        convRes cnt missingCnt lockedCnt)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSXATTACH error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on nil
        cnt 0
        missingCnt 0
        lockedCnt 0)
  (setvar "CMDECHO" 0)

  (setq pat (getstring T "\nXref name wildcard pattern <*>: "))
  (if (or (null pat) (= pat ""))
    (setq pat "*")
  )

  (setq xrefs (sds:xatt-collect-overlays pat))
  (if (null xrefs)
    (princ (strcat "\nSDSXATTACH: 0 Overlay Xrefs matched \"" pat "\"."))
    (progn
      (vla-StartUndoMark sds-undo-doc)
      (setq undo-on T)
      (foreach xname xrefs
        (setq blkObj (vla-Item (vla-get-Blocks sds-undo-doc) xname)
              savedPath (vla-get-Path blkObj)
              resolved (sds:xatt-resolve-file savedPath)
              insInfo (sds:xatt-collect-inserts xname))
        (cond
          ((null resolved)
            (setq missingCnt (1+ missingCnt))
            (princ (strcat "\n  [NOT FOUND] Skipped \"" xname
                           "\" (source file not found: " savedPath ")."))
          )
          ((car insInfo)
            (setq lockedCnt (1+ lockedCnt))
            (princ (strcat "\n  [LOCKED] Skipped \"" xname
                           "\" (insert resides on a locked layer)."))
          )
          (T
            (setq convRes (sds:xatt-reattach-one sds-undo-doc xname savedPath resolved (cdr insInfo)))
            (if (car convRes)
              (setq cnt (1+ cnt))
              (princ (strcat "\n  [ERROR] Failed converting \"" xname "\": " (cadr convRes)))
            )
          )
        )
      )
      (princ (strcat "\nSDSXATTACH: Converted " (itoa cnt)
                     " Overlay Xref(s) to Attachment"
                     (if (> missingCnt 0) (strcat " (" (itoa missingCnt) " not found)") "")
                     (if (> lockedCnt 0) (strcat " (" (itoa lockedCnt) " locked)") "")
                     "."))
    )
  )

  (if old-ce (setvar "CMDECHO" old-ce))
  (if (and undo-on sds-undo-doc)
    (progn
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-on nil)
    )
  )
  (princ)
)

(princ)
