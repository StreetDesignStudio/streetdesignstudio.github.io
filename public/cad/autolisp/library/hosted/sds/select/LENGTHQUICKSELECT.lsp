;;; LENGTHQUICKSELECT.lsp
;;;
;;; Selects lines and polylines by length. A single value matches
;;; within 5 percent. Range, Less and Greater modes are also
;;; available. Frozen, locked and xref layers are skipped.
;;;
;;; Use it: Find slivers and leftover segments with Less to delete
;;; them, or every piece of one standard length.
;;;
;;; Command: LENGTHQUICKSELECT   Aliases: SELECTBYLENGTH, QSLENGTH
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun ES:layer-is-xref-p (lname)
  (if (vl-string-search "|" lname) T nil)
)

(defun ES:filter-by-types (ss typelist / ssout n i ent)
  (setq ssout (ssadd))
  (if ss
    (progn
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (if (member (cdr (assoc 0 (entget ent))) typelist)
          (ssadd ent ssout)
        )
        (setq i (1+ i))
      )
    )
  )
  ssout
)

(defun ES:qsel-source (typelist xfilter / ss)
  (setq ss (ssget "_I"))
  (if (and ss (> (sslength ss) 0))
    (progn
      (sssetfirst nil nil)
      (cons (ES:filter-by-types ss typelist) T)
    )
    (cons (ssget "_X" xfilter) nil)
  )
)

(defun LQS:layer-ok-p (lname / ltab lrec flags)
  (setq ltab (tblobjname "LAYER" lname))
  (if ltab
    (progn
      (setq lrec (entget ltab))
      (setq flags (cdr (assoc 70 lrec)))
      (and
        (/= (logand flags 1) 1)
        (/= (logand flags 4) 4)
        (not (ES:layer-is-xref-p lname))
      )
    )
    T
  )
)

(defun LQS:ent-length (ent / obj res)
  (setq obj (vlax-ename->vla-object ent))
  (setq res (vl-catch-all-apply
              (function (lambda () (vlax-curve-getDistAtParam obj (vlax-curve-getEndParam obj))))
              nil
            ))
  (if (vl-catch-all-error-p res) nil res)
)

(defun c:LENGTHQUICKSELECT ( / wk ss pre inp mode target lo hi tmp n i ent edata len ssout total)
  (setq wk (ES:qsel-source
             '("LINE" "LWPOLYLINE" "POLYLINE")
             '((-4 . "<OR") (0 . "LINE") (0 . "LWPOLYLINE") (0 . "POLYLINE") (-4 . "OR>"))
           ))
  (setq ss (car wk) pre (cdr wk))
  (if (or (null ss) (= (sslength ss) 0))
    (princ (if pre
             "\nLENGTHQUICKSELECT: No LINE/LWPOLYLINE/POLYLINE entities in pre-selection."
             "\nLENGTHQUICKSELECT: No LINE/LWPOLYLINE/POLYLINE entities found in drawing."
           ))
    (progn
      (setq mode nil)
      (initget "Range Less Greater")
      (setq inp (getdist "\nLength value, or [Range/Less/Greater]: "))
      (cond
        ((not inp)
          (princ "\nLENGTHQUICKSELECT: No entry. Aborted.")
        )
        ((= inp "Range")
          (setq lo (getdist "\nLower length limit: "))
          (setq hi (getdist "\nUpper length limit: "))
          (if (or (not lo) (not hi))
            (princ "\nLENGTHQUICKSELECT: Range requires both limits. Aborted.")
            (progn
              (if (> lo hi)
                (progn (setq tmp lo) (setq lo hi) (setq hi tmp))
              )
              (setq mode 'RANGE)
            )
          )
        )
        ((= inp "Less")
          (setq hi (getdist "\nLength less than (exclusive): "))
          (if (not hi)
            (princ "\nLENGTHQUICKSELECT: No entry. Aborted.")
            (setq mode 'LESS)
          )
        )
        ((= inp "Greater")
          (setq lo (getdist "\nLength greater than (exclusive): "))
          (if (not lo)
            (princ "\nLENGTHQUICKSELECT: No entry. Aborted.")
            (setq mode 'GREATER)
          )
        )
        (T
          (setq target inp)
          (setq lo (* target 0.95))
          (setq hi (* target 1.05))
          (setq mode 'DISCRETE)
        )
      )
      (if mode
        (progn
          (setq ssout (ssadd))
          (setq n (sslength ss) i 0)
          (while (< i n)
            (setq ent (ssname ss i))
            (setq edata (entget ent))
            (if (LQS:layer-ok-p (cdr (assoc 8 edata)))
              (progn
                (setq len (LQS:ent-length ent))
                (if (and len
                         (cond
                           ((= mode 'LESS)    (< len hi))
                           ((= mode 'GREATER) (> len lo))
                           (T                 (and (>= len lo) (<= len hi)))
                         ))
                  (ssadd ent ssout)
                )
              )
            )
            (setq i (1+ i))
          )
          (setq total (sslength ssout))
          (if (> total 0)
            (progn
              (sssetfirst nil ssout)
              (princ (strcat "\nLENGTHQUICKSELECT: " (itoa total) " entity(ies) selected ("
                             (cond
                               ((= mode 'DISCRETE) (strcat "length " (rtos target 2 4) " +/-5%"))
                               ((= mode 'RANGE)    (strcat "range " (rtos lo 2 4) " to " (rtos hi 2 4)))
                               ((= mode 'LESS)     (strcat "length < " (rtos hi 2 4)))
                               ((= mode 'GREATER)  (strcat "length > " (rtos lo 2 4)))
                             )
                             (if pre ", from pre-selection" "")
                             ")."))
            )
            (princ "\nLENGTHQUICKSELECT: No entities matched the given length criteria.")
          )
        )
      )
    )
  )
  (princ)
)

(defun c:SELECTBYLENGTH () (c:LENGTHQUICKSELECT))

(defun c:QSLENGTH () (c:LENGTHQUICKSELECT))

(princ "\nLENGTHQUICKSELECT loaded. Type LENGTHQUICKSELECT to run it.")
(princ)
