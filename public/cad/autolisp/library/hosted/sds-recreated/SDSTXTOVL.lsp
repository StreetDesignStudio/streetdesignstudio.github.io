;;; SDSTXTOVL.lsp — Detect and select overlapping TEXT and MTEXT callouts before plotting
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:txtovl-fulltext (ed / parts item)
  (setq parts '())
  (foreach item ed
    (if (= (car item) 3)
      (setq parts (cons (cdr item) parts))
    )
  )
  (if (assoc 1 ed)
    (setq parts (cons (cdr (assoc 1 ed)) parts))
  )
  (if parts
    (apply 'strcat (reverse parts))
    ""
  )
)

(defun sds:txtovl-line-metrics (raw / norm pos lineCnt maxLen curLen)
  ;; Split MTEXT paragraph breaks (\P) to estimate multi-line box dimensions
  (if (not (= (type raw) 'STR))
    (list 1 1)
    (progn
      (setq norm (vl-string-trim " \t\r\n" raw))
      (if (= norm "")
        (list 1 1)
        (progn
          (setq lineCnt 1
                maxLen 0
          )
          (while (setq pos (vl-string-search "\\P" (strcase norm)))
            (setq curLen pos)
            (if (> curLen maxLen) (setq maxLen curLen))
            (setq lineCnt (1+ lineCnt))
            (setq norm (substr norm (+ pos 3)))
          )
          (if (> (strlen norm) maxLen) (setq maxLen (strlen norm)))
          (list lineCnt (max 1 maxLen))
        )
      )
    )
  )
)

(defun sds:txtovl-angle (ed etype / a50 dir11 dx dy)
  (setq a50 (cdr (assoc 50 ed)))
  (cond
    ((and (numberp a50) (> (abs a50) 1e-12)) a50)
    ((= etype "MTEXT")
      (setq dir11 (cdr (assoc 11 ed)))
      (if (and (listp dir11) (>= (length dir11) 2))
        (progn
          (setq dx (float (car dir11))
                dy (float (cadr dir11))
          )
          (if (> (+ (* dx dx) (* dy dy)) 1e-12)
            (atan dy dx)
            0.0
          )
        )
        0.0
      )
    )
    ((numberp a50) (float a50))
    (T 0.0)
  )
)

(defun sds:txtovl-aabb (ed etype / p0 x0 y0 h raw metrics nLines maxChars w totH ang ca sa corners minX maxX minY maxY c gx gy)
  (setq p0 (cdr (assoc 10 ed)))
  (if (not (and (listp p0) (>= (length p0) 2)))
    nil
    (progn
      (setq x0 (float (car p0))
            y0 (float (cadr p0))
            h  (cdr (assoc 40 ed))
      )
      (if (or (not (numberp h)) (<= h 0.0))
        (setq h 2.0)
        (setq h (float h))
      )
      (setq raw     (sds:txtovl-fulltext ed)
            metrics (sds:txtovl-line-metrics raw)
            nLines  (car metrics)
            maxChars (cadr metrics)
            w       (* (float (max 1 maxChars)) h 0.65)
            totH    (if (> nLines 1) (* (float nLines) h 1.2) h)
            ang     (sds:txtovl-angle ed etype)
            ca      (cos ang)
            sa      (sin ang)
            corners (list (list 0.0 0.0)
                          (list w 0.0)
                          (list w totH)
                          (list 0.0 totH)
                    )
            minX    nil
            maxX    nil
            minY    nil
            maxY    nil
      )
      (foreach c corners
        (setq gx (+ x0 (- (* (car c) ca) (* (cadr c) sa)))
              gy (+ y0 (+ (* (car c) sa) (* (cadr c) ca)))
        )
        (if (or (null minX) (< gx minX)) (setq minX gx))
        (if (or (null maxX) (> gx maxX)) (setq maxX gx))
        (if (or (null minY) (< gy minY)) (setq minY gy))
        (if (or (null maxY) (> gy maxY)) (setq maxY gy))
      )
      (list minX minY maxX maxY)
    )
  )
)

(defun sds:txtovl-overlap-p (b1 b2)
  (and (< (nth 0 b1) (nth 2 b2))
       (< (nth 0 b2) (nth 2 b1))
       (< (nth 1 b1) (nth 3 b2))
       (< (nth 1 b2) (nth 3 b1))
  )
)

(defun sds:txtovl-preview (raw / clean)
  (setq clean (if (= (type raw) 'STR) (vl-string-trim " \t\r\n" raw) ""))
  (if (> (strlen clean) 22)
    (strcat (substr clean 1 19) "...")
    clean
  )
)

(defun C:SDSTXTOVL (/ *error* oldCmdEcho curTab en ed etype tabName box rec
                      records nRecs textScanned mtextScanned outSS
                      i j rA rB pairCnt pairLog hitText hitMtext
                      maxShow shown entry)
  (defun *error* (msg)
    (if oldCmdEcho (setvar "CMDECHO" oldCmdEcho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\n[SDSTXTOVL] Error: " msg))
    )
    (princ)
  )

  (setq oldCmdEcho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq curTab       (strcase (getvar "CTAB"))
        records      '()
        textScanned  0
        mtextScanned 0
        outSS        (ssadd)
        pairCnt      0
        pairLog      '()
        hitText      0
        hitMtext     0
        en           (entnext)
  )

  (while en
    (setq ed (entget en))
    (if ed
      (progn
        (setq etype   (cdr (assoc 0 ed))
              tabName (strcase (cond ((cdr (assoc 410 ed))) (T "MODEL")))
        )
        (if (and (= tabName curTab)
                 (or (= etype "TEXT") (= etype "MTEXT"))
            )
          (progn
            (if (= etype "TEXT")
              (setq textScanned (1+ textScanned))
              (setq mtextScanned (1+ mtextScanned))
            )
            (setq box (sds:txtovl-aabb ed etype))
            (if box
              (setq records
                (cons
                  (list en
                        etype
                        (cond ((cdr (assoc 5 ed))) (T "?"))
                        (cond ((cdr (assoc 8 ed))) (T "0"))
                        box
                        (sds:txtovl-preview (sds:txtovl-fulltext ed))
                  )
                  records
                )
              )
            )
          )
        )
      )
    )
    (setq en (entnext en))
  )

  (setq records (reverse records)
        nRecs   (length records)
        i       0
  )

  (while (< i nRecs)
    (setq rA (nth i records)
          j  (1+ i)
    )
    (while (< j nRecs)
      (setq rB (nth j records))
      (if (sds:txtovl-overlap-p (nth 4 rA) (nth 4 rB))
        (progn
          (setq pairCnt (1+ pairCnt))
          (if (not (ssmemb (nth 0 rA) outSS))
            (progn
              (ssadd (nth 0 rA) outSS)
              (if (= (nth 1 rA) "TEXT")
                (setq hitText (1+ hitText))
                (setq hitMtext (1+ hitMtext))
              )
            )
          )
          (if (not (ssmemb (nth 0 rB) outSS))
            (progn
              (ssadd (nth 0 rB) outSS)
              (if (= (nth 1 rB) "TEXT")
                (setq hitText (1+ hitText))
                (setq hitMtext (1+ hitMtext))
              )
            )
          )
          (setq pairLog (cons (list rA rB) pairLog))
        )
      )
      (setq j (1+ j))
    )
    (setq i (1+ i))
  )

  (princ "\n========================================================")
  (princ (strcat "\n[SDSTXTOVL] Text Overlap QA Audit — Space: " curTab))
  (princ "\n--------------------------------------------------------")
  (princ (strcat "\n  Scanned annotations : " (itoa (+ textScanned mtextScanned))
                 " (TEXT: " (itoa textScanned) ", MTEXT: " (itoa mtextScanned) ")"))
  (princ (strcat "\n  Overlapping pairs   : " (itoa pairCnt)))
  (princ (strcat "\n  Colliding entities  : " (itoa (sslength outSS))
                 " (TEXT: " (itoa hitText) ", MTEXT: " (itoa hitMtext) ")"))

  (if (> pairCnt 0)
    (progn
      (princ "\n  Collision detail:")
      (setq pairLog (reverse pairLog)
            maxShow 25
            shown   0
      )
      (foreach entry pairLog
        (if (< shown maxShow)
          (progn
            (setq rA (car entry)
                  rB (cadr entry)
                  shown (1+ shown)
            )
            (princ (strcat "\n    #" (itoa shown)
                           " [" (nth 1 rA) " " (nth 2 rA) " @ " (nth 3 rA) " \"" (nth 5 rA) "\"]"
                           " <-> [" (nth 1 rB) " " (nth 2 rB) " @ " (nth 3 rB) " \"" (nth 5 rB) "\"]"))
          )
        )
      )
      (if (> pairCnt maxShow)
        (princ (strcat "\n    ... and " (itoa (- pairCnt maxShow)) " additional overlapping pair(s)."))
      )
    )
    (princ "\n  Result: PASS — 0 overlapping callouts detected.")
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
