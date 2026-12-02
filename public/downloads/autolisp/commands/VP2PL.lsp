;;; VP2PL.lsp
;;;
;;; Traces a selected viewport (rectangular or polyline-clipped) as a
;;; closed polyline, and can copy it into model space.
;;;
;;; Use it: Get a viewport's outline in model space to see exactly
;;; what a sheet covers.
;;;
;;; Command: VP2PL
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun VP2PL:CopyToVP ( srcent vppt / cpy )
  (setq cpy (entmakex (entget srcent)))
  (vl-cmdf "_.chspace" cpy "" "_." vppt)
  cpy
)

(defun VP2PL:LayerVPFrozen ( layname vpEdata / frz hit lname )
  (setq frz (vl-remove-if-not '(lambda (x) (= (car x) 331)) vpEdata)
        hit nil
  )
  (foreach pair frz
    (setq lname (cdr (assoc 2 (entget (cdr pair)))))
    (if (and lname (= (strcase lname) (strcase layname)))
      (setq hit T)
    )
  )
  hit
)

(defun VP2PL:OutputLayer ( vpEdata / cl )
  (setq cl (getvar "CLAYER"))
  (if (VP2PL:LayerVPFrozen cl vpEdata)
    (progn
      (princ (strcat "\n--> NOTE: Current layer \"" cl "\" is VP-frozen in this viewport -- polyline placed on layer 0."))
      "0"
    )
    cl
  )
)

(defun c:VP2PL ( / ss ent edata center w h ang clipid clipent clipdata
                   pts vlist elist p1 p2 p3 p4 newpl ans outlayer )

  (if (= (getvar "TILEMODE") 1)
    (progn
      (princ "\n--> ERROR: Switch to a Paper Space layout tab first.")
      (princ)
    )
    (progn
      (setq ss (ssget "_+.:E:S" '((0 . "VIEWPORT"))))
      (if (not ss)
        (progn (princ "\n--> No viewport selected.") (princ))
        (progn
          (setq ent   (ssname ss 0)
                edata (entget ent)
          )

          (setq center (cdr (assoc 10 edata))
                w      (cdr (assoc 40 edata))
                h      (cdr (assoc 41 edata))
                clipid (cdr (assoc 340 edata))
          )

          (setq outlayer (VP2PL:OutputLayer edata))

          (cond

            (clipid
              (setq clipent (vlax-ename->vla-object clipid))
              (if (member (cdr (assoc 0 (entget clipid))) '("LWPOLYLINE"))
                (progn
                  (setq clipdata (entget clipid)
                        vlist    (mapcar 'cdr
                                   (vl-remove-if-not
                                     '(lambda (x) (= (car x) 10))
                                     clipdata
                                   )
                                 )
                  )
                  (setq elist
                    (append
                      (list
                        '(0 . "LWPOLYLINE")
                        '(100 . "AcDbEntity")
                        (cons 8 outlayer)
                        '(100 . "AcDbPolyline")
                        (cons 90 (length vlist))
                        (cons 70 1)
                      )
                      (mapcar '(lambda (p) (cons 10 p)) vlist)
                    )
                  )
                  (setq newpl (entmakex elist))
                  (princ "\n--> Polyline created from viewport clip boundary.")
                )
                (progn
                  (princ "\n--> ERROR: Clip boundary is not an LWPOLYLINE (spline/region clip unsupported).")
                )
              )
            )

            ((and center w h)
              (setq p1 (list (- (car center) (/ w 2.0)) (- (cadr center) (/ h 2.0)) 0.0)
                    p2 (list (+ (car center) (/ w 2.0)) (- (cadr center) (/ h 2.0)) 0.0)
                    p3 (list (+ (car center) (/ w 2.0)) (+ (cadr center) (/ h 2.0)) 0.0)
                    p4 (list (- (car center) (/ w 2.0)) (+ (cadr center) (/ h 2.0)) 0.0)
              )
              (setq newpl
                (entmakex
                  (list
                    '(0 . "LWPOLYLINE")
                    '(100 . "AcDbEntity")
                    (cons 8 outlayer)
                    '(100 . "AcDbPolyline")
                    '(90 . 4)
                    '(70 . 1)
                    (cons 10 (list (car p1) (cadr p1)))
                    (cons 10 (list (car p2) (cadr p2)))
                    (cons 10 (list (car p3) (cadr p3)))
                    (cons 10 (list (car p4) (cadr p4)))
                  )
                )
              )
              (princ "\n--> Polyline created from viewport frame.")
            )

            (t
              (princ "\n--> ERROR: Could not read viewport geometry (DXF 10/40/41 missing).")
            )
          )

          (if newpl
            (progn
              (initget "Yes No")
              (setq ans (getkword "\nDuplicate and CHSPACE into viewport? [Yes/No] <No>: "))
              (if (= ans "Yes")
                (progn
                  (VP2PL:CopyToVP newpl (cdr (assoc 10 edata)))
                  (princ "\n--> Duplicate created and CHSPACE'd into model space.")
                )
              )
            )
          )

          (princ)
        )
      )
    )
  )
)

(princ "\nVP2PL loaded. Type VP2PL to run it.")
(princ)
