;;; DWY.lsp
;;;
;;; Matches pairs of parallel edge lines by direction and spacing, and
;;; draws an X between the opposite corners of each pair.
;;;
;;; Use it: Flag each opening between pairs of edge lines, such as
;;; driveways along a curb line, for review or labeling.
;;;
;;; Command: DWY
;;; From the EASYCREATE suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun _DWY:o2w (pt norm)
  (trans pt norm 0)
)

(defun _DWY:analyze (en / edata etype norm p1 p2 vlist n)
  (setq edata (entget en))
  (setq etype (cdr (assoc 0 edata)))
  (setq norm  (cdr (assoc 210 edata)))
  (if (null norm) (setq norm '(0.0 0.0 1.0)))

  (cond
    ((= etype "LINE")
      (setq p1 (_DWY:o2w (cdr (assoc 10 edata)) norm))
      (setq p2 (_DWY:o2w (cdr (assoc 11 edata)) norm))
    )
    ((= etype "LWPOLYLINE")
      (setq vlist nil)
      (foreach pair edata
        (if (= (car pair) 10)
          (setq vlist (cons (cdr pair) vlist))
        )
      )
      (setq vlist (reverse vlist))
      (if (< (length vlist) 2)
        (setq p1 nil p2 nil)
        (progn
          (setq p1 (_DWY:o2w (car vlist) norm))
          (setq p2 (_DWY:o2w (car (reverse vlist)) norm))
        )
      )
    )
    (T (setq p1 nil p2 nil))
  )

  (if (and p1 p2)
    (list en
          p1
          p2
          (list (/ (+ (car p1) (car p2)) 2.0)
                (/ (+ (cadr p1) (cadr p2)) 2.0)
                0.0)
          (distance p1 p2)
          (_DWY:bearing p1 p2)
    )
    nil
  )
)

(defun _DWY:bearing (p1 p2 / a)
  (setq a (angle p1 p2))
  (setq a (* a (/ 180.0 pi)))
  (setq a (rem a 180.0))
  (if (< a 0.0) (setq a (+ a 180.0)))
  a
)

(defun _DWY:beardiff (b1 b2 / d)
  (setq d (abs (- b1 b2)))
  (if (> d 90.0) (setq d (- 180.0 d)))
  d
)

(defun _DWY:classify (r1 r2 / dc bd ld)
  (setq dc (distance (nth 3 r1) (nth 3 r2)))
  (setq bd (_DWY:beardiff (nth 5 r1) (nth 5 r2)))
  (setq ld (abs (- (nth 4 r1) (nth 4 r2))))
  (cond
    ((and (<= bd 0.1) (>= dc 7.0) (<= dc 50.0))
      (cons 1 (abs (- dc 20.0)))
    )
    ((and (<= bd 8.0) (>= dc 7.0) (<= dc 50.0) (<= ld 5.0))
      (cons 2 (abs (- dc 20.0)))
    )
    (T nil)
  )
)

(defun _DWY:outranks (cA cB)
  (cond
    ((< (car cA) (car cB)) T)
    ((> (car cA) (car cB)) nil)
    (T (< (cdr cA) (cdr cB)))
  )
)

(defun c:DWY (/ *error* ss n i rec recs pairs used
              e1 e2 rec1 rec2 cls
              best bestclass bestpair bestidx1 bestidx2
              p1a p1b p2a p2b dA dB pA pB pC pD
              pairedcount skippedcount total
              old-cmdecho)

  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if (and msg (not (member msg '("Function cancelled" "quit / exit abort"))))
      (princ (strcat "\nDWY error: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (princ "\nDWY - select broad window of candidate driveway edge-line LINE/LWPOLYLINE entities: ")
  (setq ss (ssget (list (cons 0 "LINE,LWPOLYLINE"))))

  (if (not ss)
    (progn (princ "\nNo qualifying entities selected.") (setvar "CMDECHO" old-cmdecho) (princ))
    (progn
      (setq recs nil)
      (setq n (sslength ss))
      (setq i 0)
      (while (< i n)
        (setq rec (_DWY:analyze (ssname ss i)))
        (if rec (setq recs (cons rec recs)))
        (setq i (1+ i))
      )
      (setq total (length recs))

      (setq used nil)
      (setq pairs nil)

      (setq best T)
      (while best
        (setq best nil bestpair nil bestclass nil)
        (setq recs (vl-remove-if '(lambda (r) (member (car r) used)) recs))

        (foreach r1 recs
          (if (not (member (car r1) used))
            (foreach r2 recs
              (if (and (not (eq r1 r2))
                       (not (member (car r2) used)))
                (progn
                  (setq cls (_DWY:classify r1 r2))
                  (if (and cls
                           (or (null bestclass) (_DWY:outranks cls bestclass)))
                    (progn
                      (setq bestclass cls)
                      (setq best T)
                      (setq bestpair (cons r1 r2))
                    )
                  )
                )
              )
            )
          )
        )

        (if bestpair
          (progn
            (setq pairs (cons bestpair pairs))
            (setq used (cons (car (car bestpair)) used))
            (setq used (cons (car (cdr bestpair)) used))
          )
          (setq best nil)
        )
      )

      (setq pairedcount 0)
      (foreach pr pairs
        (setq rec1 (car pr) rec2 (cdr pr))
        (setq p1a (nth 1 rec1) p1b (nth 2 rec1))
        (setq p2a (nth 1 rec2) p2b (nth 2 rec2))

        (setq dA (distance p1a p2a))
        (setq dB (distance p1a p2b))

        (if (< dA dB)
          (progn (setq pA p1a pB p2a) (setq pC p1b pD p2b))
          (progn (setq pA p1a pB p2b) (setq pC p1b pD p2a))
        )

        (entmakex (list (cons 0 "LWPOLYLINE") (cons 100 "AcDbEntity") (cons 100 "AcDbPolyline")
                        (cons 90 2) (cons 70 0)
                        (cons 10 (list (car pA) (cadr pA)))
                        (cons 10 (list (car pD) (cadr pD)))
        ))
        (entmakex (list (cons 0 "LWPOLYLINE") (cons 100 "AcDbEntity") (cons 100 "AcDbPolyline")
                        (cons 90 2) (cons 70 0)
                        (cons 10 (list (car pB) (cadr pB)))
                        (cons 10 (list (car pC) (cadr pC)))
        ))

        (setq pairedcount (1+ pairedcount))
      )

      (setq skippedcount (- total (* 2 pairedcount)))
      (princ (strcat "\nDWY complete: " (itoa total) " candidate(s) analyzed, "
                     (itoa pairedcount) " pair(s) connected, "
                     (itoa skippedcount) " unmatched."))
    )
  )

  (setvar "CMDECHO" old-cmdecho)
  (princ)
)

(princ "\nDWY loaded. Type DWY to run it.")
(princ)
