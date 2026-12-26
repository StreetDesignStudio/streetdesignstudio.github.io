;;; SDSMINRAD.lsp — Check curb return arcs and polyline bulges against minimum design radius
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:minrad-pl-bulges (ed / verts curPt curBulge item isClosed n segCnt i p1 p2 b chord halfAng sinHalf rad curvedCnt results)
  (setq verts    '()
        curPt    nil
        curBulge 0.0
  )
  (foreach item ed
    (cond
      ((= (car item) 10)
        (if curPt
          (setq verts (cons (cons curPt curBulge) verts))
        )
        (setq curPt    (list (float (cadr item)) (float (caddr item)))
              curBulge 0.0
        )
      )
      ((= (car item) 42)
        (setq curBulge (float (cdr item)))
      )
    )
  )
  (if curPt
    (setq verts (cons (cons curPt curBulge) verts))
  )
  (setq verts     (reverse verts)
        n         (length verts)
        isClosed  (= 1 (logand 1 (cond ((cdr (assoc 70 ed))) (T 0))))
        segCnt    (if (< n 2) 0 (if isClosed n (1- n)))
        curvedCnt 0
        results   '()
        i         0
  )
  (while (< i segCnt)
    (setq p1 (car (nth i verts))
          b  (abs (cdr (nth i verts)))
          p2 (car (nth (rem (1+ i) n) verts))
    )
    (if (> b 1e-9)
      (progn
        (setq curvedCnt (1+ curvedCnt)
              chord     (distance p1 p2)
        )
        (if (> chord 1e-9)
          (progn
            ;; Bulge b = tan(theta/4) => R = chord / (2 * sin(2 * atan(|b|)))
            (setq halfAng (* 2.0 (atan b))
                  sinHalf (sin halfAng)
            )
            (if (> (abs sinHalf) 1e-12)
              (progn
                (setq rad (/ chord (* 2.0 (abs sinHalf))))
                (setq results (cons (list (1+ i) rad) results))
              )
            )
          )
        )
      )
    )
    (setq i (1+ i))
  )
  (list curvedCnt (reverse results))
)

(defun C:SDSMINRAD (/ *error* oldCmdEcho ss rawMin minRad outSS
                      idx nEnts en ed etype handle layer r
                      arcCnt plCnt straightPlCnt curvedSegCnt
                      plInfo plCurved plRads segHit minPlRad violLog
                      segEntry item shown)
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSMINRAD] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (princ "\n[SDSMINRAD] Select ARC and LWPOLYLINE curb returns to audit:")
  (setq ss (ssget '((0 . "ARC,LWPOLYLINE"))))

  (cond
    ((or (null ss) (= (sslength ss) 0))
      (princ "\n[SDSMINRAD] No arcs or polylines selected. Audit cancelled.")
      (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
      (sssetfirst nil nil)
    )
    (T
      (setq rawMin (getreal "\nMinimum allowed design radius > 0 <15.0>: "))
      (setq minRad (if (null rawMin) 15.0 (float rawMin)))
      (if (<= minRad 0.0)
        (progn
          (princ "\n[SDSMINRAD] Invalid minimum radius: value must be greater than 0.")
          (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
          (sssetfirst nil nil)
        )
        (progn
          (setq outSS         (ssadd)
                nEnts         (sslength ss)
                idx           0
                arcCnt        0
                plCnt         0
                straightPlCnt 0
                curvedSegCnt  0
                violLog       '()
          )
          (while (< idx nEnts)
            (setq en     (ssname ss idx)
                  ed     (entget en)
                  etype  (cdr (assoc 0 ed))
                  handle (cond ((cdr (assoc 5 ed))) (T "?"))
                  layer  (cond ((cdr (assoc 8 ed))) (T "0"))
            )
            (cond
              ((= etype "ARC")
                (setq arcCnt (1+ arcCnt)
                      r      (cdr (assoc 40 ed))
                )
                (if (and (numberp r) (< (float r) (- minRad 1e-6)))
                  (progn
                    (if (not (ssmemb en outSS))
                      (ssadd en outSS)
                    )
                    (setq violLog (cons (list handle "ARC" layer (float r) "arc") violLog))
                  )
                )
              )
              ((= etype "LWPOLYLINE")
                (setq plCnt    (1+ plCnt)
                      plInfo   (sds:minrad-pl-bulges ed)
                      plCurved (car plInfo)
                      plRads   (cadr plInfo)
                )
                (if (= plCurved 0)
                  (setq straightPlCnt (1+ straightPlCnt))
                  (progn
                    (setq curvedSegCnt (+ curvedSegCnt plCurved)
                          segHit       nil
                          minPlRad     nil
                    )
                    (foreach segEntry plRads
                      (setq r (cadr segEntry))
                      (if (< r (- minRad 1e-6))
                        (progn
                          (setq segHit T)
                          (if (or (null minPlRad) (< r minPlRad))
                            (setq minPlRad r)
                          )
                          (setq violLog
                            (cons (list handle
                                        "LWPOLYLINE"
                                        layer
                                        r
                                        (strcat "seg #" (itoa (car segEntry))))
                                  violLog
                            )
                          )
                        )
                      )
                    )
                    (if (and segHit (not (ssmemb en outSS)))
                      (ssadd en outSS)
                    )
                  )
                )
              )
            )
            (setq idx (1+ idx))
          )

          (setq violLog (reverse violLog))

          (princ "\n========================================================")
          (princ "\n[SDSMINRAD] Minimum Design Radius QA Audit")
          (princ "\n--------------------------------------------------------")
          (princ (strcat "\n  Min allowed radius  : " (rtos minRad 2 4)))
          (princ (strcat "\n  Entities audited    : " (itoa (+ arcCnt plCnt))
                         " (ARC: " (itoa arcCnt)
                         ", LWPOLYLINE: " (itoa plCnt)
                         " [" (itoa straightPlCnt) " straight skipped, "
                         (itoa curvedSegCnt) " curved segs])"))
          (princ (strcat "\n  Violating entities  : " (itoa (sslength outSS))
                         " (" (itoa (length violLog)) " sub-minimum curve(s))"))
          (if (> (length violLog) 0)
            (progn
              (princ "\n  Sub-minimum radius violations:")
              (setq shown 0)
              (foreach item violLog
                (if (< shown 25)
                  (progn
                    (setq shown (1+ shown))
                    (princ (strcat "\n    #" (itoa shown)
                                   " Handle " (nth 0 item)
                                   " | " (nth 1 item) " (" (nth 4 item) ")"
                                   " | Layer " (nth 2 item)
                                   " | R = " (rtos (nth 3 item) 2 4)
                                   " (short by " (rtos (- minRad (nth 3 item)) 2 4) ")"))
                  )
                )
              )
              (if (> (length violLog) 25)
                (princ (strcat "\n    ... and " (itoa (- (length violLog) 25)) " additional curve violation(s)."))
              )
            )
            (princ "\n  Result: PASS — All arcs and polyline bulges meet minimum radius.")
          )
          (princ "\n========================================================")

          (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
          (if (> (sslength outSS) 0)
            (sssetfirst nil outSS)
            (sssetfirst nil nil)
          )
        )
      )
    )
  )
  (princ)
)

(princ)
