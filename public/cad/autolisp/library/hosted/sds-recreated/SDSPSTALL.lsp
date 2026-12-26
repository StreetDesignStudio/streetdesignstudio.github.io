; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R067
; Command : C:SDSPSTALL
; Title   : Lay out 90, 60, 45, or parallel parking stalls along curb
; Usage   : Run SDSPSTALL, pick curb start, curb end, street side point,
;           and enter stall width, stall depth, and stall angle (15..90 deg).
(vl-load-com)

(defun sds:pstall-layer-locked-p (lay / tbl flg)
  (and lay
       (= (type lay) 'STR)
       (setq tbl (tblsearch "LAYER" lay))
       (setq flg (cdr (assoc 70 tbl)))
       (= 4 (logand 4 flg))
  )
)

(defun sds:pstall-make-line (p1 p2 lay)
  (entmakex
    (list
      '(0 . "LINE")
      '(100 . "AcDbEntity")
      (cons 8 lay)
      '(100 . "AcDbLine")
      (list 10 (float (car p1)) (float (cadr p1)) 0.0)
      (list 11 (float (car p2)) (float (cadr p2)) 0.0)
    )
  )
)

(defun c:SDSPSTALL (/ *error* old-cmdecho old-dimzin undo-flag
                      p1u p2u pSideU p1w p2w pSideW
                      x1 y1 x2 y2 sx sy dx dy span
                      stallW stallD angDeg theta sinT cosT
                      ux uy vx vy sideDot step dirX dirY
                      stripeLen overhang avail n i basePt tipPt
                      firstTip lastTip lay sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-dimzin (setvar "DIMZIN" old-dimzin))
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and msg
             (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        old-dimzin  (getvar "DIMZIN")
        undo-flag   nil)
  (setvar "CMDECHO" 0)
  (setvar "DIMZIN" 0)

  (setq p1u (getpoint "\nSelect curb start point: "))
  (if (null p1u)
    (princ "\nNo start point selected.")
    (progn
      (setq p2u (getpoint p1u "\nSelect curb end point: "))
      (if (null p2u)
        (princ "\nNo end point selected.")
        (progn
          (setq pSideU (getpoint "\nPick point on street side of curb: "))
          (if (null pSideU)
            (princ "\nNo street side point selected.")
            (progn
              (setq stallW (getreal "\nStall width <8.5>: "))
              (if (null stallW) (setq stallW 8.5))
              (setq stallD (getreal "\nStall depth <18.0>: "))
              (if (null stallD) (setq stallD 18.0))
              (setq angDeg (getreal "\nStall angle in degrees (15..90) <90.0>: "))
              (if (null angDeg) (setq angDeg 90.0))

              (setq p1w (trans p1u 1 0)
                    p2w (trans p2u 1 0)
                    pSideW (trans pSideU 1 0)
                    x1 (float (car p1w))
                    y1 (float (cadr p1w))
                    x2 (float (car p2w))
                    y2 (float (cadr p2w))
                    sx (float (car pSideW))
                    sy (float (cadr pSideW))
                    dx (- x2 x1)
                    dy (- y2 y1)
                    span (sqrt (+ (* dx dx) (* dy dy)))
                    lay (getvar "CLAYER"))

              (cond
                ((<= span 1e-6)
                 (princ "\nCurb start and end points are coincident.")
                )
                ((<= stallW 0.0)
                 (princ "\nStall width must be greater than 0.")
                )
                ((<= stallD 0.0)
                 (princ "\nStall depth must be greater than 0.")
                )
                ((sds:pstall-layer-locked-p lay)
                 (princ (strcat "\nCurrent layer \"" lay "\" is locked. Unlock or switch layers first."))
                )
                (T
                 (setq angDeg (float angDeg))
                 (if (< angDeg 15.0) (setq angDeg 15.0))
                 (if (> angDeg 90.0) (setq angDeg 90.0))

                 (setq ux (/ dx span)
                       uy (/ dy span)
                       vx (- uy)
                       vy ux
                       sideDot (+ (* (- sx x1) vx) (* (- sy y1) vy)))
                 (if (< sideDot 0.0)
                   (setq vx (- vx)
                         vy (- vy))
                 )

                 (setq theta (* angDeg (/ pi 180.0))
                       sinT (sin theta)
                       cosT (cos theta)
                       step (/ (float stallW) sinT)
                       dirX (+ (* ux cosT) (* vx sinT))
                       dirY (+ (* uy cosT) (* vy sinT))
                       stripeLen (/ (float stallD) sinT)
                       overhang (/ (* (float stallD) cosT) sinT)
                       avail (- span overhang))
                 (if (< avail (- step 1e-6))
                   (princ "\nCurb length is too short to fit at least 1 parking stall.")
                   (progn
                     (setq n (fix (/ (+ avail 1e-6) step)))
                     (if (< n 1)
                       (princ "\nCurb length is too short to fit at least 1 parking stall.")
                       (progn
                         (vla-StartUndoMark sds-undo-doc)
                         (setq undo-flag T
                               i 0
                               firstTip nil
                               lastTip nil)
                         (while (<= i n)
                           (setq basePt (list (+ x1 (* (float i) step ux))
                                              (+ y1 (* (float i) step uy))
                                              0.0)
                                 tipPt (list (+ (car basePt) (* stripeLen dirX))
                                             (+ (cadr basePt) (* stripeLen dirY))
                                             0.0))
                           (sds:pstall-make-line basePt tipPt lay)
                           (if (= i 0) (setq firstTip tipPt))
                           (if (= i n) (setq lastTip tipPt))
                           (setq i (1+ i))
                         )
                         (if (and firstTip lastTip)
                           (sds:pstall-make-line firstTip lastTip lay)
                         )
                         (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
                         (setq undo-flag nil)
                         (princ (strcat "\nLaid out " (itoa n) " parking stall(s) at "
                                        (rtos angDeg 2 1) " deg (" (itoa (1+ n))
                                        " dividers + outer boundary)."))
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

  (if old-dimzin (setvar "DIMZIN" old-dimzin))
  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
