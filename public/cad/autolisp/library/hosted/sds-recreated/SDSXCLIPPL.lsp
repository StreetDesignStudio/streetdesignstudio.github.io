;;; SDSXCLIPPL.lsp — Generate a closed polyline outline matching an Xref clip or extent boundary
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:xclp-xref-block-p (bname / brec flg)
  (if (and (= (type bname) 'STR)
           (setq brec (tblsearch "BLOCK" bname)))
    (progn
      (setq flg (cdr (assoc 70 brec)))
      (and (= (type flg) 'INT) (= 4 (logand 4 flg)))
    )
    nil
  )
)

(defun sds:xclp-get-xdict (ed / inXd pair xdict)
  (setq inXd nil
        xdict nil
  )
  (foreach pair ed
    (cond
      ((and (= (car pair) 102) (= (cdr pair) "{ACAD_XDICTIONARY"))
        (setq inXd T)
      )
      ((and inXd (= (car pair) 102) (= (cdr pair) "}"))
        (setq inXd nil)
      )
      ((and inXd (= (car pair) 360) (null xdict))
        (setq xdict (cdr pair))
      )
    )
  )
  (if (null xdict)
    (progn
      (setq pair (assoc 360 ed))
      (if (and pair
               (cdr pair)
               (= "DICTIONARY" (cdr (assoc 0 (entget (cdr pair))))))
        (setq xdict (cdr pair))
      )
    )
  )
  xdict
)

(defun sds:xclp-dict-lookup (dictEname key / res ed pair matchNext targetEnt)
  (if (and dictEname (= (type key) 'STR))
    (progn
      (setq res (dictsearch dictEname key))
      (if res
        res
        (progn
          (setq ed (entget dictEname)
                matchNext nil
                targetEnt nil
          )
          (foreach pair ed
            (cond
              ((and (= (car pair) 3)
                    (= (type (cdr pair)) 'STR)
                    (= (strcase (cdr pair)) (strcase key)))
                (setq matchNext T)
              )
              ((and matchNext (= (car pair) 350))
                (setq targetEnt (cdr pair)
                      matchNext nil
                )
              )
              ((= (car pair) 3)
                (setq matchNext nil)
              )
            )
          )
          (if targetEnt (entget targetEnt) nil)
        )
      )
    )
    nil
  )
)

(defun sds:xclp-mat-apply (m pt / x y z)
  (setq x (float (car pt))
        y (float (cadr pt))
        z (float (if (caddr pt) (caddr pt) 0.0))
  )
  (list
    (+ (* (nth 0 m) x) (* (nth 1 m) y) (* (nth 2 m) z) (nth 3 m))
    (+ (* (nth 4 m) x) (* (nth 5 m) y) (* (nth 6 m) z) (nth 7 m))
    (+ (* (nth 8 m) x) (* (nth 9 m) y) (* (nth 10 m) z) (nth 11 m))
  )
)

(defun sds:xclp-sublist (lst start len / res i)
  (setq i 0
        res nil
  )
  (while (and (< i len) (< (+ start i) (length lst)))
    (setq res (cons (nth (+ start i) lst) res)
          i (1+ i)
    )
  )
  (reverse res)
)

(defun sds:xclp-insert-xform (ed pt / insPt sx sy sz rot norm x1 y1 z1 x2 y2 c s ocsPt)
  (setq insPt (if (assoc 10 ed) (cdr (assoc 10 ed)) '(0.0 0.0 0.0))
        sx    (if (assoc 41 ed) (float (cdr (assoc 41 ed))) 1.0)
        sy    (if (assoc 42 ed) (float (cdr (assoc 42 ed))) 1.0)
        sz    (if (assoc 43 ed) (float (cdr (assoc 43 ed))) 1.0)
        rot   (if (assoc 50 ed) (float (cdr (assoc 50 ed))) 0.0)
        norm  (if (assoc 210 ed) (cdr (assoc 210 ed)) '(0.0 0.0 1.0))
        x1    (* (float (car pt)) sx)
        y1    (* (float (cadr pt)) sy)
        z1    (* (float (if (caddr pt) (caddr pt) 0.0)) sz)
        c     (cos rot)
        s     (sin rot)
        x2    (- (* x1 c) (* y1 s))
        y2    (+ (* x1 s) (* y1 c))
        ocsPt (list
                (+ x2 (float (car insPt)))
                (+ y2 (float (cadr insPt)))
                (+ z1 (float (if (caddr insPt) (caddr insPt) 0.0)))
              )
  )
  (trans ocsPt norm 0)
)

(defun sds:xclp-rect-pts (p1 p2 / x1 y1 x2 y2)
  (setq x1 (float (car p1))
        y1 (float (cadr p1))
        x2 (float (car p2))
        y2 (float (cadr p2))
  )
  (list
    (list x1 y1)
    (list x2 y1)
    (list x2 y2)
    (list x1 y2)
  )
)

(defun sds:xclp-spatial-pts (ed / xdict fltData fltEnt spData clipOn rawPts tail73 m40 m1 m2 pts p p1 p2 pair)
  (setq xdict (sds:xclp-get-xdict ed))
  (if xdict
    (progn
      (setq fltData (sds:xclp-dict-lookup xdict "ACAD_FILTER"))
      (if fltData
        (progn
          (setq fltEnt (cdr (assoc -1 fltData))
                spData (sds:xclp-dict-lookup fltEnt "SPATIAL")
          )
          (if (and spData (= "SPATIAL_FILTER" (cdr (assoc 0 spData))))
            (progn
              (setq clipOn (assoc 71 spData))
              (if (or (null clipOn) (/= 0 (cdr clipOn)))
                (progn
                  (foreach pair spData
                    (if (and (= (car pair) 10)
                             (listp (cdr pair))
                             (>= (length (cdr pair)) 2))
                      (setq rawPts (cons (list (float (cadr pair)) (float (caddr pair))) rawPts))
                    )
                  )
                  (setq rawPts (reverse rawPts))
                  (if (>= (length rawPts) 2)
                    (progn
                      (if (= (length rawPts) 2)
                        (setq rawPts (sds:xclp-rect-pts (car rawPts) (cadr rawPts)))
                      )
                      (setq tail73 (if (assoc 73 spData) (member (assoc 73 spData) spData) nil)
                            m40 nil
                      )
                      (if tail73
                        (foreach pair tail73
                          (if (and (= (car pair) 40) (numberp (cdr pair)))
                            (setq m40 (cons (float (cdr pair)) m40))
                          )
                        )
                      )
                      (setq m40 (reverse m40))
                      (cond
                        ((= (length m40) 24)
                          (setq m1 (sds:xclp-sublist m40 0 12)
                                m2 (sds:xclp-sublist m40 12 12)
                                pts nil
                          )
                          (foreach p rawPts
                            (setq p1 (sds:xclp-mat-apply m2 (list (car p) (cadr p) 0.0))
                                  p2 (sds:xclp-mat-apply m1 p1)
                                  p2 (sds:xclp-insert-xform ed p2)
                                  pts (cons (list (car p2) (cadr p2)) pts)
                            )
                          )
                          (reverse pts)
                        )
                        ((= (length m40) 12)
                          (setq m1 m40
                                pts nil
                          )
                          (foreach p rawPts
                            (setq p1 (sds:xclp-mat-apply m1 (list (car p) (cadr p) 0.0))
                                  p1 (sds:xclp-insert-xform ed p1)
                                  pts (cons (list (car p1) (cadr p1)) pts)
                            )
                          )
                          (reverse pts)
                        )
                        (T rawPts)
                      )
                    )
                    nil
                  )
                )
                nil
              )
            )
            nil
          )
        )
        nil
      )
    )
    nil
  )
)

(defun sds:xclp-bbox-pts (ent / obj bbRes pMin pMax ptMin ptMax)
  (setq obj (vl-catch-all-apply 'vlax-ename->vla-object (list ent)))
  (if (and (not (vl-catch-all-error-p obj)) obj)
    (progn
      (setq bbRes (vl-catch-all-apply 'vla-getboundingbox (list obj 'pMin 'pMax)))
      (if (not (vl-catch-all-error-p bbRes))
        (progn
          (if (= (type pMin) 'VARIANT)
            (setq pMin (vlax-variant-value pMin))
          )
          (if (= (type pMax) 'VARIANT)
            (setq pMax (vlax-variant-value pMax))
          )
          (setq ptMin (vl-catch-all-apply 'vlax-safearray->list (list pMin))
                ptMax (vl-catch-all-apply 'vlax-safearray->list (list pMax))
          )
          (if (and (not (vl-catch-all-error-p ptMin))
                   (not (vl-catch-all-error-p ptMax))
                   (listp ptMin)
                   (listp ptMax)
                   (>= (length ptMin) 2)
                   (>= (length ptMax) 2)
                   (> (distance (list (car ptMin) (cadr ptMin))
                                (list (car ptMax) (cadr ptMax)))
                      1e-9))
            (sds:xclp-rect-pts ptMin ptMax)
            nil
          )
        )
        nil
      )
    )
    nil
  )
)

(defun sds:xclp-fallback-pts (ed / insPt norm wcsPt cx cy)
  (setq insPt (if (assoc 10 ed) (cdr (assoc 10 ed)) '(0.0 0.0 0.0))
        norm  (if (assoc 210 ed) (cdr (assoc 210 ed)) '(0.0 0.0 1.0))
        wcsPt (trans insPt norm 0)
        cx    (float (car wcsPt))
        cy    (float (cadr wcsPt))
  )
  (list
    (list (- cx 5.0) (- cy 5.0))
    (list (+ cx 5.0) (- cy 5.0))
    (list (+ cx 5.0) (+ cy 5.0))
    (list (- cx 5.0) (+ cy 5.0))
  )
)

(defun sds:xclp-make-pline (pts / dxf)
  (setq dxf
    (append
      (list
        '(0 . "LWPOLYLINE")
        '(100 . "AcDbEntity")
        '(100 . "AcDbPolyline")
        (cons 90 (length pts))
        '(70 . 1)
      )
      (mapcar
        '(lambda (p) (list 10 (float (car p)) (float (cadr p))))
        pts
      )
    )
  )
  (entmakex dxf)
)

(defun C:SDSXCLIPPL (/ *error* oldCmd undoOpen sel ent ed bname pts src plEnt sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if oldCmd (setvar "CMDECHO" oldCmd))
    (if undoOpen
      (progn
        (setq undoOpen nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSXCLIPPL error: " msg))
    )
    (princ)
  )

  (setq oldCmd (getvar "CMDECHO")
        undoOpen nil
  )
  (setvar "CMDECHO" 0)

  (setq sel (entsel "\nSelect Xref insert: "))
  (cond
    ((null sel)
      (princ "\nSDSXCLIPPL: Nothing selected.")
    )
    (T
      (setq ent (car sel)
            ed  (entget ent)
      )
      (if (not (= "INSERT" (cdr (assoc 0 ed))))
        (princ "\nSDSXCLIPPL: Selected entity is not a block INSERT.")
        (progn
          (setq bname (cdr (assoc 2 ed)))
          (if (not (sds:xclp-xref-block-p bname))
            (princ (strcat "\nSDSXCLIPPL: Block \"" bname "\" is not an Xref."))
            (progn
              (setq pts (sds:xclp-spatial-pts ed))
              (if pts
                (setq src "SPATIAL_FILTER clip boundary")
                (progn
                  (setq pts (sds:xclp-bbox-pts ent))
                  (if pts
                    (setq src "bounding box")
                    (progn
                      (setq pts (sds:xclp-fallback-pts ed)
                            src "fallback 10x10 extent box"
                      )
                    )
                  )
                )
              )
              (setq undoOpen T)
              (vla-StartUndoMark sds-undo-doc)
              (setq plEnt (sds:xclp-make-pline pts))
              (setq undoOpen nil)
              (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
              (if plEnt
                (princ (strcat "\nSDSXCLIPPL: Created closed polyline (" (itoa (length pts)) " vertices) from " src "."))
                (princ "\nSDSXCLIPPL: Failed to create boundary polyline.")
              )
            )
          )
        )
      )
    )
  )

  (if oldCmd (setvar "CMDECHO" oldCmd))
  (princ)
)

(princ)
