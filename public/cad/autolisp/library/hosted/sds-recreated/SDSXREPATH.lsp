;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSXREPATH — Convert absolute Xref paths to relative or new folder prefix via ActiveX
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:xrep-basename (path / i ch found)
  (setq i (strlen path)
        found 0)
  (while (and (> i 0) (= found 0))
    (setq ch (substr path i 1))
    (if (or (= ch "\\") (= ch "/"))
      (setq found i)
      (setq i (1- i))
    )
  )
  (if (> found 0)
    (substr path (1+ found))
    path
  )
)

(defun sds:xrep-norm-slash (s / out i len ch)
  (setq out ""
        i 1
        len (strlen s))
  (while (<= i len)
    (setq ch (substr s i 1))
    (setq out (strcat out (if (= ch "/") "\\" ch)))
    (setq i (1+ i))
  )
  out
)

(defun sds:xrep-compute-path (oldPath oldPre newPre / preLen)
  (if (and (= (type oldPath) 'STR) (> (strlen oldPath) 0))
    (cond
      ((= oldPre "*")
        (strcat newPre (sds:xrep-basename oldPath))
      )
      (T
        (setq preLen (strlen oldPre))
        (if (and (>= (strlen oldPath) preLen)
                 (= (strcase (sds:xrep-norm-slash (substr oldPath 1 preLen)))
                    (strcase (sds:xrep-norm-slash oldPre))))
          (strcat newPre (substr oldPath (1+ preLen)))
          nil
        )
      )
    )
    nil
  )
)

(defun sds:xrep-collect-xrefs (doc / blks blk out)
  (setq out nil
        blks (vla-get-Blocks doc))
  (vlax-for blk blks
    (if (= (vla-get-IsXRef blk) :vlax-true)
      (setq out (cons blk out))
    )
  )
  (reverse out)
)

(defun sds:xrep-resolved-p (xname / rec flg)
  (setq rec (tblsearch "BLOCK" xname)
        flg (if rec (cdr (assoc 70 rec)) nil))
  (and (= (type flg) 'INT) (= 32 (logand 32 flg)))
)

(defun C:SDSXREPATH ( / *error* old-ce sds-undo-doc undo-on
                        xrefs oldPre newPre blk xname oldPath newPath
                        putRes relRes updatedCnt reloadedCnt missingCnt)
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
      (princ (strcat "\nSDSXREPATH error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on nil
        updatedCnt 0
        reloadedCnt 0
        missingCnt 0)
  (setvar "CMDECHO" 0)

  (setq xrefs (sds:xrep-collect-xrefs sds-undo-doc))
  (if (null xrefs)
    (princ "\nSDSXREPATH: No Xrefs found in this drawing.")
    (progn
      (setq oldPre (getstring T "\nOld path prefix to replace (or * to strip directory): "))
      (if (or (null oldPre) (= oldPre ""))
        (princ "\nSDSXREPATH: No prefix specified; cancelled.")
        (progn
          (setq newPre (getstring T "\nNew relative path prefix (e.g. .\\XREF\\): "))
          (if (null newPre)
            (princ "\nSDSXREPATH: Cancelled.")
            (progn
              (vla-StartUndoMark sds-undo-doc)
              (setq undo-on T)
              (foreach blk xrefs
                (setq xname (vla-get-Name blk)
                      oldPath (vla-get-Path blk)
                      newPath (sds:xrep-compute-path oldPath oldPre newPre))
                (if (and (= (type newPath) 'STR) (/= newPath oldPath))
                  (progn
                    (setq putRes (vl-catch-all-apply 'vla-put-Path (list blk newPath)))
                    (if (vl-catch-all-error-p putRes)
                      (princ (strcat "\n  [ERROR] Could not update path on \"" xname "\": "
                                     (vl-catch-all-error-message putRes)))
                      (progn
                        (setq updatedCnt (1+ updatedCnt)
                              relRes (vl-catch-all-apply 'vla-Reload (list blk)))
                        (if (and (not (vl-catch-all-error-p relRes))
                                 (sds:xrep-resolved-p xname))
                          (progn
                            (setq reloadedCnt (1+ reloadedCnt))
                            (princ (strcat "\n  [RELOADED] " xname " -> " newPath))
                          )
                          (progn
                            (setq missingCnt (1+ missingCnt))
                            (princ (strcat "\n  [NOT FOUND] " xname " path set to " newPath
                                           " (source file not found; reload failed)."))
                          )
                        )
                      )
                    )
                  )
                )
              )
              (princ (strcat "\nSDSXREPATH: Updated " (itoa updatedCnt)
                             " Xref path(s) (" (itoa reloadedCnt) " reloaded, "
                             (itoa missingCnt) " not found)."))
            )
          )
        )
      )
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
