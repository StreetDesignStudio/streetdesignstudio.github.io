; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R073
; Command : C:SDSFLGDIM
; Title   : Flag and select dimensions carrying manual text overrides
; Usage   : Run SDSFLGDIM with no prompts to audit all DIMENSION entities in
;           the active space (CTAB) and grip-select those with text overrides.

(defun sds:flgdim-layer-locked-p (lay / tbl flg)
  (and lay
       (= (type lay) 'STR)
       (setq tbl (tblsearch "LAYER" lay))
       (setq flg (cdr (assoc 70 tbl)))
       (= 4 (logand 4 flg))
  )
)

(defun sds:str-contains (hay needle / hlen nlen i found)
  (if (and (= (type hay) 'STR) (= (type needle) 'STR))
    (progn
      (setq hlen  (strlen hay)
            nlen  (strlen needle)
            i     1
            found nil)
      (if (= nlen 0)
        (setq found T)
        (while (and (not found) (<= (+ i nlen -1) hlen))
          (if (= (substr hay i nlen) needle)
            (setq found T)
            (setq i (1+ i))
          )
        )
      )
      found
    )
    nil
  )
)

(defun c:SDSFLGDIM (/ *error* old-cmdecho old-dimzin ctab ss outSS
                      total i ent ed ov hdl trueVal trueStr lay cnt lockedCnt)
  (defun *error* (msg)
    (if old-dimzin (setvar "DIMZIN" old-dimzin))
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if (and msg
             (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        old-dimzin  (getvar "DIMZIN")
        ctab        (getvar "CTAB"))
  (setvar "CMDECHO" 0)
  (setvar "DIMZIN" 0)

  (setq ss        (ssget "_X" (list '(0 . "DIMENSION") (cons 410 ctab)))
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
              ov  (cdr (assoc 1 ed)))
        (if (and ov
                 (= (type ov) 'STR)
                 (> (strlen ov) 0)
                 (not (sds:str-contains ov "<>")))
          (progn
            (ssadd ent outSS)
            (setq cnt     (1+ cnt)
                  hdl     (cdr (assoc 5 ed))
                  trueVal (cdr (assoc 42 ed))
                  lay     (cdr (assoc 8 ed))
                  trueStr (if (numberp trueVal) (rtos (float trueVal) 2 2) "N/A"))
            (if (null hdl) (setq hdl ""))
            (if (sds:flgdim-layer-locked-p lay)
              (setq lockedCnt (1+ lockedCnt))
            )
            (princ (strcat "\n  Handle " hdl " | Override: \"" ov
                           "\" | True: " trueStr))
          )
        )
        (setq i (1+ i))
      )
    )
  )

  (if old-dimzin (setvar "DIMZIN" old-dimzin))
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))

  (if (> cnt 0)
    (progn
      (sssetfirst nil outSS)
      (princ (strcat "\nFlagged " (itoa cnt)
                     " dimension(s) with manual text overrides in tab \""
                     ctab "\"."))
      (if (> lockedCnt 0)
        (princ (strcat " (" (itoa lockedCnt) " on locked layer)"))
      )
    )
    (progn
      (sssetfirst nil nil)
      (princ (strcat "\n0 dimensions with manual text overrides found in tab \""
                     ctab "\"."))
    )
  )

  (princ)
)

(princ)
