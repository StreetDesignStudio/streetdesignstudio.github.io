;;; PLOUTLINE.lsp
;;;
;;; Turns wide polylines into closed outlines at their full width,
;;; keeping arcs. Open polylines get square end caps, closed ones get
;;; an inner and an outer outline.
;;;
;;; Use it: Turn wide polylines such as stop bars or thick lines into
;;; outlines you can hatch, render or export.
;;;
;;; Command: PLOUTLINE   Aliases: PLO
;;; Settings: PLOUTLINECFG (included in this file)
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun PLO:verts (e / out p)

  (setq out '() p nil)
  (foreach g (entget e)
    (cond
      ((= (car g) 10)
       (if p (setq out (cons (cons p 0.0) out)))
       (setq p (cdr g)))
      ((and (= (car g) 42) p)
       (setq out (cons (cons p (cdr g)) out) p nil))
    )
  )
  (if p (setq out (cons (cons p 0.0) out)))
  (reverse out)
)

(defun PLO:reverse (vs / pts bs i out)

  (setq pts (mapcar 'car vs) bs (mapcar 'cdr vs) i (1- (length vs)) out '())
  (while (>= i 0)
    (setq out (cons (cons (nth i pts) (if (> i 0) (- (nth (1- i) bs)) 0.0)) out))
    (setq i (1- i))
  )
  (reverse out)
)

(defun PLO:maxwidth (e / w)
  (setq w (cond ((cdr (assoc 43 (entget e)))) (0.0)))
  (foreach g (entget e)
    (if (and (member (car g) '(40 41)) (> (cdr g) w)) (setq w (cdr g)))
  )
  w
)

(defun PLO:offset (e d / r)
  (setq r (vl-catch-all-apply 'vla-offset (list (vlax-ename->vla-object e) d)))
  (if (vl-catch-all-error-p r)
    nil
    (mapcar 'vlax-vla-object->ename (vlax-safearray->list (vlax-variant-value r)))
  )
)

(defun PLO:make (vs closed src / ed dxf)
  (setq ed (entget src))
  (setq dxf (list '(0 . "LWPOLYLINE") '(100 . "AcDbEntity") (assoc 8 ed) '(100 . "AcDbPolyline")
                  (cons 90 (length vs)) (cons 70 (if closed 1 0)) '(43 . 0.0)
                  (cons 38 (cond ((cdr (assoc 38 ed))) (0.0)))))
  (if (assoc 210 ed) (setq dxf (append dxf (list (assoc 210 ed)))))
  (foreach v vs
    (setq dxf (append dxf (list (cons 10 (list (car (car v)) (cadr (car v)))) (cons 42 (cdr v)))))
  )
  (entmakex dxf)
)

(defun PLO:outline (e h / closed a b va vb made)
  (setq closed (= 1 (logand 1 (cdr (assoc 70 (entget e))))))
  (setq a (PLO:offset e h) b (PLO:offset e (- h)))
  (if (and a b)
    (progn
      (setq va (PLO:verts (car a)) vb (PLO:verts (car b)))
      (foreach x (append a b) (entdel x))
      (if closed
        (setq made (list (PLO:make va T e) (PLO:make vb T e)))
        (progn

          (setq va (append (reverse (cdr (reverse va))) (list (cons (car (last va)) 0.0))))
          (setq made (list (PLO:make (append va (PLO:reverse vb)) T e)))
        )
      )
      (if (member nil made) nil made)
    )
    (progn (foreach x (append a b) (if x (entdel x))) nil)
  )
)

(defun c:PLOUTLINE ( / *error* oldce ss i e w res ok bad doc undo-open)
  (vl-load-com)
  (setq oldce (getvar "CMDECHO") doc (vla-get-ActiveDocument (vlax-get-acad-object)) undo-open nil)
  (defun *error* (msg)
    (if oldce (setvar "CMDECHO" oldce))
    (if undo-open (progn (vla-EndUndoMark doc) (setq undo-open nil)))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*")))
      (princ (strcat "\nPLOUTLINE: " msg)))
    (princ)
  )
  (setvar "CMDECHO" 0)
  (if (not *PLO:erase*) (setq *PLO:erase* "Keep"))
  (if (not (setq ss (ssget "_I" '((0 . "LWPOLYLINE")))))
    (progn
      (princ (strcat "\nSelect wide polylines [originals: " *PLO:erase* ", PLOUTLINECFG to change]: "))
      (setq ss (ssget '((0 . "LWPOLYLINE"))))
    )
  )
  (if ss
    (progn
      (vla-StartUndoMark doc)
      (setq undo-open T i 0 ok 0 bad 0)
      (repeat (sslength ss)
        (setq e (ssname ss i) w (PLO:maxwidth e))
        (if (> w 0.0)
          (progn
            (setq res (vl-catch-all-apply 'PLO:outline (list e (/ w 2.0))))
            (if (or (vl-catch-all-error-p res) (null res))
              (setq bad (1+ bad))
              (progn (setq ok (1+ ok)) (if (= *PLO:erase* "Erase") (entdel e))))
          )
          (setq bad (1+ bad))
        )
        (setq i (1+ i))
      )
      (vla-EndUndoMark doc)
      (setq undo-open nil)
      (princ (strcat "\nPLOUTLINE: " (itoa ok) " outlined"
                     (if (> bad 0) (strcat ", " (itoa bad) " skipped (no width or offset failed)") "") "."))
    )
  )
  (setvar "CMDECHO" oldce)
  (princ)
)

(defun c:PLOUTLINECFG ( / kw)
  (if (not *PLO:erase*) (setq *PLO:erase* "Keep"))
  (initget "Keep Erase")
  (if (setq kw (getkword (strcat "\nAfter outlining, originals [Keep/Erase] <" *PLO:erase* ">: ")))
    (setq *PLO:erase* kw))
  (princ (strcat "\nPLOUTLINE originals: " *PLO:erase*))
  (princ)
)

(defun c:PLO () (c:PLOUTLINE))

(princ "\nPLOUTLINE loaded. Type PLOUTLINE to run it.")
(princ)
