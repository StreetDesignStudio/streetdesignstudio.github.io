;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSDTALIGN — Space a column of plan notes vertically with uniform line spacing
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:dtaln-locked-p (ent / ed lay tbl flg)
  (setq ed (entget ent)
        lay (cdr (assoc 8 ed))
        tbl (if lay (tblsearch "LAYER" lay) nil)
        flg (if tbl (cdr (assoc 70 tbl)) 0)
  )
  (/= (logand flg 4) 0)
)

(defun sds:dtaln-dot (p v / pz vz)
  (setq pz (if (caddr p) (caddr p) 0.0)
        vz (if (caddr v) (caddr v) 0.0)
  )
  (+ (* (car p) (car v)) (* (cadr p) (cadr v)) (* pz vz))
)

(defun sds:dtaln-insert-desc (item sorted / head tail done)
  (setq head nil tail sorted done nil)
  (while (and tail (not done))
    (if (> (car item) (car (car tail)))
      (setq done T)
      (setq head (cons (car tail) head)
            tail (cdr tail)
      )
    )
  )
  (append (reverse head) (cons item tail))
)

(defun sds:dtaln-ref-pt (ent ed / hJust vJust isJust pOcs)
  (setq hJust (if (assoc 72 ed) (cdr (assoc 72 ed)) 0)
        vJust (if (assoc 73 ed) (cdr (assoc 73 ed)) 0)
        isJust (or (/= hJust 0) (/= vJust 0))
        pOcs (if (and isJust (assoc 11 ed)) (cdr (assoc 11 ed)) (cdr (assoc 10 ed)))
  )
  (if pOcs (trans pOcs ent 0) nil)
)

(defun sds:dtaln-move (ent targetW / ed hJust vJust isJust tOcs newEd)
  (setq ed (entget ent)
        hJust (if (assoc 72 ed) (cdr (assoc 72 ed)) 0)
        vJust (if (assoc 73 ed) (cdr (assoc 73 ed)) 0)
        isJust (or (/= hJust 0) (/= vJust 0))
        tOcs (trans targetW 0 ent)
        newEd (subst (cons 10 tOcs) (assoc 10 ed) ed)
  )
  (if (and isJust (assoc 11 newEd))
    (setq newEd (subst (cons 11 tOcs) (assoc 11 newEd) newEd))
  )
  (entmod newEd)
  T
)

(defun C:SDSDTALIGN (/ *error* old-ce sds-undo-doc undo-on ss pTopU pTopW mult uy i ent ed pCur yKey items firstEd baseH step idx item targetW cnt)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )
  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (vl-catch-all-apply 'vla-StartUndoMark (list sds-undo-doc))
  (setq undo-on T)

  (princ "\nSelect TEXT notes to space vertically: ")
  (setq ss (ssget '((0 . "TEXT"))))
  (if ss
    (progn
      (setq pTopU (getpoint "\nPick top-left anchor point: "))
      (if pTopU
        (progn
          (setq pTopW (trans pTopU 1 0))
          (initget 6)
          (setq mult (getreal "\nRow spacing multiplier <1.6>: "))
          (if (null mult) (setq mult 1.6))
          (if (> mult 0.0)
            (progn
              (setq uy (trans '(0.0 1.0 0.0) 1 0 T)
                    i 0
                    items nil
              )
              (while (< i (sslength ss))
                (setq ent (ssname ss i))
                (if (not (sds:dtaln-locked-p ent))
                  (progn
                    (setq ed (entget ent)
                          pCur (sds:dtaln-ref-pt ent ed)
                    )
                    (if pCur
                      (progn
                        (setq yKey (sds:dtaln-dot pCur uy)
                              items (sds:dtaln-insert-desc (list yKey ent) items)
                        )
                      )
                    )
                  )
                )
                (setq i (1+ i))
              )
              (if items
                (progn
                  (setq firstEd (entget (cadr (car items)))
                        baseH (if (assoc 40 firstEd) (cdr (assoc 40 firstEd)) nil)
                  )
                  (if (or (null baseH) (<= baseH 0.0))
                    (progn
                      (setq baseH (getvar "TEXTSIZE"))
                      (if (or (null baseH) (<= baseH 0.0)) (setq baseH 2.0))
                    )
                  )
                  (setq step (* baseH mult)
                        idx 0
                        cnt 0
                  )
                  (foreach item items
                    (setq targetW
                      (list
                        (- (car pTopW) (* (car uy) (* idx step)))
                        (- (cadr pTopW) (* (cadr uy) (* idx step)))
                        (- (caddr pTopW) (* (caddr uy) (* idx step)))
                      )
                    )
                    (if (sds:dtaln-move (cadr item) targetW)
                      (setq cnt (1+ cnt))
                    )
                    (setq idx (1+ idx))
                  )
                  (princ (strcat "\nSDSDTALIGN: Spaced " (itoa cnt) " TEXT entity(ies) at step " (rtos step 2 2) "."))
                )
                (princ "\nSDSDTALIGN: No unlocked TEXT entities to space.")
              )
            )
            (princ "\nSDSDTALIGN: Spacing multiplier must be greater than zero.")
          )
        )
        (princ "\nSDSDTALIGN: Cancelled.")
      )
    )
    (princ "\nSDSDTALIGN: No TEXT entities selected.")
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
