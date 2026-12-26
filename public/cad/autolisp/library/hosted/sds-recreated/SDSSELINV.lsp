;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSSELINV — Invert current selection set within the active space
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:selinv-on-tab-p (ed ctab / tab)
  (setq tab (cdr (assoc 410 ed)))
  (if (null tab)
    T
    (= (strcase tab) (strcase ctab))
  )
)

(defun sds:selinv-locked-p (layName / tbl flg)
  (setq tbl (if layName (tblsearch "LAYER" layName) nil))
  (if tbl
    (progn
      (setq flg (cdr (assoc 70 tbl)))
      (if flg (> (logand flg 4) 0) nil)
    )
    nil
  )
)

(defun sds:selinv-collect-handles (ss / idx len ed hdl out)
  (setq out nil)
  (if ss
    (progn
      (setq idx 0 len (sslength ss))
      (while (< idx len)
        (setq ed (entget (ssname ss idx))
              hdl (cdr (assoc 5 ed))
        )
        (if hdl
          (setq out (cons (strcase hdl) out))
        )
        (setq idx (1+ idx))
      )
    )
  )
  out
)

(defun C:SDSSELINV (/ *error* old-ce exclSS exclHdls ctab outSS en ed etype lay hdl cnt)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSSELINV error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (princ "\nSelect objects to exclude from inverted selection (Enter for none): ")
  (setq exclSS (ssget))
  (setq exclHdls (sds:selinv-collect-handles exclSS)
        ctab (getvar "CTAB")
        outSS (ssadd)
        cnt 0
        en (entnext)
  )
  (while en
    (setq ed (entget en)
          etype (cdr (assoc 0 ed))
          lay (cdr (assoc 8 ed))
          hdl (if (cdr (assoc 5 ed)) (strcase (cdr (assoc 5 ed))) "")
    )
    (if (and (sds:selinv-on-tab-p ed ctab)
             (not (member etype '("VERTEX" "ATTRIB" "SEQEND")))
             (not (sds:selinv-locked-p lay))
             (not (member hdl exclHdls)))
      (progn
        (ssadd en outSS)
        (setq cnt (1+ cnt))
      )
    )
    (setq en (entnext en))
  )
  (if (> cnt 0)
    (sssetfirst nil outSS)
    (sssetfirst nil nil)
  )
  (princ (strcat "\nSDSSELINV: Selected " (itoa cnt) " inverted object(s) in " ctab "."))

  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
