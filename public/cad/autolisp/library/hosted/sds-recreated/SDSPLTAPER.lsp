;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSPLTAPER — Apply continuous linear width taper across an entire polyline
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:pltap-locked-p (ent / ed lay tbl flg)
  (setq ed (entget ent)
        lay (cdr (assoc 8 ed))
        tbl (if lay (tblsearch "LAYER" lay) nil)
        flg (if tbl (cdr (assoc 70 tbl)) 0)
  )
  (/= (logand flg 4) 0)
)

(defun sds:pltap-parse-lw (ed / hdr verts tail cur inVerts item code)
  (setq hdr nil verts nil tail nil cur nil inVerts nil)
  (foreach item ed
    (setq code (car item))
    (cond
      ((= code 43)
        nil
      )
      ((= code 10)
        (if cur (setq verts (cons cur verts)))
        (setq inVerts T
              cur (list (cdr item) 0.0)
        )
      )
      ((and inVerts (= code 42))
        (setq cur (list (car cur) (cdr item)))
      )
      ((and inVerts (member code '(40 41 91)))
        nil
      )
      (inVerts
        (setq tail (cons item tail))
      )
      (T
        (setq hdr (cons item hdr))
      )
    )
  )
  (if cur (setq verts (cons cur verts)))
  (list (reverse hdr) (reverse verts) (reverse tail))
)

(defun sds:pltap-seg-len (pA pB bulge / ch th halfTh r)
  (setq ch (distance pA pB))
  (if (or (<= ch 1e-12) (<= (abs bulge) 1e-9))
    ch
    (progn
      (setq th (* 4.0 (atan (abs bulge)))
            halfTh (* 0.5 th)
      )
      (if (> (abs (sin halfTh)) 1e-12)
        (progn
          (setq r (/ ch (* 2.0 (sin halfTh))))
          (* r th)
        )
        ch
      )
    )
  )
)

(defun sds:pltap-cum-dists (verts closed / n i dists acc pA pB b)
  (setq n (length verts)
        dists (list 0.0)
        acc 0.0
        i 0
  )
  (while (< (1+ i) n)
    (setq pA (car (nth i verts))
          b (cadr (nth i verts))
          pB (car (nth (1+ i) verts))
          acc (+ acc (sds:pltap-seg-len pA pB b))
          dists (cons acc dists)
          i (1+ i)
    )
  )
  (if closed
    (setq acc (+ acc (sds:pltap-seg-len (car (nth (1- n) verts)) (car (nth 0 verts)) (cadr (nth (1- n) verts)))))
  )
  (list (reverse dists) acc)
)

(defun sds:pltap-lerp (a b frac)
  (+ a (* frac (- b a)))
)

(defun sds:pltap-build-verts (verts dists totalLen closed startW endW / n i out v b dA dB wA wB)
  (setq n (length verts)
        i 0
        out nil
  )
  (while (< i n)
    (setq v (nth i verts)
          b (cadr v)
          dA (nth i dists)
    )
    (cond
      ((< (1+ i) n)
        (setq dB (nth (1+ i) dists)
              wA (sds:pltap-lerp startW endW (/ dA totalLen))
              wB (sds:pltap-lerp startW endW (/ dB totalLen))
        )
      )
      (closed
        (setq wA (sds:pltap-lerp startW endW (/ dA totalLen))
              wB endW
        )
      )
      (T
        (setq wA endW
              wB endW
        )
      )
    )
    (setq out (cons (cons 10 (car v)) out)
          out (cons (cons 40 wA) out)
          out (cons (cons 41 wB) out)
          out (cons (cons 42 b) out)
          i (1+ i)
    )
  )
  (reverse out)
)

(defun C:SDSPLTAPER (/ *error* old-ce sds-undo-doc undo-on sel ent ed startW endW parsed hdr verts tail flg closed info dists totalLen vPairs)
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

  (setq sel (entsel "\nSelect polyline to taper: "))
  (if sel
    (progn
      (setq ent (car sel)
            ed (entget ent)
      )
      (cond
        ((/= (cdr (assoc 0 ed)) "LWPOLYLINE")
          (princ "\nSDSPLTAPER: Selected entity is not an LWPOLYLINE.")
        )
        ((sds:pltap-locked-p ent)
          (princ "\nSDSPLTAPER: Selected polyline is on a locked layer.")
        )
        (T
          (initget 4)
          (setq startW (getreal "\nStart width (>= 0) <2.0>: "))
          (if (null startW) (setq startW 2.0))
          (initget 4)
          (setq endW (getreal "\nEnd width (>= 0) <0.0>: "))
          (if (null endW) (setq endW 0.0))
          (if (and (>= startW 0.0) (>= endW 0.0))
            (progn
              (setq parsed (sds:pltap-parse-lw ed)
                    hdr (car parsed)
                    verts (cadr parsed)
                    tail (caddr parsed)
                    flg (if (assoc 70 ed) (cdr (assoc 70 ed)) 0)
                    closed (/= (logand flg 1) 0)
              )
              (if (>= (length verts) 2)
                (progn
                  (setq info (sds:pltap-cum-dists verts closed)
                        dists (car info)
                        totalLen (cadr info)
                  )
                  (if (> totalLen 1e-9)
                    (progn
                      (setq vPairs (sds:pltap-build-verts verts dists totalLen closed startW endW))
                      (entmod (append hdr vPairs tail))
                      (princ (strcat "\nSDSPLTAPER: Applied width taper from " (rtos startW 2 2) " to " (rtos endW 2 2) "."))
                    )
                    (princ "\nSDSPLTAPER: Polyline has zero length.")
                  )
                )
                (princ "\nSDSPLTAPER: Polyline needs at least 2 vertices.")
              )
            )
            (princ "\nSDSPLTAPER: Widths must be non-negative.")
          )
        )
      )
    )
    (princ "\nSDSPLTAPER: No polyline selected.")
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
