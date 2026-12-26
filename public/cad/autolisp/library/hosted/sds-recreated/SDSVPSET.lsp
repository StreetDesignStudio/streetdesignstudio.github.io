;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSVPSET — Set exact standard engineering viewport scale (1:N ratio) via ActiveX
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:vpset-locked-p (layName / tbl bits)
  (setq tbl (tblsearch "LAYER" layName))
  (if tbl
    (progn
      (setq bits (cdr (assoc 70 tbl)))
      (and bits (= 4 (logand bits 4)))
    )
    nil
  )
)

(defun sds:vpset-std-enum (scaleN / pair hit)
  (setq hit nil)
  (foreach pair '((1.0 . 2) (2.0 . 3) (4.0 . 4) (8.0 . 5) (10.0 . 6)
                  (16.0 . 7) (20.0 . 8) (30.0 . 9) (40.0 . 10)
                  (50.0 . 11) (100.0 . 12))
    (if (and (null hit) (< (abs (- (float scaleN) (car pair))) 1e-6))
      (setq hit (cdr pair))
    )
  )
  hit
)

(defun sds:vpset-restore-state (vpObj wasOn wasLocked)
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

(defun C:SDSVPSET ( / *error* old-ce sds-undo-doc undo-on
                      pick ent ed kind vpId lay rawN scaleN stdEnum
                      vpObj wasLocked wasOn origCtr res)
  (defun *error* (msg)
    (sds:vpset-restore-state vpObj wasOn wasLocked)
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
      (princ (strcat "\nSDSVPSET error: " msg))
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

  (setq pick (entsel "\nSelect Paper Space viewport: "))
  (if (null pick)
    (princ "\nSDSVPSET: No entity selected.")
    (progn
      (setq ent (car pick)
            ed (entget ent)
            kind (if (assoc 0 ed) (strcase (cdr (assoc 0 ed))) "")
            vpId (cdr (assoc 69 ed))
            lay (if (assoc 8 ed) (cdr (assoc 8 ed)) ""))
      (cond
        ((/= kind "VIEWPORT")
          (princ "\nSDSVPSET: Selected entity is not a VIEWPORT.")
        )
        ((= vpId 1)
          (princ "\nSDSVPSET: Cannot scale the overall Paper Space viewport.")
        )
        ((sds:vpset-locked-p lay)
          (princ (strcat "\nSDSVPSET: Viewport layer \"" lay "\" is locked."))
        )
        (T
          (setq rawN (getreal "\nEnter engineering scale denominator N for 1:N <40.0>: "))
          (setq scaleN (if (null rawN) 40.0 (float rawN)))
          (if (<= scaleN 0.0)
            (princ "\nSDSVPSET: Scale denominator must be positive.")
            (progn
              (setq vpObj (vlax-ename->vla-object ent)
                    wasLocked (vla-get-DisplayLocked vpObj)
                    wasOn (vla-get-ViewportOn vpObj)
                    origCtr (vla-get-Center vpObj)
                    stdEnum (sds:vpset-std-enum scaleN))
              (if (= wasLocked :vlax-true)
                (vla-put-DisplayLocked vpObj :vlax-false)
              )
              (if (= wasOn :vlax-false)
                (vla-put-ViewportOn vpObj :vlax-true)
              )
              (if stdEnum
                (setq res (vl-catch-all-apply 'vla-put-StandardScale (list vpObj stdEnum)))
                (progn
                  (vl-catch-all-apply 'vla-put-StandardScale (list vpObj 0))
                  (setq res (vl-catch-all-apply 'vla-put-CustomScale (list vpObj (/ 1.0 scaleN))))
                )
              )
              (vl-catch-all-apply 'vla-put-Center (list vpObj origCtr))
              (sds:vpset-restore-state vpObj wasOn wasLocked)
              (setq vpObj nil wasOn nil wasLocked nil)
              (if (not (vl-catch-all-error-p res))
                (princ (strcat "\nSDSVPSET: Viewport scale set to 1:" (rtos scaleN 2 2) "."))
                (princ (strcat "\nSDSVPSET: Failed to update viewport scale (" (vl-catch-all-error-message res) ")."))
              )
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
