;;; SDSTHINPL.lsp — Remove redundant collinear and duplicate vertices from imported polylines
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:thinpl-layer-locked-p (layName / lrec flg)
  (if (and (= (type layName) 'STR)
           (setq lrec (tblsearch "LAYER" layName)))
    (progn
      (setq flg (cdr (assoc 70 lrec)))
      (and (= (type flg) 'INT) (= 4 (logand 4 flg)))
    )
    nil
  )
)

(defun sds:thinpl-dist (v1 v2)
  (distance (list (nth 0 v1) (nth 1 v1)) (list (nth 0 v2) (nth 1 v2)))
)

(defun sds:thinpl-drop-last (lst / rev)
  (setq rev (reverse lst))
  (reverse (cdr rev))
)

(defun sds:thinpl-parse-lw (ed / head verts tail inVerts cur pair code)
  (setq head nil
        verts nil
        tail nil
        inVerts nil
        cur nil
  )
  (foreach pair ed
    (setq code (car pair))
    (if (not inVerts)
      (if (= code 10)
        (setq inVerts T
              cur (list (float (cadr pair)) (float (caddr pair)) 0.0 nil nil)
        )
        (setq head (cons pair head))
      )
      (cond
        ((= code 10)
          (if cur (setq verts (cons cur verts)))
          (setq cur (list (float (cadr pair)) (float (caddr pair)) 0.0 nil nil))
        )
        ((= code 40)
          (if cur
            (setq cur (list (nth 0 cur) (nth 1 cur) (nth 2 cur) (float (cdr pair)) (nth 4 cur)))
          )
        )
        ((= code 41)
          (if cur
            (setq cur (list (nth 0 cur) (nth 1 cur) (nth 2 cur) (nth 3 cur) (float (cdr pair))))
          )
        )
        ((= code 42)
          (if cur
            (setq cur (list (nth 0 cur) (nth 1 cur) (float (cdr pair)) (nth 3 cur) (nth 4 cur)))
          )
        )
        ((= code 91)
          nil
        )
        (T
          (if cur
            (setq verts (cons cur verts)
                  cur nil
            )
          )
          (setq tail (cons pair tail))
        )
      )
    )
  )
  (if cur (setq verts (cons cur verts)))
  (list (reverse head) (reverse verts) (reverse tail))
)

(defun sds:thinpl-dedup (verts isClosed / res remVal curr)
  (if (<= (length verts) 2)
    verts
    (progn
      (setq res (list (car verts))
            remVal (cdr verts)
      )
      (while remVal
        (setq curr (car remVal))
        (if (and (< (sds:thinpl-dist (car res) curr) 1e-6)
                 (> (+ (length res) (length remVal)) 2))
          (setq res (cons curr (cdr res)))
          (setq res (cons curr res))
        )
        (setq remVal (cdr remVal))
      )
      (setq res (reverse res))
      (if isClosed
        (while (and (> (length res) 2)
                    (< (sds:thinpl-dist (last res) (car res)) 1e-6))
          (setq res (sds:thinpl-drop-last res))
        )
      )
      res
    )
  )
)

(defun sds:thinpl-collinear-p (vPrev vCurr vNext tol / ax ay bx by cx cy dx dy lenSq vx vy tVal perp)
  (if (and (equal (nth 2 vPrev) 0.0 1e-9)
           (equal (nth 2 vCurr) 0.0 1e-9))
    (progn
      (setq ax (nth 0 vPrev)
            ay (nth 1 vPrev)
            bx (nth 0 vCurr)
            by (nth 1 vCurr)
            cx (nth 0 vNext)
            cy (nth 1 vNext)
            dx (- cx ax)
            dy (- cy ay)
            lenSq (+ (* dx dx) (* dy dy))
      )
      (if (<= lenSq 1e-18)
        nil
        (progn
          (setq vx (- bx ax)
                vy (- by ay)
                tVal (/ (+ (* vx dx) (* vy dy)) lenSq)
          )
          (if (and (> tVal 0.0) (< tVal 1.0))
            (progn
              (setq perp (/ (abs (- (* vx dy) (* vy dx))) (sqrt lenSq)))
              (<= perp tol)
            )
            nil
          )
        )
      )
    )
    nil
  )
)

(defun sds:thinpl-strip-collinear (verts isClosed tol / kept remVal vPrev vCurr vNext changed n)
  (if (<= (length verts) 2)
    verts
    (progn
      (setq kept (list (car verts))
            remVal  (cdr verts)
      )
      (while (cdr remVal)
        (setq vPrev (car kept)
              vCurr (car remVal)
              vNext (cadr remVal)
        )
        (if (and (> (+ (length kept) (length remVal)) 2)
                 (sds:thinpl-collinear-p vPrev vCurr vNext tol))
          (setq remVal (cdr remVal))
          (setq kept (cons vCurr kept)
                remVal  (cdr remVal)
          )
        )
      )
      (setq kept (reverse (cons (car remVal) kept)))
      (if isClosed
        (progn
          (setq changed T)
          (while (and changed (> (length kept) 2))
            (setq changed nil
                  n (length kept)
            )
            (if (and (> n 2)
                     (sds:thinpl-collinear-p (nth (- n 2) kept) (nth (- n 1) kept) (nth 0 kept) tol))
              (setq kept (sds:thinpl-drop-last kept)
                    changed T
                    n (1- n)
              )
            )
            (if (and (> n 2)
                     (sds:thinpl-collinear-p (nth (- n 1) kept) (nth 0 kept) (nth 1 kept) tol))
              (setq kept (cdr kept)
                    changed T
              )
            )
          )
        )
      )
      kept
    )
  )
)

(defun sds:thinpl-build-verts (verts / out v)
  (setq out nil)
  (foreach v verts
    (setq out (cons (list 10 (nth 0 v) (nth 1 v)) out))
    (if (nth 3 v)
      (setq out (cons (cons 40 (nth 3 v)) out))
    )
    (if (nth 4 v)
      (setq out (cons (cons 41 (nth 4 v)) out))
    )
    (setq out (cons (cons 42 (nth 2 v)) out))
  )
  (reverse out)
)

(defun C:SDSTHINPL (/ *error* oldCmd undoOpen ss tol i n ent ed lay flg isClosed parsed head verts tail cleanVerts origCnt newCnt newHead newEd totalStripped modPl skipped sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if oldCmd (setvar "CMDECHO" oldCmd))
    (if undoOpen
      (progn
        (setq undoOpen nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSTHINPL error: " msg))
    )
    (princ)
  )

  (setq oldCmd (getvar "CMDECHO")
        undoOpen nil
        totalStripped 0
        modPl 0
        skipped 0
  )
  (setvar "CMDECHO" 0)

  (setq ss (ssget '((0 . "LWPOLYLINE"))))
  (if (null ss)
    (princ "\nSDSTHINPL: No LWPOLYLINE entities selected.")
    (progn
      (initget 6)
      (setq tol (getreal "\nCollinearity tolerance <0.001>: "))
      (if (null tol)
        (setq tol 0.001)
      )
      (if (<= tol 0.0)
        (princ "\nSDSTHINPL: Tolerance must be greater than 0.")
        (progn
          (setq i 0
                n (sslength ss)
                undoOpen T
          )
          (vla-StartUndoMark sds-undo-doc)
          (while (< i n)
            (setq ent (ssname ss i)
                  ed  (entget ent)
                  lay (cdr (assoc 8 ed))
            )
            (if (sds:thinpl-layer-locked-p lay)
              (setq skipped (1+ skipped))
              (progn
                (setq flg      (cdr (assoc 70 ed))
                      isClosed (and (= (type flg) 'INT) (= 1 (logand 1 flg)))
                      parsed   (sds:thinpl-parse-lw ed)
                      head     (nth 0 parsed)
                      verts    (nth 1 parsed)
                      tail     (nth 2 parsed)
                      origCnt  (length verts)
                )
                (if (> origCnt 2)
                  (progn
                    (setq cleanVerts (sds:thinpl-dedup verts isClosed)
                          cleanVerts (sds:thinpl-strip-collinear cleanVerts isClosed tol)
                          newCnt     (length cleanVerts)
                    )
                    (if (and (>= newCnt 2) (< newCnt origCnt))
                      (progn
                        (setq newHead
                          (if (assoc 90 head)
                            (subst (cons 90 newCnt) (assoc 90 head) head)
                            (append head (list (cons 90 newCnt)))
                          )
                        )
                        (setq newEd (append newHead (sds:thinpl-build-verts cleanVerts) tail))
                        (if (entmod newEd)
                          (setq totalStripped (+ totalStripped (- origCnt newCnt))
                                modPl (1+ modPl)
                          )
                        )
                      )
                    )
                  )
                )
              )
            )
            (setq i (1+ i))
          )
          (setq undoOpen nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (princ
            (strcat
              "\nSDSTHINPL: Stripped "
              (itoa totalStripped)
              " redundant vertex(es) across "
              (itoa modPl)
              " polyline(s)."
              (if (> skipped 0)
                (strcat " Skipped " (itoa skipped) " on locked layer(s).")
                ""
              )
            )
          )
        )
      )
    )
  )

  (if oldCmd (setvar "CMDECHO" oldCmd))
  (princ)
)

(princ)
