;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSVPTHW — Thaw every viewport-frozen layer inside a picked Paper Space viewport via VPLAYER
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:vpthw-locked-p (layName / tbl flg)
  (setq tbl (tblsearch "LAYER" layName))
  (if tbl
    (progn
      (setq flg (cdr (assoc 70 tbl)))
      (and flg (= 4 (logand flg 4)))
    )
    nil
  )
)

(defun sds:vpthw-list-frozen (vpEnt / ed pair val lyrEd lyrNm xd app xdPair up seen out)
  (setq seen nil out nil
        ed (entget vpEnt '("ACAD")))
  (foreach pair ed
    (if (or (= (car pair) 331) (= (car pair) 341))
      (progn
        (setq val (cdr pair) lyrNm nil)
        (cond
          ((= (type val) 'ENAME)
            (setq lyrEd (entget val)
                  lyrNm (if lyrEd (cdr (assoc 2 lyrEd)) nil))
          )
          ((= (type val) 'STR)
            (setq lyrNm val)
          )
        )
        (if (and (= (type lyrNm) 'STR)
                 (not (member (setq up (strcase lyrNm)) seen)))
          (setq seen (cons up seen)
                out (cons lyrNm out))
        )
      )
    )
  )
  (setq xd (cdr (assoc -3 ed)))
  (if xd
    (foreach app xd
      (if (and (= (type (car app)) 'STR) (= (strcase (car app)) "ACAD"))
        (foreach xdPair (cdr app)
          (if (and (= (car xdPair) 1003) (= (type (cdr xdPair)) 'STR)
                   (not (member (setq up (strcase (cdr xdPair))) seen)))
            (setq seen (cons up seen)
                  out (cons (cdr xdPair) out))
          )
        )
      )
    )
  )
  (reverse out)
)

(defun C:SDSVPTHW ( / *error* old-ce sds-undo-doc undo-on
                      pick vpEnt ed kind vpId vpLay frozenNames thawedCnt)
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
      (princ (strcat "\nSDSVPTHW error: " msg))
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
    (princ "\nSDSVPTHW: No viewport selected.")
    (progn
      (setq vpEnt (car pick)
            ed (entget vpEnt)
            kind (if (assoc 0 ed) (strcase (cdr (assoc 0 ed))) "")
            vpId (cdr (assoc 69 ed))
            vpLay (if (assoc 8 ed) (cdr (assoc 8 ed)) ""))
      (cond
        ((/= kind "VIEWPORT")
          (princ "\nSDSVPTHW: Selected object is not a VIEWPORT.")
        )
        ((= vpId 1)
          (princ "\nSDSVPTHW: Cannot run VPLAYER on the overall Paper Space viewport.")
        )
        ((sds:vpthw-locked-p vpLay)
          (princ (strcat "\nSDSVPTHW: Viewport layer \"" vpLay "\" is locked."))
        )
        (T
          (setq frozenNames (sds:vpthw-list-frozen vpEnt)
                thawedCnt (length frozenNames))
          (if (= thawedCnt 0)
            (princ "\nSDSVPTHW: Viewport has 0 frozen layers.")
            (progn
              (command "_.VPLAYER" "_Thaw" "*" "_Select" vpEnt "" "")
              (princ (strcat "\nSDSVPTHW: Thawed " (itoa thawedCnt)
                             " viewport-frozen layer(s) via VPLAYER."))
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
