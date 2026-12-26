;;; SDSOPENPL.lsp — Find nearly-closed polylines missing their closed flag
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:openpl-vertices (ed / verts item)
  (setq verts '())
  (foreach item ed
    (if (= (car item) 10)
      (setq verts (cons (list (float (cadr item)) (float (caddr item))) verts))
    )
  )
  (reverse verts)
)

(defun C:SDSOPENPL (/ *error* oldCmdEcho curTab closeTol en ed etype tabName
                      flg verts nVerts gap outSS totalPl closedPl openCorridorPl
                      coincCnt nearCnt detailLog item shown)
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSOPENPL] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq curTab         (strcase (getvar "CTAB"))
        closeTol       0.5
        outSS          (ssadd)
        totalPl        0
        closedPl       0
        openCorridorPl 0
        coincCnt       0
        nearCnt        0
        detailLog      '()
        en             (entnext)
  )

  (while en
    (setq ed (entget en))
    (if ed
      (progn
        (setq etype   (cdr (assoc 0 ed))
              tabName (strcase (cond ((cdr (assoc 410 ed))) (T "MODEL")))
        )
        (if (and (= tabName curTab) (= etype "LWPOLYLINE"))
          (progn
            (setq totalPl (1+ totalPl)
                  flg     (cond ((cdr (assoc 70 ed))) (T 0))
            )
            (if (= 1 (logand 1 flg))
              (setq closedPl (1+ closedPl))
              (progn
                (setq verts  (sds:openpl-vertices ed)
                      nVerts (length verts)
                )
                (if (>= nVerts 3)
                  (progn
                    (setq gap (distance (car verts) (last verts)))
                    (if (<= gap closeTol)
                      (progn
                        (if (not (ssmemb en outSS))
                          (ssadd en outSS)
                        )
                        (if (<= gap 1e-4)
                          (setq coincCnt (1+ coincCnt))
                          (setq nearCnt (1+ nearCnt))
                        )
                        (setq detailLog
                          (cons (list (cond ((cdr (assoc 5 ed))) (T "?"))
                                      (cond ((cdr (assoc 8 ed))) (T "0"))
                                      nVerts
                                      gap
                                      (if (<= gap 1e-4) "Coincident ends" "Near-closed gap"))
                                detailLog
                          )
                        )
                      )
                      (setq openCorridorPl (1+ openCorridorPl))
                    )
                  )
                  (setq openCorridorPl (1+ openCorridorPl))
                )
              )
            )
          )
        )
      )
    )
    (setq en (entnext en))
  )

  (princ "\n========================================================")
  (princ (strcat "\n[SDSOPENPL] Unflagged Nearly-Closed Polyline QA — Space: " curTab))
  (princ "\n--------------------------------------------------------")
  (princ (strcat "\n  LWPOLYLINEs scanned  : " (itoa totalPl)
                 " (Properly closed: " (itoa closedPl)
                 ", Open corridor: " (itoa openCorridorPl) ")"))
  (princ (strcat "\n  Gap check tolerance  : <= " (rtos closeTol 2 3) " (>= 3 vertices)"))
  (princ (strcat "\n  Unflagged polylines  : " (itoa (sslength outSS))
                 " (Coincident ends: " (itoa coincCnt)
                 ", Near-closed: " (itoa nearCnt) ")"))
  (if (> (sslength outSS) 0)
    (progn
      (princ "\n  Flagged polyline details:")
      (setq shown 0)
      (foreach item (reverse detailLog)
        (if (< shown 20)
          (progn
            (setq shown (1+ shown))
            (princ (strcat "\n    #" (itoa shown)
                           " Handle " (nth 0 item)
                           " | Layer " (nth 1 item)
                           " | Verts: " (itoa (nth 2 item))
                           " | End gap = " (rtos (nth 3 item) 2 5)
                           " (" (nth 4 item) ")"))
          )
        )
      )
      (if (> (length detailLog) 20)
        (princ (strcat "\n    ... and " (itoa (- (length detailLog) 20)) " more polyline(s)."))
      )
    )
    (princ "\n  Result: PASS — 0 nearly-closed unflagged polylines found.")
  )
  (princ "\n========================================================")

  (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
  (if (> (sslength outSS) 0)
    (sssetfirst nil outSS)
    (sssetfirst nil nil)
  )
  (princ)
)

(princ)
