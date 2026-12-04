;;; DQSEL.lsp
;;;
;;; Selects dimensions. An optional filter keeps only linear and
;;; aligned dimensions whose measurement matches a value, a range, or
;;; a less-than or greater-than limit.
;;;
;;; Use it: Find dimensions of a given length, such as every 12-foot
;;; lane dimension, to check or restyle them.
;;;
;;; Command: DQSEL   Aliases: DIMSEL
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun ES:layer-frozen-p (lname / ltab lrec flags)
  (setq ltab (tblobjname "LAYER" lname))
  (if ltab
    (progn
      (setq lrec (entget ltab))
      (setq flags (cdr (assoc 70 lrec)))
      (= (logand flags 1) 1)
    )
    nil
  )
)

(defun ES:is-nested-p (ent / owner ownerobj)

  (setq owner (cdr (assoc 330 (entget ent))))
  (if (null owner)
    nil
    (progn
      (setq ownerobj (cdr (assoc 2 (entget owner))))
      (if (and ownerobj
               (not (wcmatch (strcase ownerobj) "*MODEL_SPACE"))
               (not (wcmatch (strcase ownerobj) "*PAPER_SPACE")))
        T
        nil
      )
    )
  )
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

(defun DQF:is-length-dim-p (edata / subtype)
  (setq subtype (logand (cdr (assoc 70 (append edata '((70 . 0))))) 7))
  (or (= subtype 0) (= subtype 1))
)

(defun DQF:dim-length (edata)
  (cdr (assoc 42 edata))
)

(defun c:DQSEL (/ ss ssout i ent edata lname n pre wk inp mode target lo hi tmp
                len ssout2 total skipped)
  (setq wk (ES:qsel-source '("DIMENSION") '((0 . "DIMENSION"))))
  (setq ss (car wk) pre (cdr wk))
  (if (or (null ss) (= (sslength ss) 0))
    (princ (if pre "\nDQSEL: No DIMENSION entities in pre-selection." "\nNo DIMENSION entities found in drawing."))
    (progn
      (setq ssout (ssadd))
      (setq i 0)
      (setq n (sslength ss))
      (while (< i n)
        (setq ent (ssname ss i))
        (setq edata (entget ent))
        (setq lname (cdr (assoc 8 edata)))
        (if (and (not (ES:layer-frozen-p lname)) (not (ES:is-nested-p ent)))
          (ssadd ent ssout)
        )
        (setq i (1+ i))
      )
      (if (= (sslength ssout) 0)
        (princ "\nDQSEL: No matching dimensions (all frozen or nested).")
        (progn
          (setq mode nil)
          (initget "Range Less Greater")
          (setq inp (getdist "\nLength filter (Enter=all dims), or [Range/Less/Greater]: "))
          (cond
            ((not inp)
              (setq mode nil)
            )
            ((= inp "Range")
              (setq lo (getdist "\nLower length limit: "))
              (setq hi (getdist "\nUpper length limit: "))
              (if (or (not lo) (not hi))
                (princ "\nDQSEL: Range requires both limits. Filter skipped.")
                (progn
                  (if (> lo hi) (progn (setq tmp lo) (setq lo hi) (setq hi tmp)))
                  (setq mode 'RANGE)
                )
              )
            )
            ((= inp "Less")
              (setq hi (getdist "\nLength less than (exclusive): "))
              (if (not hi)
                (princ "\nDQSEL: No entry. Filter skipped.")
                (setq mode 'LESS)
              )
            )
            ((= inp "Greater")
              (setq lo (getdist "\nLength greater than (exclusive): "))
              (if (not lo)
                (princ "\nDQSEL: No entry. Filter skipped.")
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
              (setq ssout2 (ssadd))
              (setq skipped 0)
              (setq i 0 n (sslength ssout))
              (while (< i n)
                (setq ent (ssname ssout i))
                (setq edata (entget ent))
                (if (DQF:is-length-dim-p edata)
                  (progn
                    (setq len (DQF:dim-length edata))
                    (if (and len
                             (cond
                               ((= mode 'LESS)    (< len hi))
                               ((= mode 'GREATER) (> len lo))
                               (T                 (and (>= len lo) (<= len hi)))
                             ))
                      (ssadd ent ssout2)
                    )
                  )
                  (setq skipped (1+ skipped))
                )
                (setq i (1+ i))
              )
              (setq total (sslength ssout2))
              (if (> total 0)
                (progn
                  (sssetfirst nil ssout2)
                  (princ (strcat "\nDQSEL: " (itoa total) " dimension(s) selected ("
                                 (cond
                                   ((= mode 'DISCRETE) (strcat "length " (rtos target 2 4) " +/-5%"))
                                   ((= mode 'RANGE)    (strcat "range " (rtos lo 2 4) " to " (rtos hi 2 4)))
                                   ((= mode 'LESS)     (strcat "length < " (rtos hi 2 4)))
                                   ((= mode 'GREATER)  (strcat "length > " (rtos lo 2 4)))
                                 )
                                 (if pre ", from pre-selection" "") ") -- "
                                 (itoa skipped) " non-length dim(s) excluded."))
                )
                (princ (strcat "\nDQSEL: No dimensions matched the length filter (" (itoa skipped) " non-length dim(s) excluded)."))
              )
            )
            (progn
              (sssetfirst nil ssout)
              (princ (strcat "\nDQSEL: " (itoa (sslength ssout)) " dimension(s) selected"
                             (if pre " (from pre-selection)." ".")))
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun c:DIMSEL () (c:DQSEL))

(princ "\nDQSEL loaded. Type DQSEL to run it.")
(princ)
