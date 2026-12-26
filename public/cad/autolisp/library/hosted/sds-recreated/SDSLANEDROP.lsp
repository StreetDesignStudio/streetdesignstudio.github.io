;;; SDSLANEDROP.lsp — Draw lane-drop merge taper with dotted lane-drop extension skips
;;; Reference: MUTCD 11th Edition (2023) Section 3B.12 (Lane-Reduction Transition Markings)
;;;            L = W*S^2/60 for S <= 40 mph; L = W*S for S >= 45 mph.
;;;            Default values are starting values only — governing agency standards apply.
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:ldrp-curve-p (ent / res)
  (and ent
       (setq res (vl-catch-all-apply 'vlax-curve-getEndParam (list ent)))
       (not (vl-catch-all-error-p res))
       (numberp res)
  )
)

(defun sds:ldrp-eval-offset (ent dist off / param pt deriv dlen nx ny)
  (setq param (vlax-curve-getParamAtDist ent dist))
  (if (null param) (setq param (vlax-curve-getEndParam ent)))
  (setq pt (vlax-curve-getPointAtParam ent param)
        deriv (vlax-curve-getFirstDeriv ent param)
        dlen (sqrt (+ (* (car deriv) (car deriv))
                      (* (cadr deriv) (cadr deriv))
                   )
             )
  )
  (if (> dlen 1e-9)
    (progn
      (setq nx (/ (- (cadr deriv)) dlen)
            ny (/ (car deriv) dlen)
      )
      (list (+ (car pt) (* nx off))
            (+ (cadr pt) (* ny off))
      )
    )
    (list (car pt) (cadr pt))
  )
)

(defun sds:ldrp-make-open-pline (pts / dxf p)
  (if (>= (length pts) 2)
    (progn
      (setq dxf (list (cons 0 "LWPOLYLINE")
                      (cons 100 "AcDbEntity")
                      (cons 100 "AcDbPolyline")
                      (cons 90 (length pts))
                      (cons 70 0)
                )
      )
      (foreach p pts
        (setq dxf (append dxf (list (list 10 (car p) (cadr p)))))
      )
      (entmakex dxf)
    )
  )
)

(defun sds:ldrp-sample-skip (ent d1 d2 / nseg i d pt pts)
  (setq nseg 3
        i 0
        pts nil
  )
  (while (<= i nseg)
    (setq d (+ d1 (* (- d2 d1) (/ (float i) (float nseg))))
          pt (vlax-curve-getPointAtDist ent d)
    )
    (if (null pt) (setq pt (vlax-curve-getEndPoint ent)))
    (setq pts (cons (list (car pt) (cadr pt)) pts)
          i (1+ i)
    )
  )
  (reverse pts)
)

(defun C:SDSLANEDROP (/ *error* old-cmdecho undo-open sel ent total-len
                        pStartU pStart cp d0 spd dropW calcL taperLen d1 i frac d off
                        taper-pts skip-start skip-end s s2 skips sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq old-cmdecho (getvar "CMDECHO")
        undo-open nil
  )
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-open
      (progn
        (setq undo-open nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*,*BREAK*"))
        )
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  ;; Prompt 1: Edge curve
  (setq sel (entsel "\nSelect edge curve: "))
  (cond
    ((not sel)
     (princ "\nNo entity selected.")
    )
    ((not (sds:ldrp-curve-p (setq ent (car sel))))
     (princ "\nSelected entity is not a valid curve.")
    )
    (T
     (setq total-len (vlax-curve-getDistAtParam ent (vlax-curve-getEndParam ent)))
     (if (or (not (numberp total-len)) (<= total-len 1e-6))
       (princ "\nSelected curve has zero length.")
       (progn
         ;; Prompt 2: Taper start point (immediately converted from UCS to WCS)
         (setq pStartU (getpoint "\nSpecify taper start point near curve: "))
         (if (not pStartU)
           (princ "\nTaper start point not specified; command cancelled.")
           (progn
             (setq pStart (trans pStartU 1 0))
             ;; Prompt 3: Design/posted speed S (mph)
             (setq spd (getreal "\nDesign or posted speed S in mph <35.0>: "))
             (if (null spd) (setq spd 35.0))
             (if (<= spd 0.0)
               (princ "\nDesign/posted speed must be positive.")
               (progn
                 ;; Prompt 4: Signed lateral drop width W (+Left / -Right)
                 (setq dropW (getreal "\nSigned lateral drop width W (+Left / -Right) <-11.0>: "))
                 (if (null dropW) (setq dropW -11.0))
                 (if (<= (abs dropW) 1e-6)
                   (princ "\nDrop width must be non-zero.")
                   (progn
                     (cond
                       ((<= spd 40.0)
                        (setq calcL (/ (* (abs dropW) spd spd) 60.0))
                       )
                       ((>= spd 45.0)
                        (setq calcL (* (abs dropW) spd))
                       )
                       (T
                        (setq calcL (* (abs dropW) spd))
                        (princ
                          (strcat
                            "\nNote: Speed " (rtos spd 2 1)
                            " mph is between MUTCD Section 3B.12 formula tiers (<=40 mph uses WS^2/60; >=45 mph uses WS). "
                            "Using conservative L = W*S = " (rtos calcL 2 2) " ft."
                          )
                        )
                       )
                     )
                     ;; Prompt 5: Taper length override <calcL>
                     (setq taperLen (getreal (strcat "\nTaper length override in ft <" (rtos calcL 2 2) ">: ")))
                     (if (null taperLen) (setq taperLen calcL))
                     (if (<= taperLen 0.0)
                       (princ "\nTaper length must be positive.")
                       (progn
                         (setq cp (vlax-curve-getClosestPointTo ent pStart)
                               d0 (vlax-curve-getDistAtPoint ent cp)
                               d1 (min total-len (+ d0 taperLen))
                         )
                         (if (<= (- d1 d0) 1e-4)
                           (princ "\nStart point is at the end of the curve; no room for taper.")
                           (progn
                             (setq i 0
                                   taper-pts nil
                             )
                             (while (< i 12)
                               (setq frac (/ (float i) 11.0)
                                     d (+ d0 (* frac (- d1 d0)))
                                     off (* frac dropW)
                                     taper-pts (cons (sds:ldrp-eval-offset ent d off) taper-pts)
                                     i (1+ i)
                               )
                             )
                             (setq taper-pts (reverse taper-pts))
                             (if (>= d0 12.0)
                               (setq skip-start (max 0.0 (- d0 60.0))
                                     skip-end d0
                               )
                               (setq skip-start d0
                                     skip-end (+ d0 (* 0.5 (- d1 d0)))
                               )
                             )
                             (setvar "CMDECHO" 0)
                             (vla-StartUndoMark sds-undo-doc)
                             (setq undo-open T
                                   skips 0
                             )
                             (sds:ldrp-make-open-pline taper-pts)
                             (setq s skip-start)
                             (while (< s skip-end)
                               (setq s2 (min (+ s 3.0) skip-end))
                               (if (> (- s2 s) 0.1)
                                 (progn
                                   (sds:ldrp-make-open-pline (sds:ldrp-sample-skip ent s s2))
                                   (setq skips (1+ skips))
                                 )
                               )
                               (setq s (+ s 12.0))
                             )
                             (if undo-open
                               (progn
                                 (setq undo-open nil)
                                 (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                               )
                             )
                             (princ
                               (strcat
                                 "\nCreated MUTCD Sec. 3B.12 lane-drop merge taper (S="
                                 (rtos spd 2 1) " mph, W=" (rtos dropW 2 2)
                                 " ft, L=" (rtos (- d1 d0) 2 2) " ft) and "
                                 (itoa skips) " extension skip(s)."
                               )
                             )
                           )
                         )
                       )
                     )
                   )
                 )
               )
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
