;;; SDSMINLANE.lsp — Check street cross-section lane widths against minimum standard width
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:minlane-pt2d (pt)
  (list (float (car pt)) (float (cadr pt)))
)

(defun sds:minlane-pl-segments (ed / verts item isClosed n segCnt i segs)
  (setq verts '())
  (foreach item ed
    (if (= (car item) 10)
      (setq verts (cons (list (float (cadr item)) (float (caddr item))) verts))
    )
  )
  (setq verts    (reverse verts)
        n        (length verts)
        isClosed (= 1 (logand 1 (cond ((cdr (assoc 70 ed))) (T 0))))
        segCnt   (if (< n 2) 0 (if isClosed n (1- n)))
        segs     '()
        i        0
  )
  (while (< i segCnt)
    (setq segs (cons (list (nth i verts) (nth (rem (1+ i) n) verts)) segs)
          i    (1+ i)
    )
  )
  (reverse segs)
)

(defun sds:minlane-dedup-hits (sortedHits tol / unique prevD h)
  (setq unique '()
        prevD  nil
  )
  (foreach h sortedHits
    (if (or (null prevD) (> (- (car h) prevD) tol))
      (progn
        (setq unique (cons h unique)
              prevD  (car h)
        )
      )
    )
  )
  (reverse unique)
)

(defun C:SDSMINLANE (/ *error* oldCmdEcho p1 p2 p1_2d p2_2d secLen ss rawMin minLaneW
                       idx nEnts en ed etype handle layer s1 s2 segs seg ip hits
                       sortedHits uniqueHits nCross laneCnt violCnt minW maxW
                       i hA hB w status)
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSMINLANE] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq p1 (getpoint "\nCross-section start point: "))
  (cond
    ((null p1)
      (princ "\n[SDSMINLANE] Cancelled — no cross-section start point specified.")
    )
    (T
      (setq p2 (getpoint p1 "\nCross-section end point: "))
      (cond
        ((null p2)
          (princ "\n[SDSMINLANE] Cancelled — no cross-section end point specified.")
        )
        (T
          (setq p1_2d  (sds:minlane-pt2d (trans p1 1 0))
                p2_2d  (sds:minlane-pt2d (trans p2 1 0))
                secLen (distance p1_2d p2_2d)
          )
          (if (<= secLen 1e-6)
            (princ "\n[SDSMINLANE] Invalid cross-section: start and end points are coincident.")
            (progn
              (princ "\n[SDSMINLANE] Select lane/curb LINE and LWPOLYLINE entities:")
              (setq ss (ssget '((0 . "LINE,LWPOLYLINE"))))
              (if (or (null ss) (= (sslength ss) 0))
                (princ "\n[SDSMINLANE] No lane or curb curves selected. Audit cancelled.")
                (progn
                  (setq rawMin (getreal "\nMinimum allowed lane width > 0 <10.0>: "))
                  (setq minLaneW (if (null rawMin) 10.0 (float rawMin)))
                  (if (<= minLaneW 0.0)
                    (princ "\n[SDSMINLANE] Invalid minimum lane width: must be greater than 0.")
                    (progn
                      (setq nEnts (sslength ss)
                            idx   0
                            hits  '()
                      )
                      (while (< idx nEnts)
                        (setq en     (ssname ss idx)
                              ed     (entget en)
                              etype  (cdr (assoc 0 ed))
                              handle (cond ((cdr (assoc 5 ed))) (T "?"))
                              layer  (cond ((cdr (assoc 8 ed))) (T "0"))
                        )
                        (cond
                          ((= etype "LINE")
                            (setq s1 (cdr (assoc 10 ed))
                                  s2 (cdr (assoc 11 ed))
                            )
                            (if (and s1 s2)
                              (progn
                                (setq ip (inters p1_2d p2_2d (sds:minlane-pt2d s1) (sds:minlane-pt2d s2) T))
                                (if ip
                                  (setq hits (cons (list (distance p1_2d ip) ip layer handle) hits))
                                )
                              )
                            )
                          )
                          ((= etype "LWPOLYLINE")
                            (setq segs (sds:minlane-pl-segments ed))
                            (foreach seg segs
                              (setq ip (inters p1_2d p2_2d (car seg) (cadr seg) T))
                              (if ip
                                (setq hits (cons (list (distance p1_2d ip) ip layer handle) hits))
                              )
                            )
                          )
                        )
                        (setq idx (1+ idx))
                      )

                      (setq sortedHits (vl-sort hits (function (lambda (a b) (< (car a) (car b)))))
                            uniqueHits (sds:minlane-dedup-hits sortedHits 1e-4)
                            nCross     (length uniqueHits)
                      )

                      (princ "\n========================================================")
                      (princ "\n[SDSMINLANE] Cross-Section Minimum Lane Width QA Audit")
                      (princ "\n--------------------------------------------------------")
                      (princ (strcat "\n  Section span length : " (rtos secLen 2 3)))
                      (princ (strcat "\n  Min allowed width   : " (rtos minLaneW 2 3)))
                      (princ (strcat "\n  Unique crossings    : " (itoa nCross)))

                      (if (< nCross 2)
                        (princ "\n  Result: INSUFFICIENT CROSSINGS — fewer than 2 curve intersections found (0 violations).")
                        (progn
                          (setq laneCnt (1- nCross)
                                violCnt 0
                                minW    nil
                                maxW    nil
                                i       0
                          )
                          (princ "\n  Lane span widths along cross-section:")
                          (while (< i laneCnt)
                            (setq hA (nth i uniqueHits)
                                  hB (nth (1+ i) uniqueHits)
                                  w  (- (car hB) (car hA))
                            )
                            (if (or (null minW) (< w minW)) (setq minW w))
                            (if (or (null maxW) (> w maxW)) (setq maxW w))
                            (if (< w (- minLaneW 1e-6))
                              (progn
                                (setq violCnt (1+ violCnt)
                                      status  "BELOW MIN"
                                )
                              )
                              (setq status "OK")
                            )
                            (princ (strcat "\n    Lane #" (itoa (1+ i))
                                           " [Offset " (rtos (car hA) 2 3) " -> " (rtos (car hB) 2 3) "]"
                                           " | Width = " (rtos w 2 3)
                                           " | " status
                                           " (" (caddr hA) " / " (caddr hB) ")"))
                            (setq i (1+ i))
                          )
                          (princ "\n--------------------------------------------------------")
                          (princ (strcat "\n  Total lane spans    : " (itoa laneCnt)
                                         " | Min: " (rtos minW 2 3)
                                         " | Max: " (rtos maxW 2 3)))
                          (princ (strcat "\n  Total violations    : " (itoa violCnt)))
                          (if (= violCnt 0)
                            (princ "\n  Result: PASS — All measured lane spans meet standard minimum width.")
                            (princ (strcat "\n  Result: REVIEW REQUIRED — " (itoa violCnt) " lane span(s) BELOW MIN."))
                          )
                        )
                      )
                      (princ "\n========================================================")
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

  (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
  (sssetfirst nil nil)
  (princ)
)

(princ)
