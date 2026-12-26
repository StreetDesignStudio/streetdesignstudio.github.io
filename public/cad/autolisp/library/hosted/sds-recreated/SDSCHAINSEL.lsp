;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSCHAINSEL — Chain-select all connected lines, arcs, and polylines from one pick
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:chnsel-on-tab-p (ed ctab / tab)
  (setq tab (cdr (assoc 410 ed)))
  (if (null tab)
    T
    (= (strcase tab) (strcase ctab))
  )
)

(defun sds:chnsel-open-curve-p (ed / etype flg70)
  (setq etype (cdr (assoc 0 ed)))
  (cond
    ((or (= etype "LINE") (= etype "ARC")) T)
    ((= etype "LWPOLYLINE")
      (setq flg70 (if (cdr (assoc 70 ed)) (cdr (assoc 70 ed)) 0))
      (= (logand flg70 1) 0)
    )
    (T nil)
  )
)

(defun sds:chnsel-endpoints (en / p1 p2)
  (setq p1 (vl-catch-all-apply 'vlax-curve-getStartPoint (list en))
        p2 (vl-catch-all-apply 'vlax-curve-getEndPoint (list en))
  )
  (if (or (vl-catch-all-error-p p1) (vl-catch-all-error-p p2) (null p1) (null p2))
    nil
    (list p1 p2)
  )
)

(defun sds:chnsel-near-p (a1 a2 b1 b2 tolLim)
  (or (<= (distance a1 b1) tolLim)
      (<= (distance a1 b2) tolLim)
      (<= (distance a2 b1) tolLim)
      (<= (distance a2 b2) tolLim)
  )
)

(defun sds:chnsel-collect-pool (ctab seedHdl / en ed hdl pts pool)
  (setq pool nil
        en (entnext)
  )
  (while en
    (setq ed (entget en))
    (if (and (sds:chnsel-on-tab-p ed ctab)
             (sds:chnsel-open-curve-p ed))
      (progn
        (setq hdl (if (cdr (assoc 5 ed)) (strcase (cdr (assoc 5 ed))) ""))
        (if (/= hdl seedHdl)
          (progn
            (setq pts (sds:chnsel-endpoints en))
            (if pts
              (setq pool (cons (list en (car pts) (cadr pts)) pool))
            )
          )
        )
      )
    )
    (setq en (entnext en))
  )
  pool
)

(defun C:SDSCHAINSEL (/ *error* old-ce pick seedEn seedEd seedType seedHdl seedPts
                        tmp tol tolLim ctab pool queue visited cur cp1 cp2
                        unmatched item outSS)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSCHAINSEL error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq pick (entsel "\nSelect starting curve (LINE, ARC, LWPOLYLINE): "))
  (cond
    ((null pick)
      (princ "\nNo curve selected.")
    )
    (T
      (setq seedEn (car pick)
            seedEd (entget seedEn)
            seedType (cdr (assoc 0 seedEd))
      )
      (if (not (member seedType '("LINE" "ARC" "LWPOLYLINE")))
        (princ (strcat "\nUnsupported object type \"" (if seedType seedType "") "\". Pick a LINE, ARC, or LWPOLYLINE."))
        (progn
          (setq tmp (getreal "\nEndpoint gap tolerance <0.05>: "))
          (setq tol (if (null tmp) 0.05 (float tmp)))
          (if (< tol 0.0)
            (princ "\nTolerance cannot be negative.")
            (progn
              (setq visited (list seedEn))
              (if (sds:chnsel-open-curve-p seedEd)
                (progn
                  (setq seedPts (sds:chnsel-endpoints seedEn))
                  (if seedPts
                    (progn
                      (setq ctab (getvar "CTAB")
                            seedHdl (if (cdr (assoc 5 seedEd)) (strcase (cdr (assoc 5 seedEd))) "")
                            tolLim (+ tol 1e-9)
                            pool (sds:chnsel-collect-pool ctab seedHdl)
                            queue (list (list seedEn (car seedPts) (cadr seedPts)))
                      )
                      (while queue
                        (setq cur (car queue)
                              queue (cdr queue)
                              cp1 (cadr cur)
                              cp2 (caddr cur)
                              unmatched nil
                        )
                        (foreach item pool
                          (if (sds:chnsel-near-p cp1 cp2 (cadr item) (caddr item) tolLim)
                            (progn
                              (setq visited (cons (car item) visited)
                                    queue (cons item queue)
                              )
                            )
                            (setq unmatched (cons item unmatched))
                          )
                        )
                        (setq pool unmatched)
                      )
                    )
                  )
                )
              )
              (setq outSS (ssadd))
              (foreach item visited
                (ssadd item outSS)
              )
              (sssetfirst nil outSS)
              (princ (strcat "\nSDSCHAINSEL: Selected chain of " (itoa (length visited)) " curve(s)."))
            )
          )
        )
      )
    )
  )

  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
