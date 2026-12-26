;;; SDSZEROLEN.lsp — Find and select zero-length lines and tiny micro-segments
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:zlen-pl-dxf-length (ed / verts curPt curBulge item isClosed tot i n p1 p2 b chord halfAng s)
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
  (setq verts    (reverse verts)
        n        (length verts)
        isClosed (= 1 (logand 1 (cond ((cdr (assoc 70 ed))) (T 0))))
        tot      0.0
        i        0
  )
  (if (>= n 2)
    (progn
      (while (< i (if isClosed n (1- n)))
        (setq p1    (car (nth i verts))
              b     (abs (cdr (nth i verts)))
              p2    (car (nth (rem (1+ i) n) verts))
              chord (distance p1 p2)
        )
        (if (and (> b 1e-12) (> chord 1e-12))
          (progn
            (setq halfAng (* 2.0 (atan b))
                  s       (sin halfAng)
            )
            (if (> (abs s) 1e-12)
              (setq tot (+ tot (* (/ chord (* 2.0 (abs s))) (* 2.0 halfAng))))
              (setq tot (+ tot chord))
            )
          )
          (setq tot (+ tot chord))
        )
        (setq i (1+ i))
      )
    )
  )
  tot
)

(defun sds:zlen-curve-length (en ed etype / p1 p2 r a1 a2 sweep endP distRes)
  (cond
    ((= etype "LINE")
      (setq p1 (cdr (assoc 10 ed))
            p2 (cdr (assoc 11 ed))
      )
      (if (and p1 p2) (distance p1 p2) 0.0)
    )
    ((= etype "ARC")
      (setq endP (vl-catch-all-apply 'vlax-curve-getEndParam (list en)))
      (if (not (vl-catch-all-error-p endP))
        (setq distRes (vl-catch-all-apply 'vlax-curve-getDistAtParam (list en endP)))
        (setq distRes nil)
      )
      (if (and distRes (not (vl-catch-all-error-p distRes)) (numberp distRes))
        (float distRes)
        (progn
          (setq r  (cond ((cdr (assoc 40 ed))) (T 0.0))
                a1 (cond ((cdr (assoc 50 ed))) (T 0.0))
                a2 (cond ((cdr (assoc 51 ed))) (T 0.0))
                sweep (- a2 a1)
          )
          (while (< sweep 0.0) (setq sweep (+ sweep (* 2.0 pi))))
          (* (float r) (float sweep))
        )
      )
    )
    ((= etype "LWPOLYLINE")
      (setq endP (vl-catch-all-apply 'vlax-curve-getEndParam (list en)))
      (if (not (vl-catch-all-error-p endP))
        (setq distRes (vl-catch-all-apply 'vlax-curve-getDistAtParam (list en endP)))
        (setq distRes nil)
      )
      (if (and distRes (not (vl-catch-all-error-p distRes)) (numberp distRes))
        (float distRes)
        (sds:zlen-pl-dxf-length ed)
      )
    )
    (T nil)
  )
)

(defun C:SDSZEROLEN (/ *error* oldCmdEcho rawTol minLen curTab en ed etype tabName
                       len outSS scanLine scanArc scanPl hitLine hitArc hitPl
                       exactZero minFound detailLog shown item)
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSZEROLEN] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq rawTol (getreal "\nMinimum valid curve length threshold <0.01>: "))
  (setq minLen (if (null rawTol) 0.01 (float rawTol)))

  (if (<= minLen 0.0)
    (progn
      (princ "\n[SDSZEROLEN] Invalid threshold: value must be greater than 0.")
      (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
      (sssetfirst nil nil)
    )
    (progn
      (setq curTab    (strcase (getvar "CTAB"))
            outSS     (ssadd)
            scanLine  0
            scanArc   0
            scanPl    0
            hitLine   0
            hitArc    0
            hitPl     0
            exactZero 0
            minFound  nil
            detailLog '()
            en        (entnext)
      )
      (while en
        (setq ed (entget en))
        (if ed
          (progn
            (setq etype   (cdr (assoc 0 ed))
                  tabName (strcase (cond ((cdr (assoc 410 ed))) (T "MODEL")))
            )
            (if (and (= tabName curTab)
                     (member etype '("LINE" "ARC" "LWPOLYLINE"))
                )
              (progn
                (cond
                  ((= etype "LINE")       (setq scanLine (1+ scanLine)))
                  ((= etype "ARC")        (setq scanArc  (1+ scanArc)))
                  ((= etype "LWPOLYLINE") (setq scanPl   (1+ scanPl)))
                )
                (setq len (sds:zlen-curve-length en ed etype))
                (if (and (numberp len) (< len minLen))
                  (progn
                    (if (not (ssmemb en outSS))
                      (ssadd en outSS)
                    )
                    (cond
                      ((= etype "LINE")       (setq hitLine (1+ hitLine)))
                      ((= etype "ARC")        (setq hitArc  (1+ hitArc)))
                      ((= etype "LWPOLYLINE") (setq hitPl   (1+ hitPl)))
                    )
                    (if (<= len 1e-9) (setq exactZero (1+ exactZero)))
                    (if (or (null minFound) (< len minFound)) (setq minFound len))
                    (setq detailLog
                      (cons (list (cond ((cdr (assoc 5 ed))) (T "?"))
                                  etype
                                  (cond ((cdr (assoc 8 ed))) (T "0"))
                                  len)
                            detailLog
                      )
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
      (princ (strcat "\n[SDSZEROLEN] Zero-Length & Micro-Segment QA — Space: " curTab))
      (princ "\n--------------------------------------------------------")
      (princ (strcat "\n  Length threshold    : < " (rtos minLen 2 6)))
      (princ (strcat "\n  Curves scanned      : " (itoa (+ scanLine scanArc scanPl))
                     " (LINE: " (itoa scanLine)
                     ", ARC: " (itoa scanArc)
                     ", LWPOLYLINE: " (itoa scanPl) ")"))
      (princ (strcat "\n  Flagged entities    : " (itoa (sslength outSS))
                     " (LINE: " (itoa hitLine)
                     ", ARC: " (itoa hitArc)
                     ", LWPOLYLINE: " (itoa hitPl) ")"))
      (if (> (sslength outSS) 0)
        (progn
          (princ (strcat "\n  Exact zero-length   : " (itoa exactZero)
                         " | Shortest detected: " (rtos minFound 2 6)))
          (princ "\n  Sample flagged curves:")
          (setq shown 0)
          (foreach item (reverse detailLog)
            (if (< shown 20)
              (progn
                (setq shown (1+ shown))
                (princ (strcat "\n    #" (itoa shown)
                               " Handle " (nth 0 item)
                               " | " (nth 1 item)
                               " | Layer " (nth 2 item)
                               " | Len = " (rtos (nth 3 item) 2 6)))
              )
            )
          )
          (if (> (length detailLog) 20)
            (princ (strcat "\n    ... and " (itoa (- (length detailLog) 20)) " more curve(s)."))
          )
        )
        (princ "\n  Result: PASS — 0 zero-length or micro-segments detected.")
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
