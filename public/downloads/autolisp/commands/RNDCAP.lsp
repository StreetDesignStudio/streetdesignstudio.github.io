;;; RNDCAP.lsp
;;;
;;; Joins the open ends of two lines or polylines with a tangent half-
;;; circle and makes one polyline.
;;;
;;; Use it: Close the end of an island or median nose with a tangent
;;; half-circle.
;;;
;;; Command: RNDCAP   Aliases: CAP
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun vsub (a b) (list (- (car a) (car b)) (- (cadr a) (cadr b))))

(defun vadd (a b) (list (+ (car a) (car b)) (+ (cadr a) (cadr b))))

(defun vscale (a s) (list (* (car a) s) (* (cadr a) s)))

(defun vdot (a b) (+ (* (car a) (car b)) (* (cadr a) (cadr b))))

(defun vlen (a) (sqrt (vdot a a)))

(defun vunit (a) (vscale a (/ 1.0 (vlen a))))

(defun vcrossz (a b) (- (* (car a) (cadr b)) (* (cadr a) (car b))))

(defun vmid (a b) (vscale (vadd a b) 0.5))

(defun vr-pt (v) (car v))

(defun vr-sw (v) (cadr v))

(defun vr-ew (v) (caddr v))

(defun vr-bulge (v) (cadddr v))

(defun rc-butlast (lst) (reverse (cdr (reverse lst))))

(defun rc-line-to-chain (p1 p2)
  (list (list p1 0.0 0.0 0.0) (list p2 0.0 0.0 0.0))
)

(defun rc-lwp-to-chain (edata / chain cur code val)
  (setq chain '())
  (setq cur nil)
  (foreach pr edata
    (setq code (car pr) val (cdr pr))
    (cond
      ((= code 10)
       (if cur (setq chain (append chain (list cur))))
       (setq cur (list (list (car val) (cadr val)) 0.0 0.0 0.0))
      )
      ((and cur (= code 40)) (setq cur (list (vr-pt cur) val (vr-ew cur) (vr-bulge cur))))
      ((and cur (= code 41)) (setq cur (list (vr-pt cur) (vr-sw cur) val (vr-bulge cur))))
      ((and cur (= code 42)) (setq cur (list (vr-pt cur) (vr-sw cur) (vr-ew cur) val)))
    )
  )
  (if cur (setq chain (append chain (list cur))))
  chain
)

(defun rc-reverse-chain (chain / n result i j srcSeg)
  (setq n (length chain))
  (setq result '())
  (setq i 0)
  (repeat n
    (setq j (- n 1 i))
    (if (= i (1- n))
      (setq result (append result (list (list (vr-pt (nth j chain)) 0.0 0.0 0.0))))
      (progn
        (setq srcSeg (nth (1- j) chain))
        (setq result
          (append result
            (list (list (vr-pt (nth j chain)) (vr-ew srcSeg) (vr-sw srcSeg) (- (vr-bulge srcSeg))))
          )
        )
      )
    )
    (setq i (1+ i))
  )
  result
)

(defun rc-orient-near-end (chain pickpt)
  (if (<= (vlen (vsub (vr-pt (car chain)) pickpt)) (vlen (vsub (vr-pt (last chain)) pickpt)))
    (rc-reverse-chain chain)
    chain
  )
)

(defun rc-set-last-bulge (chain b / lastV)
  (setq lastV (last chain))
  (append (rc-butlast chain) (list (list (vr-pt lastV) (vr-sw lastV) (vr-ew lastV) b)))
)

(defun rc-set-first-pt (chain newpt / firstV)
  (setq firstV (car chain))
  (cons (list newpt (vr-sw firstV) (vr-ew firstV) (vr-bulge firstV)) (cdr chain))
)

(defun rc-getentity (msg / es ent edata etype chain z layer closedFlag pt10 pt11 pkWCS)
  (setq es nil)
  (while (not es)
    (setq es (entsel msg))
    (if es
      (progn
        (setq ent (car es) edata (entget ent) etype (cdr (assoc 0 edata)))
        (cond
          ((= etype "LINE")
           (setq pt10 (cdr (assoc 10 edata)) pt11 (cdr (assoc 11 edata)))
           (setq chain (rc-line-to-chain (list (car pt10) (cadr pt10)) (list (car pt11) (cadr pt11))))
           (setq z (caddr pt10))
           (setq closedFlag nil)
          )
          ((= etype "LWPOLYLINE")
           (setq chain (rc-lwp-to-chain edata))
           (setq z (if (assoc 38 edata) (cdr (assoc 38 edata)) 0.0))
           (setq closedFlag (= 1 (logand 1 (cdr (assoc 70 edata)))))
           (cond
             ((< (length chain) 2)
              (princ "\nPOLYLINE HAS FEWER THAN 2 VERTICES - PICK ANOTHER.")
              (setq es nil)
             )
             (closedFlag
              (princ "\nPOLYLINE IS CLOSED - NO OPEN END TO CAP - PICK ANOTHER.")
              (setq es nil)
             )
           )
          )
          (t
           (princ (strcat "\nSELECTED ENTITY IS " etype " - MUST BE LINE OR LWPOLYLINE."))
           (setq es nil)
          )
        )
      )
    )
  )
  (setq layer (cdr (assoc 8 edata)))
  (setq pkWCS (trans (cadr es) 1 0))
  (list ent chain z layer (list (car pkWCS) (cadr pkWCS)))
)

(defun c:RNDCAP ( / infoA infoB entA entB chainA chainB zA zB layA layB pkA pkB
                     zTol adjA adjB nearA nearB dirA dirB
                     crossPar sinAng angDeg denom t-param nearB2
                     dOff radius center chordV cz bulgeVal
                     chainB-asm finalChain nVerts item ptOut )

  (setq zTol 1e-4)

  (setq infoA (rc-getentity "\nSELECT FIRST ENTITY NEAR CAP END (LINE OR LWPOLYLINE): "))
  (setq entA (nth 0 infoA) chainA (nth 1 infoA) zA (nth 2 infoA) layA (nth 3 infoA) pkA (nth 4 infoA))

  (setq infoB (rc-getentity "\nSELECT SECOND ENTITY NEAR CAP END (LINE OR LWPOLYLINE): "))
  (setq entB (nth 0 infoB) chainB (nth 1 infoB) zB (nth 2 infoB) layB (nth 3 infoB) pkB (nth 4 infoB))

  (cond

    ((equal entA entB)
     (princ "\nSAME ENTITY PICKED TWICE - ABORTED.")
    )

    ((> (abs (- zA zB)) zTol)
     (princ (strcat "\nENTITIES NOT COPLANAR - Z MISMATCH ("
                    (rtos zA 2 4) " VS " (rtos zB 2 4)
                    "). FIX ELEVATION BEFORE CAPPING - ABORTED."))
    )

    (t
     (setq chainA (rc-orient-near-end chainA pkA))
     (setq chainB-asm (rc-reverse-chain (rc-orient-near-end chainB pkB)))

     (setq nearA (vr-pt (last chainA)))
     (setq adjA (vr-pt (nth (- (length chainA) 2) chainA)))
     (setq nearB (vr-pt (car chainB-asm)))
     (setq adjB (vr-pt (nth 1 chainB-asm)))

     (cond

       ((/= 0.0 (vr-bulge (nth (- (length chainA) 2) chainA)))
        (princ "\nFIRST ENTITY: TERMINAL SEGMENT AT PICKED END IS AN ARC - ABORTED.")
       )

       ((/= 0.0 (vr-bulge (car chainB-asm)))
        (princ "\nSECOND ENTITY: TERMINAL SEGMENT AT PICKED END IS AN ARC - ABORTED.")
       )

       (t
        (setq dirA (vunit (vsub nearA adjA)))
        (setq dirB (vunit (vsub nearB adjB)))

        (setq crossPar (vcrossz dirA dirB))
        (setq sinAng (abs crossPar))

        (if (> sinAng 0.001)
          (progn
            (setq angDeg (atan sinAng (vdot dirA dirB)))
            (princ (strcat "\nTERMINAL SEGMENTS NOT PARALLEL ("
                           (rtos (/ (* angDeg 180.0) pi) 2 3)
                           " DEG) - ABORTED."))
          )
          (progn
            (setq denom (vdot dirB dirA))
            (setq t-param (/ (- (vdot (vsub nearB nearA) dirA)) denom))
            (setq nearB2 (vadd nearB (vscale dirB t-param)))

            (setq dOff (vlen (vsub nearB2 nearA)))

            (if (< dOff 1e-6)
              (princ "\nENTITIES COINCIDENT AT CAP STATION (ZERO OFFSET) - ABORTED.")
              (progn
                (setq radius (/ dOff 2.0))
                (setq center (vmid nearA nearB2))
                (setq chordV (vsub nearB2 nearA))
                (setq cz (vcrossz chordV dirA))
                (setq bulgeVal (if (< cz 0.0) 1.0 -1.0))

                (setq chainA (rc-set-last-bulge chainA bulgeVal))
                (setq chainB-asm (rc-set-first-pt chainB-asm nearB2))
                (setq finalChain (append chainA chainB-asm))
                (setq nVerts (length finalChain))

                (setq item
                  (list
                    (cons 0 "LWPOLYLINE")
                    (cons 100 "AcDbEntity")
                    (cons 8 layA)
                    (cons 100 "AcDbPolyline")
                    (cons 90 nVerts)
                    (cons 70 0)
                    (cons 38 zA)
                  )
                )
                (foreach vr finalChain
                  (setq item (append item (list (cons 10 (vr-pt vr)))))
                  (if (or (/= 0.0 (vr-sw vr)) (/= 0.0 (vr-ew vr)))
                    (setq item (append item (list (cons 40 (vr-sw vr)) (cons 41 (vr-ew vr)))))
                  )
                  (if (/= 0.0 (vr-bulge vr))
                    (setq item (append item (list (cons 42 (vr-bulge vr)))))
                  )
                )

                (entmake item)
                (entdel entA)
                (entdel entB)

                (princ (strcat "\nRNDCAP: R=" (rtos radius 2 4)
                               "  VERTICES=" (itoa nVerts)
                               "  LAYER=" layA
                               (if (/= layA layB) (strcat "  (2ND ENTITY WAS ON " layB ")") "")
                               " - DONE."))
              )
            )
          )
        )
       )
     )
    )
  )
  (princ)
)

(defun c:CAP () (c:RNDCAP))

(princ "\nRNDCAP loaded. Type RNDCAP to run it.")
(princ)
