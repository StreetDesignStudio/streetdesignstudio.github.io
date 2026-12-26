;;; SDSDIMOVR.lsp — Detect coincident or overlapping dimension lines before plotting
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:dimovr-midpoint2d (ed / pt)
  (setq pt (cdr (assoc 11 ed)))
  (if (not (and (listp pt) (>= (length pt) 2)))
    (setq pt (cdr (assoc 10 ed)))
  )
  (if (and (listp pt) (>= (length pt) 2))
    (list (float (car pt)) (float (cadr pt)))
    nil
  )
)

(defun C:SDSDIMOVR (/ *error* oldCmdEcho rawTol tol curTab en ed etype tabName
                      pt2d dims nDims outSS i j dA dB dist pairCnt minDist
                      pairLog shown item)
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSDIMOVR] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq rawTol (getreal "\nDimension proximity tolerance > 0 <2.0>: "))
  (setq tol (if (null rawTol) 2.0 (float rawTol)))

  (if (<= tol 0.0)
    (progn
      (princ "\n[SDSDIMOVR] Rejected: proximity tolerance must be greater than 0.")
      (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
      (sssetfirst nil nil)
    )
    (progn
      (setq curTab (strcase (getvar "CTAB"))
            dims   '()
            en     (entnext)
      )
      (while en
        (setq ed (entget en))
        (if ed
          (progn
            (setq etype   (cdr (assoc 0 ed))
                  tabName (strcase (cond ((cdr (assoc 410 ed))) (T "MODEL")))
            )
            (if (and (= tabName curTab) (= etype "DIMENSION"))
              (progn
                (setq pt2d (sds:dimovr-midpoint2d ed))
                (if pt2d
                  (setq dims
                    (cons (list en
                                (cond ((cdr (assoc 5 ed))) (T "?"))
                                (cond ((cdr (assoc 8 ed))) (T "0"))
                                pt2d)
                          dims
                    )
                  )
                )
              )
            )
          )
        )
        (setq en (entnext en))
      )

      (setq dims    (reverse dims)
            nDims   (length dims)
            outSS   (ssadd)
            pairCnt 0
            minDist nil
            pairLog '()
            i       0
      )

      (while (< i nDims)
        (setq dA (nth i dims)
              j  (1+ i)
        )
        (while (< j nDims)
          (setq dB   (nth j dims)
                dist (distance (nth 3 dA) (nth 3 dB))
          )
          (if (<= dist tol)
            (progn
              (setq pairCnt (1+ pairCnt))
              (if (or (null minDist) (< dist minDist))
                (setq minDist dist)
              )
              (if (not (ssmemb (nth 0 dA) outSS))
                (ssadd (nth 0 dA) outSS)
              )
              (if (not (ssmemb (nth 0 dB) outSS))
                (ssadd (nth 0 dB) outSS)
              )
              (setq pairLog (cons (list (nth 1 dA) (nth 2 dA) (nth 1 dB) (nth 2 dB) dist) pairLog))
            )
          )
          (setq j (1+ j))
        )
        (setq i (1+ i))
      )

      (princ "\n========================================================")
      (princ (strcat "\n[SDSDIMOVR] Overlapping Dimension QA Audit — Space: " curTab))
      (princ "\n--------------------------------------------------------")
      (princ (strcat "\n  Proximity tolerance : <= " (rtos tol 2 4)))
      (princ (strcat "\n  Dimensions scanned  : " (itoa nDims)))
      (princ (strcat "\n  Colliding dim pairs : " (itoa pairCnt)))
      (princ (strcat "\n  Selected dimensions : " (itoa (sslength outSS))))
      (if (> pairCnt 0)
        (progn
          (princ (strcat "\n  Closest pair spacing: " (rtos minDist 2 4)))
          (princ "\n  Colliding dimension pairs:")
          (setq shown 0)
          (foreach item (reverse pairLog)
            (if (< shown 20)
              (progn
                (setq shown (1+ shown))
                (princ (strcat "\n    #" (itoa shown)
                               " Handle " (nth 0 item) " [" (nth 1 item) "]"
                               " <-> Handle " (nth 2 item) " [" (nth 3 item) "]"
                               " | Dist = " (rtos (nth 4 item) 2 4)))
              )
            )
          )
          (if (> pairCnt 20)
            (princ (strcat "\n    ... and " (itoa (- pairCnt 20)) " additional colliding pair(s)."))
          )
        )
        (princ "\n  Result: PASS — 0 coincident or overlapping dimensions detected.")
      )
      (princ "\n========================================================")

      (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
      (if (> (sslength outSS) 0)
        (sssetfirst nil outSS)
        (sssetfirst nil nil)
      )
    )
  )
  (princ)
)

(princ)
