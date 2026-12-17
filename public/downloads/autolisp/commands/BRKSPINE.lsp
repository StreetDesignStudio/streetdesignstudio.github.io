;;; BRKSPINE.lsp
;;;
;;; Like BRKALL, but the longest object is never broken. It still cuts
;;; everything that crosses it.
;;;
;;; Use it: Cut every cross street at a main baseline while the
;;; baseline stays whole.
;;;
;;; Command: BRKSPINE   Aliases: BRKSPN
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun BA:filter-supported (ss / ssout i ent etype)
  (setq ssout (ssadd))
  (if ss
    (progn
      (setq i 0)
      (repeat (sslength ss)
        (setq ent (ssname ss i))
        (setq etype (cdr (assoc 0 (entget ent))))
        (if (member etype '("LINE" "ARC" "LWPOLYLINE"))
          (ssadd ent ssout)
        )
        (setq i (1+ i))
      )
    )
  )
  ssout
)

(defun BA:get-interpts (obj1 obj2 / result pts)
  (setq result (vl-catch-all-apply
                 'vlax-safearray->list
                 (list (vlax-variant-value (vla-intersectwith obj1 obj2 acextendnone)))
               ))
  (if (vl-catch-all-error-p result)
    nil
    (BA:list->3pt result)
  )
)

(defun BA:list->3pt (flat / out)
  (setq out nil)
  (while flat
    (setq out (cons (list (car flat) (cadr flat) (caddr flat)) out))
    (setq flat (cdddr flat))
  )
  (reverse out)
)

(defun BA:break-entity-at-points (ent ptlist / obj tagged p param dupe out cnt wcspt)
  (setq obj (vlax-ename->vla-object ent))

  (setq tagged nil)
  (foreach p ptlist
    (setq param (vl-catch-all-apply 'vlax-curve-getparamatpoint (list obj p)))
    (if (not (vl-catch-all-error-p param))
      (progn
        (setq dupe nil)
        (foreach existing tagged
          (if (equal (car existing) param 1e-9) (setq dupe T))
        )
        (if (not dupe)
          (setq tagged (cons (cons param p) tagged))
        )
      )
    )
  )

  (setq tagged (vl-sort tagged '(lambda (a b) (> (car a) (car b)))))

  (setq cnt 0)
  (foreach entry tagged
    (setq wcspt (trans (cdr entry) 0 1))
    (command "._break" ent "_non" wcspt "_non" wcspt)
    (setq cnt (1+ cnt))
  )
  cnt
)

(defun BS:ent-length (obj / ep result)
  (setq ep (vl-catch-all-apply 'vlax-curve-getEndParam (list obj)))
  (if (vl-catch-all-error-p ep)
    0.0
    (progn
      (setq result (vl-catch-all-apply 'vlax-curve-getDistAtParam (list obj ep)))
      (if (vl-catch-all-error-p result) 0.0 result)
    )
  )
)

(defun C:BRKSPINE ( / *error* ss ssf objs i j n obj1 obj2 pts ptmap ent existing brkcount entcount cmdecho
                     undo-open spine-ent spine-len this-len)

  (defun *error* (msg)
    (if undo-open
      (vl-catch-all-apply 'command-s (list "._undo" "_end")))
    (if cmdecho (setvar "CMDECHO" cmdecho))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nBRKSPINE error: " msg)))
    (princ))

  (setq ss (ssget "_I"))
  (if ss
    (sssetfirst nil nil)
    (progn
      (prompt "\nSelect LINE/ARC/LWPOLYLINE objects to break at intersections (longest entity excluded from breaking): ")
      (setq ss (ssget))
    )
  )

  (setq ssf (BA:filter-supported ss))
  (setq entcount (sslength ssf))

  (if (= entcount 0)
    (princ "\nNO LINE/ARC/LWPOLYLINE ENTITIES IN SELECTION.")
    (progn
      (setq cmdecho (getvar "CMDECHO"))
      (setvar "CMDECHO" 0)
      (command "._undo" "_begin")
      (setq undo-open T)

      (setq objs nil)
      (setq i 0)
      (repeat entcount
        (setq ent (ssname ssf i))
        (setq objs (cons (cons ent (vlax-ename->vla-object ent)) objs))
        (setq i (1+ i))
      )
      (setq objs (reverse objs))

      (setq spine-ent nil spine-len -1.0)
      (foreach entry objs
        (setq this-len (BS:ent-length (cdr entry)))
        (if (> this-len spine-len)
          (setq spine-len this-len spine-ent (car entry))
        )
      )

      (setq ptmap nil)
      (setq n (length objs))
      (setq i 0)
      (repeat n
        (setq j (1+ i))
        (repeat (- n i 1)
          (setq obj1 (nth i objs))
          (setq obj2 (nth j objs))
          (setq pts (BA:get-interpts (cdr obj1) (cdr obj2)))
          (if pts
            (progn
              (if (/= (car obj1) spine-ent)
                (progn
                  (setq existing (assoc (car obj1) ptmap))
                  (if existing
                    (setq ptmap (subst (cons (car obj1) (append (cdr existing) pts)) existing ptmap))
                    (setq ptmap (cons (cons (car obj1) pts) ptmap))
                  )
                )
              )
              (if (/= (car obj2) spine-ent)
                (progn
                  (setq existing (assoc (car obj2) ptmap))
                  (if existing
                    (setq ptmap (subst (cons (car obj2) (append (cdr existing) pts)) existing ptmap))
                    (setq ptmap (cons (cons (car obj2) pts) ptmap))
                  )
                )
              )
            )
          )
          (setq j (1+ j))
        )
        (setq i (1+ i))
      )

      (setq brkcount 0)
      (foreach entry ptmap
        (setq brkcount (+ brkcount (BA:break-entity-at-points (car entry) (cdr entry))))
      )

      (command "._undo" "_end")
      (setq undo-open nil)
      (setvar "CMDECHO" cmdecho)

      (princ (strcat "\n" (itoa entcount) " entity(s) checked, "
                     (itoa (length ptmap)) " entity(s) had crossings and were broken, "
                     (itoa brkcount) " break point(s) processed. Spine (excluded from breaking, length "
                     (rtos spine-len 2 4) "): handle " (cdr (assoc 5 (entget spine-ent)))))
    )
  )
  (princ)
)

(defun c:BRKSPN () (c:BRKSPINE))

(princ "\nBRKSPINE loaded. Type BRKSPINE to run it.")
(princ)
