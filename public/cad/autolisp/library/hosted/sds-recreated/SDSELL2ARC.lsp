;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSELL2ARC — Convert ELLIPSE entities into smooth closed multi-segment polylines
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:ell2a-locked-p (ent / ed lay tbl flg)
  (setq ed (entget ent)
        lay (cdr (assoc 8 ed))
        tbl (if lay (tblsearch "LAYER" lay) nil)
        flg (if tbl (cdr (assoc 70 tbl)) 0)
  )
  (/= (logand flg 4) 0)
)

(defun sds:ell2a-cross (a b)
  (list
    (- (* (cadr a) (caddr b)) (* (caddr a) (cadr b)))
    (- (* (caddr a) (car b)) (* (car a) (caddr b)))
    (- (* (car a) (cadr b)) (* (cadr a) (car b)))
  )
)

(defun sds:ell2a-sample (ctr maj minV segs / i ang ca sa pts px py)
  (setq i 0 pts nil)
  (while (< i segs)
    (setq ang (* 2.0 pi (/ (float i) (float segs)))
          ca (cos ang)
          sa (sin ang)
          px (+ (car ctr) (* (car maj) ca) (* (car minV) sa))
          py (+ (cadr ctr) (* (cadr maj) ca) (* (cadr minV) sa))
          pts (cons (list px py) pts)
          i (1+ i)
    )
  )
  (reverse pts)
)

(defun sds:ell2a-convert (ent segs / ed ctr maj rat norm cr minV pts lay col lt vPairs p mkLst newEnt)
  (setq ed (entget ent)
        ctr (cdr (assoc 10 ed))
        maj (cdr (assoc 11 ed))
        rat (cdr (assoc 40 ed))
        norm (if (assoc 210 ed) (cdr (assoc 210 ed)) '(0.0 0.0 1.0))
  )
  (if (and ctr maj rat (> rat 0.0))
    (progn
      (setq cr (sds:ell2a-cross norm maj)
            minV (list (* (car cr) rat) (* (cadr cr) rat) (* (caddr cr) rat))
            pts (sds:ell2a-sample ctr maj minV segs)
            lay (assoc 8 ed)
            col (assoc 62 ed)
            lt (assoc 6 ed)
            vPairs nil
      )
      (foreach p pts
        (setq vPairs (cons (cons 10 p) vPairs))
      )
      (setq mkLst (list '(0 . "LWPOLYLINE") '(100 . "AcDbEntity") lay))
      (if col (setq mkLst (append mkLst (list col))))
      (if lt (setq mkLst (append mkLst (list lt))))
      (setq mkLst
        (append
          mkLst
          (list
            '(100 . "AcDbPolyline")
            (cons 90 (length pts))
            '(70 . 1)
            (cons 38 (caddr ctr))
          )
          (reverse vPairs)
        )
      )
      (setq newEnt (entmakex mkLst))
      (if newEnt
        (progn
          (entdel ent)
          T
        )
        nil
      )
    )
    nil
  )
)

(defun C:SDSELL2ARC (/ *error* old-ce sds-undo-doc undo-on ss segs i ent cnt)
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

  (princ "\nSelect ELLIPSE entities to convert: ")
  (setq ss (ssget '((0 . "ELLIPSE"))))
  (if ss
    (progn
      (initget 6)
      (setq segs (getint "\nNumber of polyline segments [8-128] <32>: "))
      (if (null segs) (setq segs 32))
      (if (< segs 8) (setq segs 8))
      (if (> segs 128) (setq segs 128))
      (setq i 0 cnt 0)
      (while (< i (sslength ss))
        (setq ent (ssname ss i))
        (if (not (sds:ell2a-locked-p ent))
          (if (sds:ell2a-convert ent segs)
            (setq cnt (1+ cnt))
          )
        )
        (setq i (1+ i))
      )
      (princ (strcat "\nSDSELL2ARC: Converted " (itoa cnt) " ellipse(s) using " (itoa segs) " segments."))
    )
    (princ "\nSDSELL2ARC: No ellipses selected.")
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
