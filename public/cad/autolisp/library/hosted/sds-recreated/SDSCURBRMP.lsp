;;; SDSCURBRMP.lsp — Draw 2D curb ramp schematic footprint with flared wings and warning pad
;;; Reference: 2010 ADA Standards §§405.2, 406.1, 406.3 & PROWAG R304.2.1
;;; Note: Produces a 2D curb ramp schematic footprint only (not a compliant design —
;;;       field grades, cross-slopes, and governing agency standards apply).
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:crmp-pt2d (p)
  (list (float (car p)) (float (cadr p)))
)

(defun sds:crmp-uv (org u v x y)
  (list (+ (car org) (* (car u) x) (* (car v) y))
        (+ (cadr org) (* (cadr u) x) (* (cadr v) y))
  )
)

(defun sds:crmp-make-closed-pline (pts / dxf p)
  (setq dxf (list (cons 0 "LWPOLYLINE")
                  (cons 100 "AcDbEntity")
                  (cons 100 "AcDbPolyline")
                  (cons 90 (length pts))
                  (cons 70 1)
            )
  )
  (foreach p pts
    (setq dxf (append dxf (list (list 10 (car p) (cadr p)))))
  )
  (entmakex dxf)
)

(defun C:SDSCURBRMP (/ *error* old-cmdecho undo-open pCu pDirU pSideU pC pDir pSide
                       dx dy dlen u v dot-side curbH minRunL minFlareW
                       rw rl fw runSlopePct flareSlopePct hrw dws sds-undo-doc)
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

  ;; Prompts 1-3: Orientation points (immediately converted from UCS to WCS)
  (setq pCu (getpoint "\nSpecify curb throat center point: "))
  (if pCu
    (progn
      (setq pC (trans pCu 1 0)
            pDirU (getpoint pCu "\nSpecify curb direction point: ")
      )
      (if pDirU
        (progn
          (setq pDir (trans pDirU 1 0)
                pSideU (getpoint pCu "\nPick point on sidewalk side: ")
          )
          (if pSideU (setq pSide (trans pSideU 1 0)))
        )
      )
    )
  )

  (if (and pC pDir pSide)
    (progn
      (setq pC (sds:crmp-pt2d pC)
            pDir (sds:crmp-pt2d pDir)
            pSide (sds:crmp-pt2d pSide)
            dx (- (car pDir) (car pC))
            dy (- (cadr pDir) (cadr pC))
            dlen (sqrt (+ (* dx dx) (* dy dy)))
      )
      (if (<= dlen 1e-6)
        (princ "\nCurb center and direction points must not coincide.")
        (progn
          (setq u (list (/ dx dlen) (/ dy dlen))
                v (list (- (cadr u)) (car u))
                dot-side (+ (* (- (car pSide) (car pC)) (car v))
                            (* (- (cadr pSide) (cadr pC)) (cadr v))
                         )
          )
          (if (<= (abs dot-side) 1e-6)
            (princ "\nSidewalk side point cannot lie on the curb line.")
            (progn
              (if (< dot-side 0.0)
                (setq v (list (- (car v)) (- (cadr v))))
              )
              ;; Prompt 4: Curb height in inches
              (setq curbH (getreal "\nCurb height in inches <6.0>: "))
              (if (null curbH) (setq curbH 6.0))
              (if (<= curbH 0.0)
                (princ "\nCurb height must be positive.")
                (progn
                  (setq minRunL (/ (/ curbH 12.0) (/ 1.0 12.0))
                        minFlareW (/ (/ curbH 12.0) 0.10)
                  )
                  ;; Prompt 5: Ramp width
                  (setq rw (getreal "\nRamp width in ft <4.0>: "))
                  (if (null rw) (setq rw 4.0))
                  ;; Prompt 6: Ramp running length
                  (setq rl (getreal (strcat "\nRamp running length in ft <" (rtos minRunL 2 2) ">: ")))
                  (if (null rl) (setq rl minRunL))
                  ;; Prompt 7: Side flare width
                  (setq fw (getreal (strcat "\nSide flare width in ft <" (rtos minFlareW 2 2) ">: ")))
                  (if (null fw) (setq fw minFlareW))

                  (if (or (<= rw 0.0) (<= rl 0.0) (<= fw 0.0))
                    (princ "\nRamp width, length, and flare width must all be positive.")
                    (progn
                      (setq runSlopePct (* 100.0 (/ (/ curbH 12.0) rl))
                            flareSlopePct (* 100.0 (/ (/ curbH 12.0) fw))
                            hrw (* 0.5 rw)
                            dws (min 2.0 (* 0.5 rl))
                      )
                      (if (< rl (- minRunL 1e-4))
                        (princ
                          (strcat
                            "\nWARNING: Ramp running slope " (rtos runSlopePct 2 2)
                            "% exceeds 8.33% (1:12) ADA/PROWAG maximum for a "
                            (rtos curbH 2 2) " in curb (flat-grade min running length = "
                            (rtos minRunL 2 2) " ft)."
                          )
                        )
                      )
                      (if (< fw (- minFlareW 1e-4))
                        (princ
                          (strcat
                            "\nWARNING: Side flare slope " (rtos flareSlopePct 2 2)
                            "% exceeds 10.0% (1:10) ADA/PROWAG maximum for a "
                            (rtos curbH 2 2) " in curb (flat-grade min flare width = "
                            (rtos minFlareW 2 2) " ft)."
                          )
                        )
                      )
                      (setvar "CMDECHO" 0)
                      (vla-StartUndoMark sds-undo-doc)
                      (setq undo-open T)
                      ;; 1. Ramp panel
                      (sds:crmp-make-closed-pline
                        (list (sds:crmp-uv pC u v (- hrw) 0.0)
                              (sds:crmp-uv pC u v hrw 0.0)
                              (sds:crmp-uv pC u v hrw rl)
                              (sds:crmp-uv pC u v (- hrw) rl)
                        )
                      )
                      ;; 2. Detectable warning strip
                      (sds:crmp-make-closed-pline
                        (list (sds:crmp-uv pC u v (- hrw) 0.0)
                              (sds:crmp-uv pC u v hrw 0.0)
                              (sds:crmp-uv pC u v hrw dws)
                              (sds:crmp-uv pC u v (- hrw) dws)
                        )
                      )
                      ;; 3. Left triangular side flare
                      (sds:crmp-make-closed-pline
                        (list (sds:crmp-uv pC u v (- (- hrw) fw) 0.0)
                              (sds:crmp-uv pC u v (- hrw) 0.0)
                              (sds:crmp-uv pC u v (- hrw) rl)
                        )
                      )
                      ;; 4. Right triangular side flare
                      (sds:crmp-make-closed-pline
                        (list (sds:crmp-uv pC u v hrw 0.0)
                              (sds:crmp-uv pC u v (+ hrw fw) 0.0)
                              (sds:crmp-uv pC u v hrw rl)
                        )
                      )
                      (if undo-open
                        (progn
                          (setq undo-open nil)
                          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                        )
                      )
                      (princ
                        (strcat
                          "\nCreated 2D curb ramp schematic footprint (W=" (rtos rw 2 2)
                          " ft, L=" (rtos rl 2 2) " ft [" (rtos runSlopePct 2 2)
                          "%], flare=" (rtos fw 2 2) " ft [" (rtos flareSlopePct 2 2)
                          "%]) - not a compliant design; field grades and agency standards govern."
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
    (princ "\nPoints incomplete; command cancelled.")
  )
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
