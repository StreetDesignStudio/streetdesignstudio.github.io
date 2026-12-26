;;; BOXVIEW.lsp
;;;
;;; Pick a rectangular polyline. BOXVIEW aligns a UCS to its bottom
;;; edge, zooms to it, saves a named view with that UCS, and returns
;;; you to your previous view. Repeats until Enter. Type S for
;;; settings.
;;;
;;; Use it: Make named views of a long corridor, one per sheet frame,
;;; so viewports can be set up quickly.
;;;
;;; Command: BOXVIEW
;;; From the EASYWORKFLOW suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (null *BV:PREFIX*) (setq *BV:PREFIX* "VIEW"))

(if (null *BV:MARGIN*) (setq *BV:MARGIN* 0.0))

(defun bv:dot (v1 v2)
  (+ (* (car v1) (car v2)) (* (cadr v1) (cadr v2)) (* (caddr v1) (caddr v2)))
)

(defun bv:cross (v1 v2)
  (list (- (* (cadr v1) (caddr v2)) (* (caddr v1) (cadr v2)))
        (- (* (caddr v1) (car v2)) (* (car v1) (caddr v2)))
        (- (* (car v1) (cadr v2)) (* (cadr v1) (car v2)))
  )
)

(defun bv:vlen (v) (sqrt (bv:dot v v)))

(defun bv:unitvec (v / l)
  (setq l (bv:vlen v))
  (if (equal l 0.0 1e-9)
    (list 0.0 0.0 1.0)
    (mapcar '(lambda (x) (/ x l)) v)
  )
)

(defun bv:digits-only (s / i n c out)
  (setq out "" i 1 n (strlen s))
  (while (<= i n)
    (setq c (substr s i 1))
    (if (and (>= (ascii c) 48) (<= (ascii c) 57)) (setq out (strcat out c)))
    (setq i (1+ i))
  )
  out
)

(defun bv:alldigits (s / i n ok c)
  (setq ok (> (strlen s) 0) i 1 n (strlen s))
  (while (and ok (<= i n))
    (setq c (substr s i 1))
    (if (not (and (>= (ascii c) 48) (<= (ascii c) 57))) (setq ok nil))
    (setq i (1+ i))
  )
  ok
)

(defun bv:next-name (prefix / rec nm suf maxn num plen)
  (setq maxn 0 plen (strlen prefix))
  (setq rec (tblnext "VIEW" T))
  (while rec
    (setq nm (cdr (assoc 2 rec)))
    (if (and nm (>= (strlen nm) (1+ plen))
             (= (strcase (substr nm 1 plen)) (strcase prefix)))
      (progn
        (setq suf (substr nm (1+ plen)))
        (if (bv:alldigits suf)
          (progn (setq num (atoi suf)) (if (> num maxn) (setq maxn num)))
        )
      )
    )
    (setq rec (tblnext "VIEW"))
  )
  (strcat prefix (itoa (1+ maxn)))
)

(defun bv:print-settings ()
  (princ "\n==== BOXVIEW SETTINGS ====")
  (princ (strcat "\n  P  View-name prefix            : " *BV:PREFIX*))
  (princ (strcat "\n  M  Zoom margin (% per side)    : " (rtos *BV:MARGIN* 2 2) "%"))
  (princ "\n  Q  Done")
)

(defun bv:show-settings ( / kw done newstr newval)
  (setq done nil)
  (while (not done)
    (bv:print-settings)
    (initget "P M Q")
    (setq kw (getkword "\nOption [P/M/Q] <Q>: "))
    (cond
      ((= kw "P")
       (setq newstr (getstring t (strcat "View-name prefix <" *BV:PREFIX* ">: ")))
       (if (/= newstr "") (setq *BV:PREFIX* newstr))
      )
      ((= kw "M")
       (initget 4)
       (setq newval (getreal (strcat "Zoom margin percent per side <" (rtos *BV:MARGIN* 2 2) ">: ")))
       (if newval (setq *BV:MARGIN* newval))
      )
      ((or (null kw) (= kw "Q")) (setq done T))
    )
  )
)

(defun bv:pick-tolerance ( / vsize scrsize h wuperpix pb)
  (setq vsize (getvar "VIEWSIZE"))
  (setq scrsize (getvar "SCREENSIZE"))
  (setq h (cadr scrsize))
  (if (or (null h) (<= h 0)) (setq h 1000.0))
  (setq wuperpix (/ vsize (float h)))
  (setq pb (getvar "PICKBOX"))
  (if (or (null pb) (< pb 1)) (setq pb 3))
  (* (float pb) wuperpix)
)

(defun bv:resolve-ent (pt / tol gbox p1 p2 ss n i en best bestd d clpt)
  (setq tol (bv:pick-tolerance))
  (setq gbox (* tol 4.0))
  (setq p1 (list (- (car pt) gbox) (- (cadr pt) gbox)))
  (setq p2 (list (+ (car pt) gbox) (+ (cadr pt) gbox)))
  (setq ss (ssget "_C" p1 p2 (list (cons 0 "LWPOLYLINE"))))
  (setq best nil bestd nil)
  (if ss
    (progn
      (setq i 0 n (sslength ss))
      (while (< i n)
        (setq en (ssname ss i))
        (setq clpt (vlax-curve-getClosestPointTo en pt))
        (setq d (distance pt clpt))
        (if (and (<= d tol) (or (null bestd) (< d bestd)))
          (setq bestd d best en)
        )
        (setq i (1+ i))
      )
    )
  )
  best
)

(defun bv:get-corners (en / edata norm elev flag closed vlist bulges nv pts v)
  (setq edata (entget en))
  (setq norm (cdr (assoc 210 edata)))
  (if (null norm) (setq norm (list 0.0 0.0 1.0)))
  (setq elev (cdr (assoc 38 edata)))
  (if (null elev) (setq elev 0.0))
  (setq flag (cdr (assoc 70 edata)))
  (if (null flag) (setq flag 0))
  (setq closed (= 1 (logand 1 flag)))
  (setq vlist nil bulges nil)
  (foreach pr edata
    (cond
      ((= (car pr) 10) (setq vlist (cons (cdr pr) vlist)))
      ((= (car pr) 42) (setq bulges (cons (cdr pr) bulges)))
    )
  )
  (setq vlist (reverse vlist))
  (setq nv (length vlist))
  (cond
    ((not closed)
     (princ "\nBOXVIEW: selected polyline is not closed -- skipped.")
     nil
    )
    ((/= nv 4)
     (princ (strcat "\nBOXVIEW: selected polyline has " (itoa nv) " vertices (need 4) -- skipped."))
     nil
    )
    ((vl-some '(lambda (b) (/= b 0.0)) bulges)
     (princ "\nBOXVIEW: selected polyline has an arc segment (nonzero bulge) -- not a rectangle, skipped.")
     nil
    )
    (T
      (setq pts nil)
      (foreach v vlist
        (setq pts (cons (trans (list (car v) (cadr v) elev) norm 0) pts))
      )
      (list (reverse pts) norm)
    )
  )
)

(defun bv:angdiff (a1 a2 / d)
  (setq d (- a2 a1))
  (while (> d pi) (setq d (- d (* 2.0 pi))))
  (while (< d (- pi)) (setq d (+ d (* 2.0 pi))))
  d
)

(defun bv:check-rect (pts / i p0 p1 p2 a1 a2 d ok tol)
  (setq ok T i 0 tol (/ pi 180.0))
  (while (< i 4)
    (setq p0 (nth (rem (+ i 3) 4) pts)
          p1 (nth i pts)
          p2 (nth (rem (+ i 1) 4) pts))
    (setq a1 (angle p1 p0) a2 (angle p1 p2))
    (setq d (abs (- (abs (bv:angdiff a1 a2)) (/ pi 2.0))))
    (if (> d tol) (setq ok nil))
    (setq i (1+ i))
  )
  ok
)

(defun bv:bottom-edge-index (pts / i best bestY midY p1 p2)
  (setq best 0 bestY nil i 0)
  (while (< i 4)
    (setq p1 (nth i pts) p2 (nth (rem (1+ i) 4) pts))
    (setq midY (/ (+ (cadr p1) (cadr p2)) 2.0))
    (if (or (null bestY) (< midY bestY)) (setq bestY midY best i))
    (setq i (1+ i))
  )
  best
)

(defun bv:build-ucs-points (pts normal bottomidx / pA pB cen xdir ydir dotv origin xpt yhint)
  (setq pA (nth bottomidx pts))
  (setq pB (nth (rem (1+ bottomidx) 4) pts))
  (setq cen (list (/ (apply '+ (mapcar 'car pts)) 4.0)
                  (/ (apply '+ (mapcar 'cadr pts)) 4.0)
                  (/ (apply '+ (mapcar 'caddr pts)) 4.0)))
  (setq xdir (bv:unitvec (mapcar '- pB pA)))
  (setq ydir (bv:unitvec (bv:cross normal xdir)))
  (setq dotv (bv:dot (mapcar '- cen pA) ydir))
  (if (< dotv 0.0)
    (progn
      (setq origin pB xpt pA)
      (setq xdir (bv:unitvec (mapcar '- xpt origin)))
      (setq ydir (bv:unitvec (bv:cross normal xdir)))
    )
    (setq origin pA xpt pB)
  )
  (setq yhint (mapcar '+ origin ydir))
  (list origin xpt yhint)
)

(defun bv:process-one (en prefix margin / result pts normal bidx ucspts
                        origin xpt yhint localpts minx maxx miny maxy
                        w h padx pady viewname)
  (setq result (bv:get-corners en))
  (if (null result)
    nil
    (progn
      (setq pts (car result) normal (cadr result))
      (if (not (bv:check-rect pts))
        (princ "\nBOXVIEW: WARNING -- corners are not ~90 deg; proceeding anyway.")
      )
      (setq bidx (bv:bottom-edge-index pts))
      (setq ucspts (bv:build-ucs-points pts normal bidx))
      (setq origin (nth 0 ucspts) xpt (nth 1 ucspts) yhint (nth 2 ucspts))

      (setq *BV:SAVED-UCSVIEW* (getvar "UCSVIEW"))
      (if (vl-catch-all-error-p (vl-catch-all-apply 'setvar (list "UCSVIEW" 1)))
        (princ "\nBOXVIEW: WARNING -- could not set UCSVIEW to 1; saved view's UCS association depends on its current ambient value.")
      )

      (setq *BV:OPEN-TEMPVIEW* (strcat "BVCKPT" (bv:digits-only (rtos (getvar "CDATE") 2 6))))
      (command "_.-VIEW" "_Save" *BV:OPEN-TEMPVIEW*)

      (command "_.UCS" "_World")
      (command "_.UCS" origin xpt yhint)
      (command "_.PLAN" "")

      (setq localpts (mapcar '(lambda (p) (trans p 0 1)) pts))
      (setq minx (apply 'min (mapcar 'car localpts)))
      (setq maxx (apply 'max (mapcar 'car localpts)))
      (setq miny (apply 'min (mapcar 'cadr localpts)))
      (setq maxy (apply 'max (mapcar 'cadr localpts)))
      (setq w (- maxx minx) h (- maxy miny))
      (setq padx (* w (/ margin 100.0)) pady (* h (/ margin 100.0)))
      (setq minx (- minx padx) maxx (+ maxx padx))
      (setq miny (- miny pady) maxy (+ maxy pady))

      (command "_.ZOOM" "_Window" (list minx miny) (list maxx maxy))

      (setq viewname (bv:next-name prefix))
      (command "_.-VIEW" "_Save" viewname)

      (command "_.-VIEW" "_Restore" *BV:OPEN-TEMPVIEW*)
      (command "_.-VIEW" "_Delete" *BV:OPEN-TEMPVIEW*)
      (setq *BV:OPEN-TEMPVIEW* nil)

      (setvar "UCSVIEW" *BV:SAVED-UCSVIEW*)
      (setq *BV:SAVED-UCSVIEW* nil)

      (princ (strcat "\nBOXVIEW: saved \"" viewname "\" (no layer snapshot)."))
      viewname
    )
  )
)

(defun bv:pick-one ( / pt en)
  (initget "S")
  (setq pt (getpoint "\nSelect rectangle (Enter to exit, S for settings): "))
  (cond
    ((and pt (= (type pt) 'STR) (= pt "S")) 'settings)
    ((not pt) 'exit)
    (T
      (setq en (bv:resolve-ent pt))
      (if en en 'miss)
    )
  )
)

(defun c:BOXVIEW ( / *error* saved-cmdecho done r)

  (defun *error* (msg)
    (if *BV:SAVED-UCSVIEW*
      (progn (setvar "UCSVIEW" *BV:SAVED-UCSVIEW*) (setq *BV:SAVED-UCSVIEW* nil))
    )
    (if saved-cmdecho (setvar "CMDECHO" saved-cmdecho))
    (if *BV:OPEN-TEMPVIEW*
      (progn
        (vl-catch-all-apply 'command-s (list "_.-VIEW" "_Restore" *BV:OPEN-TEMPVIEW*))
        (vl-catch-all-apply 'command-s (list "_.-VIEW" "_Delete" *BV:OPEN-TEMPVIEW*))
        (setq *BV:OPEN-TEMPVIEW* nil)
      )
    )
    (if (and msg (not (member msg '("Function cancelled" "quit / exit abort"))))
      (princ (strcat "\nBOXVIEW error: " msg))
    )
    (princ)
  )

  (setq *BV:OPEN-TEMPVIEW* nil)
  (setq *BV:SAVED-UCSVIEW* nil)
  (setq saved-cmdecho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq done nil)
  (while (not done)
    (setq r (bv:pick-one))
    (cond
      ((eq r 'exit) (setq done T))
      ((eq r 'settings) (bv:show-settings))
      ((eq r 'miss) (princ "\nBOXVIEW: no closed 4-vertex LWPOLYLINE found at that pick -- try again."))
      (T (bv:process-one r *BV:PREFIX* *BV:MARGIN*))
    )
  )

  (setvar "CMDECHO" saved-cmdecho)
  (princ)
)

(princ "\nBOXVIEW loaded. Type BOXVIEW to run it.")
(princ)
