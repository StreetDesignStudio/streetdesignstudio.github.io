;;; SDSLANE.lsp — Draw parallel lane, bike, and curb lines by comma-separated signed offsets
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:lane-trim (s / i j len ch)
  (if (not (= (type s) 'STR))
    ""
    (progn
      (setq len (strlen s)
            i 1
            j len
      )
      (while (and (<= i len)
                  (member (substr s i 1) '(" " "\t" "\r" "\n")))
        (setq i (1+ i))
      )
      (while (and (>= j i)
                  (member (substr s j 1) '(" " "\t" "\r" "\n")))
        (setq j (1- j))
      )
      (if (> i j) "" (substr s i (1+ (- j i))))
    )
  )
)

(defun sds:lane-split (s delim / pos parts)
  (setq parts nil)
  (if (= (type s) 'STR)
    (progn
      (while (setq pos (vl-string-search delim s))
        (setq parts (cons (substr s 1 pos) parts)
              s (substr s (+ pos (strlen delim) 1))
        )
      )
      (setq parts (cons s parts))
      (reverse parts)
    )
  )
)

(defun sds:lane-parse-offsets (str / tokens tok clean val bad res)
  (if (not (= (type str) 'STR))
    'INVALID
    (progn
      (setq tokens (sds:lane-split str ",")
            bad nil
            res nil
      )
      (foreach raw tokens
        (setq tok (sds:lane-trim raw))
        (if (> (strlen tok) 0)
          (progn
            (setq clean (if (= (substr tok 1 1) "+") (substr tok 2) tok))
            (setq val (distof clean 2))
            (if (null val)
              (setq bad T)
              (if (> (abs val) 1e-9)
                (setq res (cons val res))
              )
            )
          )
        )
      )
      (cond
        (bad 'INVALID)
        ((null res) nil)
        (T (reverse res))
      )
    )
  )
)

(defun sds:lane-curve-info (ent / ed etype obj ep len)
  (if ent
    (progn
      (setq ed (entget ent)
            etype (cdr (assoc 0 ed))
      )
      (if (member etype '("LINE" "LWPOLYLINE" "ARC" "SPLINE"))
        (progn
          (setq obj (vlax-ename->vla-object ent)
                ep (vl-catch-all-apply 'vlax-curve-getEndParam (list obj))
          )
          (if (not (vl-catch-all-error-p ep))
            (progn
              (setq len (vl-catch-all-apply 'vlax-curve-getDistAtParam (list obj ep)))
              (if (and (not (vl-catch-all-error-p len))
                       (numberp len)
                       (> len 1e-8))
                (list obj etype len)
              )
            )
          )
        )
      )
    )
  )
)

(defun sds:lane-eval (obj len dist / sp ep param pt deriv dx dy mag altd)
  (setq sp (vlax-curve-getStartParam obj)
        ep (vlax-curve-getEndParam obj)
  )
  (cond
    ((<= dist 1e-9)
     (setq param sp
           pt (vlax-curve-getStartPoint obj)
     )
    )
    ((>= dist (- len 1e-9))
     (setq param ep
           pt (vlax-curve-getEndPoint obj)
     )
    )
    (T
     (setq param (vlax-curve-getParamAtDist obj dist))
     (if (null param) (setq param ep))
     (setq pt (vlax-curve-getPointAtParam obj param))
    )
  )
  (setq deriv (vlax-curve-getFirstDeriv obj param)
        dx (car deriv)
        dy (cadr deriv)
        mag (sqrt (+ (* dx dx) (* dy dy)))
  )
  (if (< mag 1e-12)
    (progn
      (setq altd (if (< dist (* 0.5 len))
                   (min len (+ dist 1e-4))
                   (max 0.0 (- dist 1e-4))
                 )
            param (vlax-curve-getParamAtDist obj altd)
      )
      (if param
        (setq deriv (vlax-curve-getFirstDeriv obj param)
              dx (car deriv)
              dy (cadr deriv)
              mag (sqrt (+ (* dx dx) (* dy dy)))
        )
      )
    )
  )
  (if (and pt (> mag 1e-12))
    (list pt (/ (- dy) mag) (/ dx mag))
  )
)

(defun sds:lane-make-pline (pts / elist)
  (if (>= (length pts) 2)
    (progn
      (setq elist
        (append
          (list
            '(0 . "LWPOLYLINE")
            '(100 . "AcDbEntity")
            (cons 8 (getvar "CLAYER"))
            '(100 . "AcDbPolyline")
            (cons 90 (length pts))
            '(70 . 0)
          )
          (mapcar (function (lambda (p) (list 10 (car p) (cadr p)))) pts)
        )
      )
      (entmakex elist)
    )
  )
)

(defun C:SDSLANE (/ *error* old-cmdecho undo-open sel info obj etype len
                    raw offs nSamp i dists d off pts sample pt nx ny created sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-open
      (progn
        (setq undo-open nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and msg
             (not (wcmatch (strcase msg) "*BREAK,*CANCEL*,*EXIT*"))
             (not (= msg "Function cancelled"))
             (not (= msg "quit / exit abort")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        undo-open nil
  )
  (setvar "CMDECHO" 0)

  (setq sel (entsel "\nSelect centerline curve (LINE, LWPOLYLINE, ARC, SPLINE): "))
  (cond
    ((null sel)
     (princ "\nNo curve selected.")
    )
    ((null (setq info (sds:lane-curve-info (car sel))))
     (princ "\nSelected object is not a valid LINE, LWPOLYLINE, ARC, or SPLINE curve.")
    )
    (T
     (setq obj (car info)
           etype (cadr info)
           len (caddr info)
           raw (getstring T "\nSigned offsets separated by commas (+Left/-Right) <-11,11>: ")
     )
     (if (and (= (type raw) 'STR) (= raw ""))
       (setq raw "-11,11")
     )
     (setq offs (sds:lane-parse-offsets raw))
     (cond
       ((or (eq offs 'INVALID) (null offs))
        (princ "\nInvalid or empty offset list. No polylines created.")
       )
       (T
        (if (= etype "LINE")
          (setq dists (list 0.0 len))
          (progn
            (setq nSamp (max 16 (min 120 (+ (fix (/ len 4.0)) 1)))
                  dists nil
                  i 0
            )
            (while (< i nSamp)
              (setq dists (cons (* len (/ (float i) (float (1- nSamp)))) dists)
                    i (1+ i)
              )
            )
            (setq dists (reverse dists))
          )
        )
        (vla-StartUndoMark sds-undo-doc)
        (setq undo-open T
              created 0
        )
        (foreach off offs
          (setq pts nil)
          (foreach d dists
            (setq sample (sds:lane-eval obj len d))
            (if sample
              (progn
                (setq pt (car sample)
                      nx (cadr sample)
                      ny (caddr sample)
                      pts (cons (list (+ (car pt) (* nx off))
                                      (+ (cadr pt) (* ny off)))
                                pts)
                )
              )
            )
          )
          (setq pts (reverse pts))
          (if (sds:lane-make-pline pts)
            (setq created (1+ created))
          )
        )
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-open nil)
        (princ (strcat "\nCreated " (itoa created) " parallel lane polyline(s)."))
       )
     )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
