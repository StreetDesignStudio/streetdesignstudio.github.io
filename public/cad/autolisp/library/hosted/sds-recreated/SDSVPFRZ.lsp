;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSVPFRZ — Freeze specified model layer only inside a picked Paper Space viewport via VPLAYER
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:vpfrz-locked-p (layName / tbl flg)
  (setq tbl (tblsearch "LAYER" layName))
  (if tbl
    (progn
      (setq flg (cdr (assoc 70 tbl)))
      (and flg (= 4 (logand flg 4)))
    )
    nil
  )
)

(defun sds:vpfrz-read-frozen (vpEnt / ed pair val lyrEd lyrNm xd app xdPair names)
  (setq names nil
        ed (entget vpEnt '("ACAD")))
  (foreach pair ed
    (if (or (= (car pair) 331) (= (car pair) 341))
      (progn
        (setq val (cdr pair))
        (cond
          ((= (type val) 'ENAME)
            (setq lyrEd (entget val)
                  lyrNm (if lyrEd (cdr (assoc 2 lyrEd)) nil))
            (if (= (type lyrNm) 'STR)
              (setq names (cons (strcase lyrNm) names))
            )
          )
          ((= (type val) 'STR)
            (setq names (cons (strcase val) names))
          )
        )
      )
    )
  )
  (setq xd (cdr (assoc -3 ed)))
  (if xd
    (foreach app xd
      (if (and (= (type (car app)) 'STR) (= (strcase (car app)) "ACAD"))
        (foreach xdPair (cdr app)
          (if (and (= (car xdPair) 1003) (= (type (cdr xdPair)) 'STR))
            (setq names (cons (strcase (cdr xdPair)) names))
          )
        )
      )
    )
  )
  names
)

(defun C:SDSVPFRZ ( / *error* old-ce sds-undo-doc undo-on
                      pick vpEnt ed kind vpId vpLay rawLay layName frozenList)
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
      (princ (strcat "\nSDSVPFRZ error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on nil)
  (setvar "CMDECHO" 0)
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (setq pick (entsel "\nSelect Paper Space viewport: "))
  (if (null pick)
    (princ "\nSDSVPFRZ: No viewport selected.")
    (progn
      (setq vpEnt (car pick)
            ed (entget vpEnt)
            kind (if (assoc 0 ed) (strcase (cdr (assoc 0 ed))) "")
            vpId (cdr (assoc 69 ed))
            vpLay (if (assoc 8 ed) (cdr (assoc 8 ed)) ""))
      (cond
        ((/= kind "VIEWPORT")
          (princ "\nSDSVPFRZ: Selected object is not a VIEWPORT.")
        )
        ((= vpId 1)
          (princ "\nSDSVPFRZ: Cannot run VPLAYER on the overall Paper Space viewport.")
        )
        ((sds:vpfrz-locked-p vpLay)
          (princ (strcat "\nSDSVPFRZ: Viewport layer \"" vpLay "\" is locked."))
        )
        (T
          (setq rawLay (getstring T "\nModel layer name to freeze in viewport: "))
          (setq layName (if (= (type rawLay) 'STR) (vl-string-trim " \t" rawLay) ""))
          (if (= layName "")
            (princ "\nSDSVPFRZ: Layer name cannot be blank.")
            (cond
              ((null (tblsearch "LAYER" layName))
                (princ (strcat "\nSDSVPFRZ: Layer \"" layName "\" does not exist."))
              )
              ((member (strcase layName) (setq frozenList (sds:vpfrz-read-frozen vpEnt)))
                (princ (strcat "\nSDSVPFRZ: Layer \"" layName "\" is already frozen in this viewport."))
              )
              (T
                (command "_.VPLAYER" "_Freeze" layName "_Select" vpEnt "" "")
                (princ (strcat "\nSDSVPFRZ: Froze layer \"" layName "\" in picked viewport via VPLAYER."))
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
