;;; SDSBDLBL.lsp — Label segment quadrant bearing and distance along centerline
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:bdlbl-pad2 (n)
  (if (< n 10)
    (strcat "0" (itoa n))
    (itoa n)
  )
)

(defun sds:bdlbl-fmt2 (val / neg aval whole cents)
  (setq neg   (< val 0.0)
        aval  (abs val)
        whole (fix aval)
        cents (fix (+ (* (- aval whole) 100.0) 0.5))
  )
  (if (>= cents 100)
    (setq whole (1+ whole)
          cents (- cents 100)
    )
  )
  (strcat (if neg "-" "") (itoa whole) "." (sds:bdlbl-pad2 cents))
)

(defun sds:bdlbl-readable-ang (ang / two-pi half-pi)
  (setq two-pi  (* 2.0 pi)
        half-pi (* 0.5 pi)
  )
  (while (< ang 0.0) (setq ang (+ ang two-pi)))
  (while (>= ang two-pi) (setq ang (- ang two-pi)))
  (if (and (> ang (+ half-pi 1e-6)) (<= ang (+ (* 1.5 pi) 1e-6)))
    (setq ang (- ang pi))
  )
  (if (< ang 0.0) (setq ang (+ ang two-pi)))
  ang
)

(defun sds:bdlbl-bearing (p1 p2 / ang-deg az ns ew bdeg tsec d m s)
  (setq ang-deg (* (/ 180.0 pi) (angle p1 p2))
        az      (rem (- 90.0 ang-deg) 360.0)
  )
  (if (< az 0.0) (setq az (+ az 360.0)))
  (cond
    ((<= az 90.0)
     (setq ns "N" ew "E" bdeg az)
    )
    ((<= az 180.0)
     (setq ns "S" ew "E" bdeg (- 180.0 az))
    )
    ((<= az 270.0)
     (setq ns "S" ew "W" bdeg (- az 180.0))
    )
    (t
     (setq ns "N" ew "W" bdeg (- 360.0 az))
    )
  )
  (setq tsec (fix (+ (* bdeg 3600.0) 0.5))
        d    (/ tsec 3600)
        m    (/ (rem tsec 3600) 60)
        s    (rem tsec 60)
  )
  (strcat ns " "
          (sds:bdlbl-pad2 d) "d"
          (sds:bdlbl-pad2 m) "'"
          (sds:bdlbl-pad2 s) "\" "
          ew)
)

(defun sds:bdlbl-lw-straight-segs (ent ed / elev closed verts cur-p cur-b
                                           pair segs i n v1 v2 p1 p2)
  (setq elev   (if (cdr (assoc 38 ed)) (cdr (assoc 38 ed)) 0.0)
        closed (= 1 (logand 1 (if (cdr (assoc 70 ed)) (cdr (assoc 70 ed)) 0)))
        verts  '()
        cur-p  nil
        cur-b  0.0
  )
  (foreach pair ed
    (cond
      ((= (car pair) 10)
       (if cur-p
         (setq verts (cons (list cur-p cur-b) verts))
       )
       (setq cur-p (trans (list (cadr pair) (caddr pair) elev) ent 0)
             cur-b 0.0
       )
      )
      ((and cur-p (= (car pair) 42))
       (setq cur-b (cdr pair))
      )
    )
  )
  (if cur-p
    (setq verts (cons (list cur-p cur-b) verts))
  )
  (setq verts (reverse verts)
        n     (length verts)
        segs  '()
        i     0
  )
  (while (< i (1- n))
    (setq v1 (nth i verts)
          v2 (nth (1+ i) verts)
    )
    (if (<= (abs (cadr v1)) 1e-6)
      (setq segs (cons (cons (car v1) (car v2)) segs))
    )
    (setq i (1+ i))
  )
  (if (and closed (>= n 2))
    (progn
      (setq v1 (nth (1- n) verts)
            v2 (car verts)
      )
      (if (<= (abs (cadr v1)) 1e-6)
        (setq segs (cons (cons (car v1) (car v2)) segs))
      )
    )
  )
  (reverse segs)
)

(defun sds:bdlbl-make-label (p1 p2 txt-h / seg-len mid rot norm-ang ins label)
  (setq seg-len (distance p1 p2))
  (if (<= seg-len 1e-6)
    nil
    (progn
      (setq mid      (list (* 0.5 (+ (car p1) (car p2)))
                           (* 0.5 (+ (cadr p1) (cadr p2)))
                           (* 0.5 (+ (if (caddr p1) (caddr p1) 0.0)
                                     (if (caddr p2) (caddr p2) 0.0))))
            rot      (sds:bdlbl-readable-ang (angle p1 p2))
            norm-ang (+ rot (* 0.5 pi))
            ins      (list (+ (car mid) (* 0.6 txt-h (cos norm-ang)))
                           (+ (cadr mid) (* 0.6 txt-h (sin norm-ang)))
                           (caddr mid))
            label    (strcat (sds:bdlbl-bearing p1 p2)
                             "  "
                             (sds:bdlbl-fmt2 seg-len)
                             " FT")
      )
      (entmakex
        (list
          '(0 . "TEXT")
          '(100 . "AcDbEntity")
          '(100 . "AcDbText")
          (cons 10 ins)
          (cons 40 txt-h)
          (cons 1 label)
          (cons 50 rot)
          '(72 . 1)
          (cons 11 ins)
          '(100 . "AcDbText")
          '(73 . 2)
        )
      )
    )
  )
)

(defun sds:bdlbl-textsize (/ ts)
  (if (and (numberp (setq ts (getvar "TEXTSIZE"))) (> ts 0.0))
    (float ts)
    2.0
  )
)

(defun C:SDSBDLBL (/ *error* old-echo undo-open ss def-h txt-h idx ent ed et
                     segs seg placed sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq old-echo  (getvar "CMDECHO")
        undo-open nil
  )

  (defun *error* (msg)
    (if old-echo (setvar "CMDECHO" old-echo))
    (if undo-open
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-open nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSBDLBL error: " msg))
    )
    (princ)
  )

  (princ "\nSelect LINE and LWPOLYLINE entities to label: ")
  (setq ss (ssget '((0 . "LINE,LWPOLYLINE"))))
  (cond
    ((or (null ss) (= (sslength ss) 0))
     (princ "\nNo valid LINE or LWPOLYLINE entities selected.")
    )
    (t
     (setq def-h (sds:bdlbl-textsize))
     (setq txt-h (getreal (strcat "\nText height <" (rtos def-h 2 2) ">: ")))
     (if (null txt-h) (setq txt-h def-h))
     (if (<= txt-h 0.0)
       (princ "\nText height must be greater than zero.")
       (progn
         (setvar "CMDECHO" 0)
         (vla-StartUndoMark sds-undo-doc)
         (setq undo-open t
               placed    0
               idx       0
         )
         (while (< idx (sslength ss))
           (setq ent  (ssname ss idx)
                 ed   (entget ent)
                 et   (cdr (assoc 0 ed))
                 segs (cond
                        ((= et "LINE")
                         (list (cons (cdr (assoc 10 ed)) (cdr (assoc 11 ed))))
                        )
                        ((= et "LWPOLYLINE")
                         (sds:bdlbl-lw-straight-segs ent ed)
                        )
                        (t '())
                      )
           )
           (foreach seg segs
             (if (sds:bdlbl-make-label (car seg) (cdr seg) txt-h)
               (setq placed (1+ placed))
             )
           )
           (setq idx (1+ idx))
         )
         (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
         (setq undo-open nil)
         (princ (strcat "\nPlaced " (itoa placed) " bearing/distance label(s)."))
       )
     )
    )
  )

  (if old-echo (setvar "CMDECHO" old-echo))
  (princ)
)

(princ)
