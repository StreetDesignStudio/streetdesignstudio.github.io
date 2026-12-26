; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R050
; Command : SDSHATCHB (C:SDSHATCHB)
; Title   : Recreate polyline boundary from hatch
; Usage   : Run SDSHATCHB and pick a HATCH entity to recreate its closed LWPOLYLINE boundary loop(s).
(vl-load-com)

(defun sds:hatchb-drop-last (lst / out)
  (setq out nil)
  (while (cdr lst)
    (setq out (cons (car lst) out)
          lst (cdr lst)
    )
  )
  (reverse out)
)

(defun sds:hatchb-arc-vertex (ctr rad a1 a2 ccw / two-pi sweep half-q cos-q sx sy sa bulge)
  (setq two-pi (* 2.0 pi)
        a1     (float a1)
        a2     (float a2)
        rad    (float rad)
        sweep  (- a2 a1)
  )
  (if (<= sweep 0.0)
    (setq sweep (+ sweep two-pi))
  )
  (setq half-q (/ sweep 4.0)
        cos-q  (cos half-q)
  )
  (if (< (abs cos-q) 1.0e-9)
    (setq bulge 0.0)
    (setq bulge (/ (sin half-q) cos-q))
  )
  (if (= ccw 0)
    (progn
      (setq sa    (- two-pi a1)
            sx    (+ (float (car ctr)) (* rad (cos sa)))
            sy    (+ (float (cadr ctr)) (* rad (sin sa)))
            bulge (- bulge)
      )
    )
    (progn
      (setq sx (+ (float (car ctr)) (* rad (cos a1)))
            sy (+ (float (cadr ctr)) (* rad (sin a1)))
      )
    )
  )
  (list (list sx sy) bulge)
)

(defun sds:hatchb-extract-loops (ed / pair code val seen-boundary done
                                    expected-loops path-type mode rem-count
                                    cur-loop loops valid-loops edge-active
                                    edge-type e-pt10 e-rad e-a1 e-a2 e-ccw
                                    vlist sds:hatchb-finish-edge sds:hatchb-finish-loop)
  (defun sds:hatchb-finish-edge ()
    (cond
      ((and (= edge-type 1) (listp e-pt10) (>= (length e-pt10) 2))
        (setq cur-loop
          (cons (list (list (float (car e-pt10)) (float (cadr e-pt10))) 0.0) cur-loop)
        )
      )
      ((and (= edge-type 2) (listp e-pt10) (>= (length e-pt10) 2)
            (numberp e-rad) (numberp e-a1) (numberp e-a2))
        (setq cur-loop
          (cons
            (sds:hatchb-arc-vertex e-pt10 e-rad e-a1 e-a2 (if (numberp e-ccw) e-ccw 1))
            cur-loop
          )
        )
      )
    )
    (setq edge-active nil
          edge-type   nil
          e-pt10      nil
          e-rad       nil
          e-a1        nil
          e-a2        nil
          e-ccw       nil
    )
  )

  (defun sds:hatchb-finish-loop ()
    (if (and (= mode 'EDGE) edge-active)
      (sds:hatchb-finish-edge)
    )
    (if cur-loop
      (progn
        (setq vlist (reverse cur-loop))
        (if (and (> (length vlist) 3)
                 (equal (car (car vlist)) (car (last vlist)) 1.0e-8))
          (setq vlist (sds:hatchb-drop-last vlist))
        )
        (setq loops (cons vlist loops))
      )
    )
    (setq cur-loop    nil
          mode        nil
          rem-count   0
          path-type   nil
          edge-active nil
    )
  )

  (setq seen-boundary  nil
        done           nil
        expected-loops nil
        path-type      nil
        mode           nil
        rem-count      0
        cur-loop       nil
        loops          nil
        edge-active    nil
  )

  (while (and ed (not done))
    (setq pair (car ed)
          code (car pair)
          val  (cdr pair)
          ed   (cdr ed)
    )
    (cond
      ((= code 91)
        (setq expected-loops val
              seen-boundary  T
        )
      )
      ((= code 92)
        (if mode (sds:hatchb-finish-loop))
        (setq seen-boundary T
              path-type     val
        )
      )
      ((= code 93)
        (if mode (sds:hatchb-finish-loop))
        (setq seen-boundary T
              rem-count     val
              mode          (if (and (numberp path-type) (= 0 (logand path-type 2)))
                              'EDGE
                              'POLY
                            )
        )
      )
      ((= code 97)
        (if mode (sds:hatchb-finish-loop))
        (if (and (numberp expected-loops) (>= (length loops) expected-loops))
          (setq done T)
        )
      )
      ((and seen-boundary (or (= code 75) (= code 98)))
        (if mode (sds:hatchb-finish-loop))
        (setq done T)
      )
      ((= mode 'POLY)
        (cond
          ((and (= code 10) (> rem-count 0) (listp val) (>= (length val) 2))
            (setq cur-loop
                    (cons (list (list (float (car val)) (float (cadr val))) 0.0) cur-loop)
                  rem-count (1- rem-count)
            )
          )
          ((and (= code 42) cur-loop (numberp val))
            (setq cur-loop
              (cons (list (car (car cur-loop)) (float val)) (cdr cur-loop))
            )
          )
        )
      )
      ((= mode 'EDGE)
        (cond
          ((= code 72)
            (if edge-active (sds:hatchb-finish-edge))
            (if (> rem-count 0)
              (setq edge-active T
                    edge-type   val
                    rem-count   (1- rem-count)
                    e-pt10      nil
                    e-rad       nil
                    e-a1        nil
                    e-a2        nil
                    e-ccw       nil
              )
            )
          )
          (edge-active
            (cond
              ((and (= code 10) (not e-pt10)) (setq e-pt10 val))
              ((and (= code 40) (not e-rad))  (setq e-rad val))
              ((and (= code 50) (not e-a1))   (setq e-a1 val))
              ((and (= code 51) (not e-a2))   (setq e-a2 val))
              ((and (= code 73) (not e-ccw))  (setq e-ccw val))
            )
          )
          ((and (= code 10) (> rem-count 0) (listp val) (>= (length val) 2))
            (setq cur-loop
                    (cons (list (list (float (car val)) (float (cadr val))) 0.0) cur-loop)
                  rem-count (1- rem-count)
            )
          )
        )
      )
    )
  )

  (if mode (sds:hatchb-finish-loop))

  (setq valid-loops nil)
  (foreach vlist (reverse loops)
    (if (>= (length vlist) 3)
      (setq valid-loops (cons vlist valid-loops))
    )
  )
  (reverse valid-loops)
)

(defun sds:hatchb-make-lwpoly (vlist lay elev norm / dxf v pt bulge)
  (setq dxf
    (list
      (cons 0 "LWPOLYLINE")
      (cons 100 "AcDbEntity")
      (cons 8 lay)
      (cons 100 "AcDbPolyline")
      (cons 90 (length vlist))
      (cons 70 1)
    )
  )
  (if (and (numberp elev) (/= elev 0.0))
    (setq dxf (append dxf (list (cons 38 (float elev)))))
  )
  (foreach v vlist
    (setq pt    (car v)
          bulge (cadr v)
          dxf   (append dxf (list (cons 10 pt)))
    )
    (if (and (numberp bulge) (/= bulge 0.0))
      (setq dxf (append dxf (list (cons 42 (float bulge)))))
    )
  )
  (if (and (listp norm) (= (length norm) 3))
    (setq dxf (append dxf (list (cons 210 norm))))
  )
  (entmakex dxf)
)

(defun C:SDSHATCHB ( / *error* old-cmdecho undo-flag sel ent ed etype lay
                       hdr10 elev norm loops vlist created sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (member (strcase msg) '("FUNCTION CANCELLED" "QUIT / EXIT ABORT" "CONSOLE BREAK"))))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO"))
  (if old-cmdecho (setvar "CMDECHO" 0))
  (setq undo-flag nil)

  (setq sel (entsel "\nSelect HATCH entity to recreate boundary: "))
  (cond
    ((not sel)
      (princ "\nNo object selected.")
    )
    (T
      (setq ent   (car sel)
            ed    (entget ent)
            etype (cdr (assoc 0 ed))
      )
      (cond
        ((/= etype "HATCH")
          (princ "\nSelected object is not a HATCH.")
        )
        (T
          (setq lay   (cdr (assoc 8 ed))
                hdr10 (cdr (assoc 10 ed))
                elev  (if (and (listp hdr10) (numberp (caddr hdr10))) (float (caddr hdr10)) 0.0)
                norm  (cdr (assoc 210 ed))
                loops (sds:hatchb-extract-loops ed)
          )
          (if (not loops)
            (princ "\nHATCH has fewer than 3 valid boundary vertices; no boundary created.")
            (progn
              (vla-StartUndoMark sds-undo-doc)
              (setq undo-flag T
                    created   0
              )
              (foreach vlist loops
                (if (sds:hatchb-make-lwpoly vlist lay elev norm)
                  (setq created (1+ created))
                )
              )
              (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
              (setq undo-flag nil)
              (princ
                (strcat "\nCreated " (itoa created) " closed boundary polyline(s) on layer \"" lay "\".")
              )
            )
          )
        )
      )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
