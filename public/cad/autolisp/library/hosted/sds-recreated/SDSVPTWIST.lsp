;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSVPTWIST — Rotate Paper Space viewport view twist angle cleanly via ActiveX
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:vptw-layer-locked-p (layName / rec flg)
  (setq rec (tblsearch "LAYER" layName))
  (if rec
    (progn
      (setq flg (cdr (assoc 70 rec)))
      (and flg (= 4 (logand flg 4)))
    )
    nil
  )
)

(defun sds:vptw-restore-state (vpObj wasOn wasLocked)
  (if vpObj
    (progn
      (if wasLocked
        (vl-catch-all-apply 'vla-put-DisplayLocked (list vpObj wasLocked))
      )
      (if wasOn
        (vl-catch-all-apply 'vla-put-ViewportOn (list vpObj wasOn))
      )
    )
  )
)

(defun C:SDSVPTWIST ( / *error* old-ce sds-undo-doc undo-on
                        sel ent ed entType vpId layName rawDeg deg rad
                        vpObj wasLocked wasOn origCtr res)
  (defun *error* (msg)
    (sds:vptw-restore-state vpObj wasOn wasLocked)
    (setq vpObj nil wasOn nil wasLocked nil)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSVPTWIST error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on nil
        vpObj nil
        wasLocked nil
        wasOn nil)
  (setvar "CMDECHO" 0)
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (setq sel (entsel "\nSelect Paper Space viewport: "))
  (if (null sel)
    (princ "\nSDSVPTWIST: No entity selected.")
    (progn
      (setq ent (car sel)
            ed (entget ent)
            entType (if (assoc 0 ed) (strcase (cdr (assoc 0 ed))) "")
            vpId (cdr (assoc 69 ed))
            layName (if (assoc 8 ed) (cdr (assoc 8 ed)) ""))
      (cond
        ((/= entType "VIEWPORT")
          (princ "\nSDSVPTWIST: Selected object is not a VIEWPORT.")
        )
        ((= vpId 1)
          (princ "\nSDSVPTWIST: Cannot rotate the overall Paper Space viewport.")
        )
        ((sds:vptw-layer-locked-p layName)
          (princ (strcat "\nSDSVPTWIST: Viewport layer \"" layName "\" is locked."))
        )
        (T
          (setq rawDeg (getreal "\nEnter view twist angle in degrees <0.0>: "))
          (setq deg (if (null rawDeg) 0.0 (float rawDeg))
                rad (* deg (/ pi 180.0))
                vpObj (vlax-ename->vla-object ent)
                wasLocked (vla-get-DisplayLocked vpObj)
                wasOn (vla-get-ViewportOn vpObj)
                origCtr (vla-get-Center vpObj))
          (if (= wasLocked :vlax-true)
            (vla-put-DisplayLocked vpObj :vlax-false)
          )
          (if (= wasOn :vlax-false)
            (vla-put-ViewportOn vpObj :vlax-true)
          )
          (setq res (vl-catch-all-apply 'vla-put-TwistAngle (list vpObj rad)))
          (vl-catch-all-apply 'vla-put-Center (list vpObj origCtr))
          (sds:vptw-restore-state vpObj wasOn wasLocked)
          (setq vpObj nil wasOn nil wasLocked nil)
          (if (not (vl-catch-all-error-p res))
            (princ (strcat "\nSDSVPTWIST: Viewport twist set to " (rtos deg 2 2) " deg."))
            (princ (strcat "\nSDSVPTWIST: Unable to modify viewport twist (" (vl-catch-all-error-message res) ")."))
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
