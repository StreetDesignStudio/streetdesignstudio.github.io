;;; DTAPER.lsp
;;;
;;; Places one taper dimension directly.
;;;
;;; Use it: Place a single taper dimension directly.
;;;
;;; Command: DTAPER
;;; Settings: DCCFG (included in this file)
;;; Also loads: DCOMBO (used by DTAPER)
;;; From the EASYANNO suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *dc-offset*    3.5)

(setq *dc-tolerance* 250.0)

(setq *dc-arrow-block* "DIM-ARROW")

(defun c:DCCFG (/ newval newtol run)
  (princ "\n--- DCOMBO CONFIG ---")
  (princ "\n  Offset    : dimension line distance from picked points")
  (princ "\n  Tolerance : ratio >= this uses plain dim; < this tags TAPER")
  (princ "\n---------------------")

  (setq newval (getdist (strcat "\nOffset <" (rtos *dc-offset* 2 4) ">: ")))
  (if newval (setq *dc-offset* newval))

  (setq newtol (getreal (strcat "\nTaper tolerance ratio (N:1) <" (rtos *dc-tolerance* 2 1) ">: ")))
  (if newtol (setq *dc-tolerance* newtol))

  (princ (strcat "\n  Offset=" (rtos *dc-offset* 2 4)
                 "  Tolerance=" (rtos *dc-tolerance* 2 1) ":1"))

  (initget "Y N")
  (setq run (getkword "\nRun DCOMBO now? [Y/N] <Y>: "))
  (if (or (not run) (= run "Y")) (c:DCOMBO))
  (princ)
)

(defun c:DCOMBO (/ result)
  (while
    (progn
      (setq result (vl-catch-all-apply 'dc:place-one (list nil)))
      (cond
        ((vl-catch-all-error-p result)
         (princ (strcat "\nDCOMBO error: " (vl-catch-all-error-message result)))
         nil
        )
        ((= result 'cancelled) nil)
        (result nil)
        (t t)
      )
    )
  )
  (princ)
)

(defun c:DTAPER (/ result)
  (setq result (vl-catch-all-apply 'dc:place-one (list t)))
  (if (vl-catch-all-error-p result)
    (princ (strcat "\nDTAPER error: " (vl-catch-all-error-message result)))
  )
  (princ)
)

(defun dc:avoid37 (raw / r m d1 d2)
  (setq r (fix (+ raw 0.5)))
  (setq m (rem r 10))
  (if (and (>= r 10) (< r 100) (or (= m 3) (= m 7)))
    (progn
      (setq d1 (abs (- raw (float (1- r))))
            d2 (abs (- raw (float (1+ r)))))
      (setq r (if (< d1 d2) (1- r) (1+ r)))
    )
  )
  r
)

(defun dc:place-one (force-taper / pt1 pt2 ang perp-ang side yscale dimpt
                       dx dy length vdelta ratio ratio-str use-taper taper-mode
                       taper-override old-dimtih old-dimtoh old-error
                       old-selcycle grdata curpt prev-side d1 d2
                       first-pick arrows-placed cancelled
                       dim-ent dim-layer old-clayer old-cmdecho undo-open)

  (setq old-error    *error*
        old-cmdecho  (getvar "CMDECHO")
        old-selcycle (getvar "SELECTIONCYCLING")
        old-dimtih    (getvar "DIMTIH")
        old-dimtoh    (getvar "DIMTOH")
        old-clayer    (getvar "CLAYER")
        undo-open     nil)
  (defun *error* (msg)
    (if undo-open
      (progn
        (vl-catch-all-apply 'command-s (list "_.UNDO" "_END"))
        (setq undo-open nil)))
    (setvar "SELECTIONCYCLING" old-selcycle)
    (setvar "DIMTIH" old-dimtih)
    (setvar "DIMTOH" old-dimtoh)
    (setvar "CLAYER" old-clayer)
    (setvar "CMDECHO" old-cmdecho)
    (setq *error* old-error)
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nDCOMBO error: " msg))
    )
    (princ)
  )

  (setq taper-mode (if (= force-taper t) t nil))

  (setq cancelled nil)

  (if (and (not taper-mode) (/= force-taper 'plain))
    (progn
      (initget "T")
      (setq first-pick (getpoint "\nFirst dimension point (or T for taper): "))
      (if (and first-pick (= (type first-pick) 'STR) (= first-pick "T"))
        (setq taper-mode t)
        (setq pt1 first-pick)
      )
    )
  )
  (if (and (not taper-mode) (= force-taper 'plain))
    (setq pt1 (getpoint "\nFirst dimension point: "))
  )

  (if (not taper-mode)
    (progn
      (if (not pt1)
        (setq cancelled t)
        (progn
          (setq pt2 (getpoint pt1 "\nSecond dimension point: "))
          (if (not pt2) (setq cancelled t))
        )
      )
    )
    (progn

      (setvar "CMDECHO" 0)
      (setq pt1 (getpoint "\nTaper dimension - first point: "))
      (if (not pt1)
        (setq cancelled t)
        (progn
          (setq pt2 (getpoint pt1 "\nTaper dimension - second point: "))
          (if (not pt2) (setq cancelled t))
        )
      )
    )
  )

  (if (not cancelled)
    (progn
      (setq ang      (angle pt1 pt2)
            perp-ang (+ ang (* pi 0.5))
            dx       (- (car  pt2) (car  pt1))
            dy       (- (cadr pt2) (cadr pt1))
            length   (distance pt1 pt2)
            vdelta   (abs dy)
      )

      (if (not taper-mode)
        (setq use-taper nil ratio-str "n/a")
        (if (= vdelta 0.0)
          (setq use-taper nil ratio-str "n/a")
          (progn
            (setq ratio     (if (>= (/ length vdelta) 100.0)
                              (* 5 (fix (+ (/ (/ length vdelta) 5.0) 0.5)))
                              (dc:avoid37 (/ length vdelta))
                            )
                  ratio-str (itoa ratio)
            )
            (if (>= ratio *dc-tolerance*)
              (setq use-taper nil)
              (setq use-taper t taper-override (strcat "<>TAPER@" ratio-str ":1"))
            )
          )
        )
      )

      (princ "\nMove the cursor to the side you want the dimension on, then click: ")
      (setq prev-side nil)
      (setvar "SELECTIONCYCLING" 0)
      (while
        (progn
          (setq grdata (grread t 15 0))
          (cond
            ((= (car grdata) 5)
             (setq curpt (cadr grdata)
                   side  (dc:side-of-line pt1 pt2 curpt)
             )
             (if (/= side prev-side)
               (progn
                 (if prev-side
                   (progn
                     (setq d1 (polar pt1 perp-ang (* (if (= prev-side 1) 1.0 -1.0) *dc-offset*))
                           d2 (polar pt2 perp-ang (* (if (= prev-side 1) 1.0 -1.0) *dc-offset*))
                     )
                     (grdraw pt1 d1 0) (grdraw pt2 d2 0) (grdraw d1 d2 0)
                   )
                 )
                 (setq d1 (polar pt1 perp-ang (* (if (= side 1) 1.0 -1.0) *dc-offset*))
                       d2 (polar pt2 perp-ang (* (if (= side 1) 1.0 -1.0) *dc-offset*))
                 )
                 (grdraw pt1 d1 1) (grdraw pt2 d2 1) (grdraw d1 d2 1)
                 (setq prev-side side)
               )
             )
             t
            )
            ((= (car grdata) 3)
             (setq curpt (cadr grdata)
                   side  (dc:side-of-line pt1 pt2 curpt)
             )
             (if prev-side
               (progn
                 (setq d1 (polar pt1 perp-ang (* (if (= prev-side 1) 1.0 -1.0) *dc-offset*))
                       d2 (polar pt2 perp-ang (* (if (= prev-side 1) 1.0 -1.0) *dc-offset*))
                 )
                 (grdraw pt1 d1 0) (grdraw pt2 d2 0) (grdraw d1 d2 0)
               )
             )
             nil
            )
            (t t)
          )
        )
      )

      (setvar "SELECTIONCYCLING" old-selcycle)

      (setq yscale (if (= side 1) 1.0 -1.0)
            dimpt  (polar pt1 perp-ang (* yscale *dc-offset*))
      )

      (setvar "CMDECHO" 0)
      (command "_.UNDO" "_BEGIN")
      (setq undo-open t)

      (if (/= old-dimtih 0) (setvar "DIMTIH" 0))
      (if (/= old-dimtoh 0) (setvar "DIMTOH" 0))
      (command "_.DIMALIGNED" pt1 pt2 dimpt)
      (if (/= old-dimtih 0) (setvar "DIMTIH" old-dimtih))
      (if (/= old-dimtoh 0) (setvar "DIMTOH" old-dimtoh))

      (setq dim-ent   (entlast)
            dim-layer (if dim-ent (cdr (assoc 8 (entget dim-ent))) (getvar "CLAYER"))
      )

      (if (and use-taper dim-ent)
        (vla-put-TextOverride (vlax-ename->vla-object dim-ent) taper-override)
      )

      (if (/= (strcase dim-layer) (strcase old-clayer))
        (setvar "CLAYER" dim-layer))

      (setq arrows-placed (tblsearch "BLOCK" *dc-arrow-block*))
      (if arrows-placed
        (progn
          (command "_.INSERT" *dc-arrow-block* pt1 -1.0 yscale (angtos ang 0 8))
          (command "_.INSERT" *dc-arrow-block* pt2 1.0 yscale (angtos ang 0 8))
        )
      )

      (if (/= (strcase dim-layer) (strcase old-clayer))
        (setvar "CLAYER" old-clayer))

      (command "_.UNDO" "_END")
      (setq undo-open nil)
    )
  )

  (if (not cancelled)
    (progn
      (cond
        ((= ratio-str "n/a")
         (if taper-mode
           (princ "\nNo vertical difference along that UCS, so no taper ratio - placed as a plain dimension.")
         )
        )
        (use-taper
         (princ (strcat "\nTaper ratio " ratio-str ":1 - dimension tagged TAPER@" ratio-str ":1."))
        )
        (taper-mode
         (princ (strcat "\nTaper ratio " ratio-str ":1 is at or above the " (rtos *dc-tolerance* 2 0)
                         ":1 tolerance, so this was placed as a plain dimension, not tagged as a taper."))
        )
      )
      (if (not arrows-placed)
        (princ "\nNo arrow block found in this drawing - dimension placed without arrows.")
      )
    )
  )

  (setvar "SELECTIONCYCLING" old-selcycle)
  (setvar "DIMTIH" old-dimtih)
  (setvar "DIMTOH" old-dimtoh)
  (setvar "CLAYER" old-clayer)
  (setvar "CMDECHO" old-cmdecho)
  (setq *error* old-error)
  (princ)
  (cond (cancelled 'cancelled) (taper-mode t) (t nil))
)

(defun dc:side-of-line (p1 p2 testpt / dx dy tx ty cross)
  (setq dx (- (car p2) (car p1))  dy (- (cadr p2) (cadr p1))
        tx (- (car testpt) (car p1))  ty (- (cadr testpt) (cadr p1))
        cross (- (* dx ty) (* dy tx))
  )
  (if (>= cross 0) 1 -1)
)

(princ "\nDTAPER loaded. Type DTAPER to run it.")
(princ)
