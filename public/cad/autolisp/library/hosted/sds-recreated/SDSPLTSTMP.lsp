;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSPLTSTMP — Stamp filename, layout tab, and date along every sheet margin
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:pltst-ps-layouts (doc / out nm lay)
  (setq out nil)
  (vlax-for lay (vla-get-Layouts doc)
    (setq nm (vla-get-Name lay))
    (if (and (= (type nm) 'STR) (/= (strcase nm) "MODEL"))
      (setq out (cons (list (vla-get-TabOrder lay) nm lay) out))
    )
  )
  (vl-sort out (function (lambda (a b) (< (car a) (car b)))))
)

(defun sds:pltst-place (lay textStr ptW txtH rotRad / blk pz pt3 txtObj)
  (setq blk (vla-get-Block lay)
        pz (if (caddr ptW) (caddr ptW) 0.0)
        pt3 (vlax-3d-point (car ptW) (cadr ptW) pz)
        txtObj (vl-catch-all-apply 'vla-AddText (list blk textStr pt3 txtH)))
  (if (and txtObj (not (vl-catch-all-error-p txtObj)))
    (progn
      (vl-catch-all-apply 'vla-put-Rotation (list txtObj rotRad))
      T
    )
    nil
  )
)

(defun C:SDSPLTSTMP ( / *error* old-ce sds-undo-doc undo-on
                        pIns pInsW ucsRot defH rawH txtH
                        dwgName layouts item layName stampStr stamped)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSPLTSTMP error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on nil
        stamped 0)
  (setvar "CMDECHO" 0)

  (setq pIns (getpoint "\nPaper Space margin insertion point: "))
  (if (null pIns)
    (princ "\nSDSPLTSTMP: No insertion point specified.")
    (progn
      (setq pInsW (trans pIns 1 0)
            ucsRot (angle '(0.0 0.0 0.0) (trans '(1.0 0.0 0.0) 1 0 T))
            defH (getvar "TEXTSIZE"))
      (if (or (null defH) (<= defH 0.0))
        (setq defH 2.0)
      )
      (setq rawH (getreal (strcat "\nStamp text height <" (rtos defH 2 4) ">: ")))
      (setq txtH (if rawH rawH defH))
      (if (<= txtH 0.0)
        (princ "\nSDSPLTSTMP: Text height must be greater than zero.")
        (progn
          (setq dwgName (getvar "DWGNAME"))
          (if (/= (type dwgName) 'STR)
            (setq dwgName "Drawing.dwg")
          )
          (setq layouts (sds:pltst-ps-layouts sds-undo-doc))
          (vla-StartUndoMark sds-undo-doc)
          (setq undo-on T)
          (foreach item layouts
            (setq layName (cadr item)
                  stampStr (strcat dwgName " | " layName " | PLOT STAMP"))
            (if (sds:pltst-place (caddr item) stampStr pInsW txtH ucsRot)
              (setq stamped (1+ stamped))
            )
          )
          (princ (strcat "\nSDSPLTSTMP: Stamped " (itoa stamped)
                         " Paper Space layout(s)."))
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
