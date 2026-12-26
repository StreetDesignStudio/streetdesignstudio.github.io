;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSATTFLIP — Flip upside-down block attribute text 180 degrees readable in place
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:attflp-locked-p (layName / rec flg)
  (setq rec (tblsearch "LAYER" layName))
  (if rec
    (progn
      (setq flg (cdr (assoc 70 rec)))
      (and (= (type flg) 'INT) (/= (logand flg 4) 0))
    )
    nil
  )
)

(defun sds:attflp-norm-ang (ang / twoPi r)
  (setq twoPi (* 2.0 pi)
        r     (rem ang twoPi)
  )
  (if (< r 0.0) (setq r (+ r twoPi)))
  (if (>= r twoPi) (setq r (- r twoPi)))
  r
)

(defun sds:attflp-process-block (insEn / ed sub sed rawAng normAng newAng flipped)
  (setq ed      (entget insEn)
        flipped 0
  )
  (if (and ed
           (= (cdr (assoc 0 ed)) "INSERT")
           (= (cdr (assoc 66 ed)) 1)
           (not (sds:attflp-locked-p (cdr (assoc 8 ed))))
      )
    (progn
      (setq sub (entnext insEn))
      (while (and sub (setq sed (entget sub)) (/= (cdr (assoc 0 sed)) "SEQEND"))
        (if (and (= (cdr (assoc 0 sed)) "ATTRIB")
                 (not (sds:attflp-locked-p (cdr (assoc 8 sed))))
            )
          (progn
            (setq rawAng  (if (assoc 50 sed) (cdr (assoc 50 sed)) 0.0)
                  normAng (sds:attflp-norm-ang rawAng)
            )
            (if (and (> normAng (+ (* 0.5 pi) 1e-4))
                     (< normAng (- (* 1.5 pi) 1e-4))
                )
              (progn
                (setq newAng (sds:attflp-norm-ang (+ normAng pi)))
                (entmod (subst (cons 50 newAng) (assoc 50 sed) sed))
                (setq flipped (1+ flipped))
              )
            )
          )
        )
        (setq sub (entnext sub))
      )
      (if (> flipped 0)
        (entupd insEn)
      )
    )
  )
  flipped
)

(defun C:SDSATTFLIP ( / *error* old-ce sds-undo-doc undo-on ss idx cnt
                        blkFlips totFlips totBlks)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*"))
        )
      (princ (strcat "\nSDSATTFLIP error: " msg))
    )
    (princ)
  )

  (setq old-ce       (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on      nil
  )
  (setvar "CMDECHO" 0)

  (princ "\nSelect attributed blocks to flip upside-down attributes: ")
  (setq ss (ssget '((0 . "INSERT") (66 . 1))))
  (if (null ss)
    (princ "\nSDSATTFLIP: No attributed blocks selected.")
    (progn
      (vla-StartUndoMark sds-undo-doc)
      (setq undo-on  T
            idx      0
            cnt      (sslength ss)
            totFlips 0
            totBlks  0
      )
      (while (< idx cnt)
        (setq blkFlips (sds:attflp-process-block (ssname ss idx)))
        (if (> blkFlips 0)
          (setq totFlips (+ totFlips blkFlips)
                totBlks  (1+ totBlks)
          )
        )
        (setq idx (1+ idx))
      )
      (princ
        (strcat
          "\nSDSATTFLIP: Flipped "
          (itoa totFlips)
          " upside-down attribute(s) across "
          (itoa totBlks)
          " block(s)."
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
