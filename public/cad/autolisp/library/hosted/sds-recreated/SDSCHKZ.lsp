; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R074
; Command : C:SDSCHKZ
; Title   : Flag and select non-zero Z elevation objects on 2D street plans
; Usage   : Run SDSCHKZ with no prompts to audit all entities in the active
;           space (CTAB) and grip-select those with non-zero Z coordinates.

(defun sds:chkz-layer-locked-p (lay / tbl flg)
  (and lay
       (= (type lay) 'STR)
       (setq tbl (tblsearch "LAYER" lay))
       (setq flg (cdr (assoc 70 tbl)))
       (= 4 (logand 4 flg))
  )
)

(defun sds:ed-has-nonzero-z (ed / found code val z)
  (setq found nil)
  (foreach pair ed
    (if (not found)
      (progn
        (setq code (car pair)
              val  (cdr pair))
        (cond
          ((= code 38)
           (if (and (numberp val) (> (abs (float val)) 1e-6))
             (setq found T)
           )
          )
          ((member code '(10 11 12 13))
           (if (and (listp val)
                    (>= (length val) 3)
                    (numberp (setq z (caddr val)))
                    (> (abs (float z)) 1e-6))
             (setq found T)
           )
          )
        )
      )
    )
  )
  found
)

(defun c:SDSCHKZ (/ *error* old-cmdecho ctab ss outSS total i ent ed
                    bad sub subEd lay cnt lockedCnt)
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if (and msg
             (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        ctab        (getvar "CTAB"))
  (setvar "CMDECHO" 0)

  (setq ss        (ssget "_X" (list (cons 410 ctab)))
        outSS     (ssadd)
        cnt       0
        lockedCnt 0)

  (if ss
    (progn
      (setq total (sslength ss)
            i     0)
      (while (< i total)
        (setq ent (ssname ss i)
              ed  (entget ent)
              bad (sds:ed-has-nonzero-z ed))
        (if (and (not bad) (= (cdr (assoc 0 ed)) "POLYLINE"))
          (progn
            (setq sub (entnext ent))
            (while (and sub
                        (not bad)
                        (setq subEd (entget sub))
                        (/= (cdr (assoc 0 subEd)) "SEQEND"))
              (if (sds:ed-has-nonzero-z subEd)
                (setq bad T)
              )
              (setq sub (entnext sub))
            )
          )
        )
        (if bad
          (progn
            (ssadd ent outSS)
            (setq cnt (1+ cnt)
                  lay (cdr (assoc 8 ed)))
            (if (sds:chkz-layer-locked-p lay)
              (setq lockedCnt (1+ lockedCnt))
            )
          )
        )
        (setq i (1+ i))
      )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))

  (if (> cnt 0)
    (progn
      (sssetfirst nil outSS)
      (princ (strcat "\nFlagged " (itoa cnt)
                     " non-planar (non-zero Z) entity(ies) in tab \""
                     ctab "\"."))
      (if (> lockedCnt 0)
        (princ (strcat " (" (itoa lockedCnt) " on locked layer)"))
      )
    )
    (progn
      (sssetfirst nil nil)
      (princ (strcat "\n0 non-zero Z entities found in tab \"" ctab "\"."))
    )
  )

  (princ)
)

(princ)
