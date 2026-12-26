;;; SDSGAPCHK.lsp — Find tiny open gaps between nearly-touching linework endpoints
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:gapchk-pl-endpoints (ed / isClosed elev verts item pFirst pLast)
  (setq isClosed (= 1 (logand 1 (cond ((cdr (assoc 70 ed))) (T 0)))))
  (if isClosed
    nil
    (progn
      (setq elev  (float (cond ((cdr (assoc 38 ed))) (T 0.0)))
            verts '()
      )
      (foreach item ed
        (if (= (car item) 10)
          (setq verts (cons (list (float (cadr item)) (float (caddr item)) elev) verts))
        )
      )
      (setq verts (reverse verts))
      (if (>= (length verts) 2)
        (progn
          (setq pFirst (car verts)
                pLast  (last verts)
          )
          (list pFirst pLast)
        )
        nil
      )
    )
  )
)

(defun sds:gapchk-pt3d (pt)
  (list (float (car pt))
        (float (cadr pt))
        (if (caddr pt) (float (caddr pt)) 0.0)
  )
)

(defun sds:gapchk-midpoint (pA pB)
  (list (* 0.5 (+ (car pA) (car pB)))
        (* 0.5 (+ (cadr pA) (cadr pB)))
        (* 0.5 (+ (caddr pA) (caddr pB)))
  )
)

(defun sds:gapchk-mid-dup-p (mid markedMids dedupTol / found m)
  (setq found nil)
  (foreach m markedMids
    (if (and (not found) (<= (distance mid m) dedupTol))
      (setq found T)
    )
  )
  found
)

(defun C:SDSGAPCHK (/ *error* oldCmdEcho undoOpen ss rawTol gapTol
                      idx nEnts en ed etype handle pts p1 p2
                      lineCnt openPlCnt closedPlCnt endpoints
                      i j nPts recA recB d mid markedMids gaps
                      rad createdCnt minGap maxGap shown item sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if undoOpen
      (progn
        (setq undoOpen nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSGAPCHK] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO")
        undoOpen   nil
  )
  (setvar "CMDECHO" 0)

  (princ "\n[SDSGAPCHK] Select LINE and open LWPOLYLINE curves to check for endpoint gaps:")
  (setq ss (ssget '((0 . "LINE,LWPOLYLINE"))))

  (cond
    ((or (null ss) (= (sslength ss) 0))
      (princ "\n[SDSGAPCHK] No curves selected. Audit cancelled.")
    )
    (T
      (setq rawTol (getreal "\nMaximum gap tolerance > 0 <0.25>: "))
      (setq gapTol (if (null rawTol) 0.25 (float rawTol)))
      (if (<= gapTol 0.0)
        (princ "\n[SDSGAPCHK] Invalid tolerance: value must be greater than 0.")
        (progn
          (setq nEnts       (sslength ss)
                idx         0
                lineCnt     0
                openPlCnt   0
                closedPlCnt 0
                endpoints   '()
          )
          (while (< idx nEnts)
            (setq en     (ssname ss idx)
                  ed     (entget en)
                  etype  (cdr (assoc 0 ed))
                  handle (cond ((cdr (assoc 5 ed))) (T "?"))
            )
            (cond
              ((= etype "LINE")
                (setq p1 (cdr (assoc 10 ed))
                      p2 (cdr (assoc 11 ed))
                )
                (if (and p1 p2)
                  (progn
                    (setq lineCnt (1+ lineCnt))
                    (setq endpoints (cons (list (sds:gapchk-pt3d p1) idx handle) endpoints)
                          endpoints (cons (list (sds:gapchk-pt3d p2) idx handle) endpoints)
                    )
                  )
                )
              )
              ((= etype "LWPOLYLINE")
                (setq pts (sds:gapchk-pl-endpoints ed))
                (if pts
                  (progn
                    (setq openPlCnt (1+ openPlCnt))
                    (setq endpoints (cons (list (car pts) idx handle) endpoints)
                          endpoints (cons (list (cadr pts) idx handle) endpoints)
                    )
                  )
                  (setq closedPlCnt (1+ closedPlCnt))
                )
              )
            )
            (setq idx (1+ idx))
          )

          (setq endpoints  (reverse endpoints)
                nPts       (length endpoints)
                markedMids '()
                gaps       '()
                minGap     nil
                maxGap     nil
                i          0
          )

          (while (< i nPts)
            (setq recA (nth i endpoints)
                  j    (1+ i)
            )
            (while (< j nPts)
              (setq recB (nth j endpoints))
              ;; Compare only endpoints from distinct curve entities
              (if (/= (cadr recA) (cadr recB))
                (progn
                  (setq d (distance (car recA) (car recB)))
                  (if (and (> d 1e-6) (<= d gapTol))
                    (progn
                      (setq mid (sds:gapchk-midpoint (car recA) (car recB)))
                      (if (not (sds:gapchk-mid-dup-p mid markedMids 1e-4))
                        (progn
                          (setq markedMids (cons mid markedMids)
                                gaps       (cons (list mid d (caddr recA) (caddr recB)) gaps)
                          )
                          (if (or (null minGap) (< d minGap)) (setq minGap d))
                          (if (or (null maxGap) (> d maxGap)) (setq maxGap d))
                        )
                      )
                    )
                  )
                )
              )
              (setq j (1+ j))
            )
            (setq i (1+ i))
          )

          (setq gaps       (reverse gaps)
                rad        (max 0.5 (* gapTol 2.0))
                createdCnt 0
          )

          (if (> (length gaps) 0)
            (progn
              (if (= 1 (logand 1 (getvar "UNDOCTL")))
                (progn
                  (vla-StartUndoMark sds-undo-doc)
                  (setq undoOpen T)
                )
              )
              (foreach item gaps
                (if (entmake
                      (list '(0 . "CIRCLE")
                            (cons 8 (getvar "CLAYER"))
                            (cons 10 (nth 0 item))
                            (cons 40 rad)
                            '(62 . 1)
                      )
                    )
                  (setq createdCnt (1+ createdCnt))
                )
              )
              (if undoOpen
                (progn
                  (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                  (setq undoOpen nil)
                )
              )
            )
          )

          (princ "\n========================================================")
          (princ "\n[SDSGAPCHK] Open Endpoint Gap QA Audit")
          (princ "\n--------------------------------------------------------")
          (princ (strcat "\n  Curves inspected    : " (itoa (+ lineCnt openPlCnt))
                         " (LINE: " (itoa lineCnt)
                         ", open LWPOLYLINE: " (itoa openPlCnt)
                         ", skipped closed PL: " (itoa closedPlCnt) ")"))
          (princ (strcat "\n  Gap tolerance range : 0.000001 < gap <= " (rtos gapTol 2 4)))
          (princ (strcat "\n  Near-miss gaps found: " (itoa (length gaps))))
          (princ (strcat "\n  Review circles drawn: " (itoa createdCnt)
                         " (radius = " (rtos rad 2 3) ")"))
          (if (> (length gaps) 0)
            (progn
              (princ (strcat "\n  Gap size range      : min " (rtos minGap 2 5)
                             " | max " (rtos maxGap 2 5)))
              (princ "\n  Marked gap details:")
              (setq shown 0)
              (foreach item gaps
                (if (< shown 20)
                  (progn
                    (setq shown (1+ shown)
                          mid   (nth 0 item)
                    )
                    (princ (strcat "\n    #" (itoa shown)
                                   " Gap = " (rtos (nth 1 item) 2 5)
                                   " | Curves " (nth 2 item) " <-> " (nth 3 item)
                                   " @ (" (rtos (car mid) 2 3) ", " (rtos (cadr mid) 2 3) ")"))
                  )
                )
              )
              (if (> (length gaps) 20)
                (princ (strcat "\n    ... and " (itoa (- (length gaps) 20)) " additional gap(s)."))
              )
            )
            (princ "\n  Result: PASS — 0 near-miss endpoint gaps found; 0 review circles added.")
          )
          (princ "\n========================================================")
        )
      )
    )
  )

  (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
  (princ)
)

(princ)
