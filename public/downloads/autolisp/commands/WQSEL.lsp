;;; WQSEL.lsp
;;;
;;; Selects polylines with a global width above zero, then optionally
;;; narrows to one exact width or a minimum and maximum.
;;;
;;; Use it: Find wide polylines used as thick lines or fills and set
;;; them to a standard width.
;;;
;;; Command: WQSEL   Aliases: SELECTBYGLOBALWIDTH, THICKLINES
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun TL:visible-p (lname / ltab lrec)
  (setq ltab (tblobjname "LAYER" lname))
  (if ltab
    (progn
      (setq lrec (entget ltab))
      (and
        (= (logand (cdr (assoc 70 lrec)) 1) 0)
        (>= (cdr (assoc 62 lrec)) 0)
      )
    )
    T
  )
)

(defun TL:entity-visible-p (edata / lname inv)
  (setq lname (cdr (assoc 8 edata)))
  (setq inv (cdr (assoc 60 edata)))
  (and (/= inv 1) (TL:visible-p lname))
)

(defun C:WQSEL ( / ss i ent edata w found kw minw maxw exval ssf cnt)

  (setq ss (ssadd))

  (setq found (ssget "_X" '((0 . "LWPOLYLINE"))))
  (if found
    (progn
      (setq i 0)
      (repeat (sslength found)
        (setq ent (ssname found i))
        (setq edata (entget ent))
        (setq w (cdr (assoc 43 edata)))
        (if (and w (> w 0.0) (TL:entity-visible-p edata)) (ssadd ent ss))
        (setq i (1+ i))
      )
    )
  )

  (setq found (ssget "_X" '((0 . "POLYLINE"))))
  (if found
    (progn
      (setq i 0)
      (repeat (sslength found)
        (setq ent (ssname found i))
        (setq edata (entget ent))
        (setq w (max (cond ((cdr (assoc 40 edata))) (T 0.0))
                     (cond ((cdr (assoc 41 edata))) (T 0.0))
                )
        )
        (if (and (> w 0.0) (TL:entity-visible-p edata)) (ssadd ent ss))
        (setq i (1+ i))
      )
    )
  )

  (setq cnt (sslength ss))

  (if (= cnt 0)
    (princ "\nNO VISIBLE POLYLINES WITH GLOBAL WIDTH > 0 FOUND.")
    (progn
      (sssetfirst nil ss)
      (initget "Exact Min")
      (setq kw (getkword (strcat "\n" (itoa cnt) " selected (width > 0). [Exact/Min] <Enter>: ")))

      (cond

        ((= kw "Exact")
          (setq exval (getreal "\nExact global width: "))
          (if (not exval)
            (princ "\nNO VALUE ENTERED. SELECTION UNCHANGED.")
            (progn
              (setq ssf (ssadd))
              (setq i 0)
              (repeat (sslength ss)
                (setq ent (ssname ss i))
                (setq edata (entget ent))
                (setq w
                  (if (= (cdr (assoc 0 edata)) "LWPOLYLINE")
                    (cdr (assoc 43 edata))
                    (max (cond ((cdr (assoc 40 edata))) (T 0.0))
                         (cond ((cdr (assoc 41 edata))) (T 0.0))
                    )
                  )
                )
                (if (equal w exval 1e-6) (ssadd ent ssf))
                (setq i (1+ i))
              )
              (setq cnt (sslength ssf))
              (if (= cnt 0)
                (progn
                  (sssetfirst nil nil)
                  (princ "\nNO ENTITIES AT THAT WIDTH. SELECTION CLEARED.")
                )
                (progn
                  (sssetfirst nil ssf)
                  (princ (strcat "\n" (itoa cnt) " AT WIDTH " (rtos exval 2 4) " -- SELECTED."))
                )
              )
            )
          )
        )

        ((= kw "Min")
          (setq minw (getreal "\nMIN (Enter to skip): "))
          (setq maxw (getreal "\nMAX (Enter to skip): "))

          (if (and (not minw) (not maxw))
            (princ "\nNO LIMITS ENTERED. SELECTION UNCHANGED.")
            (progn
              (setq ssf (ssadd))
              (setq i 0)
              (repeat (sslength ss)
                (setq ent (ssname ss i))
                (setq edata (entget ent))
                (setq w
                  (if (= (cdr (assoc 0 edata)) "LWPOLYLINE")
                    (cdr (assoc 43 edata))
                    (max (cond ((cdr (assoc 40 edata))) (T 0.0))
                         (cond ((cdr (assoc 41 edata))) (T 0.0))
                    )
                  )
                )
                (if (and (or (not minw) (>= w minw))
                         (or (not maxw) (<= w maxw))
                    )
                  (ssadd ent ssf)
                )
                (setq i (1+ i))
              )
              (setq cnt (sslength ssf))
              (if (= cnt 0)
                (progn
                  (sssetfirst nil nil)
                  (princ "\nNO ENTITIES WITHIN LIMITS. SELECTION CLEARED.")
                )
                (progn
                  (sssetfirst nil ssf)
                  (princ (strcat "\n" (itoa cnt) " WITHIN LIMITS -- SELECTED."))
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

(defun c:SELECTBYGLOBALWIDTH () (c:WQSEL))

(defun c:THICKLINES () (c:WQSEL))

(princ "\nWQSEL loaded. Type WQSEL to run it.")
(princ)
