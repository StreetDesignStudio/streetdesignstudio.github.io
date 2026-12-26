;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSVPSYNC — Copy viewport scale, twist, and VP-frozen layers via ActiveX and VPLAYER
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:vpsync-locked-p (layName / tbl flg)
  (setq tbl (tblsearch "LAYER" layName))
  (if tbl
    (progn
      (setq flg (cdr (assoc 70 tbl)))
      (and flg (= 4 (logand flg 4)))
    )
    nil
  )
)

(defun sds:vpsync-frozen-names (vpEnt / ed pair val lyrEd lyrNm xd app xdPair up seen out)
  (setq seen nil out nil
        ed (entget vpEnt '("ACAD")))
  (foreach pair ed
    (if (or (= (car pair) 331) (= (car pair) 341))
      (progn
        (setq val (cdr pair) lyrNm nil)
        (cond
          ((= (type val) 'ENAME)
            (setq lyrEd (entget val)
                  lyrNm (if lyrEd (cdr (assoc 2 lyrEd)) nil))
          )
          ((= (type val) 'STR)
            (setq lyrNm val)
          )
        )
        (if (and (= (type lyrNm) 'STR)
                 (not (member (setq up (strcase lyrNm)) seen)))
          (setq seen (cons up seen)
                out (cons lyrNm out))
        )
      )
    )
  )
  (setq xd (cdr (assoc -3 ed)))
  (if xd
    (foreach app xd
      (if (and (= (type (car app)) 'STR) (= (strcase (car app)) "ACAD"))
        (foreach xdPair (cdr app)
          (if (and (= (car xdPair) 1003) (= (type (cdr xdPair)) 'STR)
                   (not (member (setq up (strcase (cdr xdPair))) seen)))
            (setq seen (cons up seen)
                  out (cons (cdr xdPair) out))
          )
        )
      )
    )
  )
  (reverse out)
)

(defun sds:vpsync-join-csv (names / acc nm)
  (setq acc "")
  (foreach nm names
    (setq acc (if (= acc "") nm (strcat acc "," nm)))
  )
  acc
)

(defun sds:vpsync-restore-state (vpObj wasOn wasLocked)
  (if vpObj
    (progn
      (if wasLocked
        (vl-catch-all-apply 'vla-put-DisplayLocked (list vpObj wasLocked))
      )
      (if wasOn
        (vl-catch-all-apply 'vla-put-ViewportOn (list vpObj wasOn))
      )
    )
  )
)

(defun C:SDSVPSYNC ( / *error* old-ce sds-undo-doc undo-on
                       pick srcEnt srcEd srcKind srcId srcObj srcScale srcTwist
                       srcFrzNames frzCsv ss idx nLen tgtEnt tgtEd tgtLay vpId
                       tgtObj wasLocked wasOn origCtr syncCnt skipCnt)
  (defun *error* (msg)
    (sds:vpsync-restore-state tgtObj wasOn wasLocked)
    (setq tgtObj nil wasOn nil wasLocked nil)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSVPSYNC error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on nil
        tgtObj nil
        wasLocked nil
        wasOn nil)
  (setvar "CMDECHO" 0)
  (vla-StartUndoMark sds-undo-doc)
  (setq undo-on T)

  (setq pick (entsel "\nSelect source template viewport: "))
  (if (null pick)
    (princ "\nSDSVPSYNC: No source viewport selected.")
    (progn
      (setq srcEnt (car pick)
            srcEd (entget srcEnt)
            srcKind (if (assoc 0 srcEd) (strcase (cdr (assoc 0 srcEd))) "")
            srcId (cdr (assoc 69 srcEd)))
      (cond
        ((/= srcKind "VIEWPORT")
          (princ "\nSDSVPSYNC: Source object is not a VIEWPORT.")
        )
        ((= srcId 1)
          (princ "\nSDSVPSYNC: Cannot use the overall Paper Space viewport as template.")
        )
        (T
          (setq srcObj (vlax-ename->vla-object srcEnt)
                srcScale (vla-get-CustomScale srcObj)
                srcTwist (vla-get-TwistAngle srcObj)
                srcFrzNames (sds:vpsync-frozen-names srcEnt)
                frzCsv (sds:vpsync-join-csv srcFrzNames))
          (if (or (null srcScale) (<= srcScale 0.0))
            (princ "\nSDSVPSYNC: Source viewport has invalid scale.")
            (progn
              (princ "\nSelect target viewports to synchronize: ")
              (setq ss (ssget '((0 . "VIEWPORT"))))
              (if (null ss)
                (princ "\nSDSVPSYNC: No target viewports selected.")
                (progn
                  (setq syncCnt 0 skipCnt 0 idx 0 nLen (sslength ss))
                  (while (< idx nLen)
                    (setq tgtEnt (ssname ss idx))
                    (if (not (equal tgtEnt srcEnt))
                      (progn
                        (setq tgtEd (entget tgtEnt)
                              vpId (cdr (assoc 69 tgtEd))
                              tgtLay (if (assoc 8 tgtEd) (cdr (assoc 8 tgtEd)) ""))
                        (cond
                          ((= vpId 1) nil)
                          ((sds:vpsync-locked-p tgtLay)
                            (setq skipCnt (1+ skipCnt))
                          )
                          (T
                            (setq tgtObj (vlax-ename->vla-object tgtEnt)
                                  wasLocked (vla-get-DisplayLocked tgtObj)
                                  wasOn (vla-get-ViewportOn tgtObj)
                                  origCtr (vla-get-Center tgtObj))
                            (if (= wasLocked :vlax-true)
                              (vla-put-DisplayLocked tgtObj :vlax-false)
                            )
                            (if (= wasOn :vlax-false)
                              (vla-put-ViewportOn tgtObj :vlax-true)
                            )
                            (vl-catch-all-apply 'vla-put-StandardScale (list tgtObj 0))
                            (vl-catch-all-apply 'vla-put-CustomScale (list tgtObj srcScale))
                            (vl-catch-all-apply 'vla-put-TwistAngle (list tgtObj srcTwist))
                            (vl-catch-all-apply 'vla-put-Center (list tgtObj origCtr))
                            (sds:vpsync-restore-state tgtObj wasOn wasLocked)
                            (setq tgtObj nil wasOn nil wasLocked nil)
                            (command "_.VPLAYER" "_Thaw" "*" "_Select" tgtEnt "" "")
                            (if (/= frzCsv "")
                              (command "_.VPLAYER" "_Freeze" frzCsv "_Select" tgtEnt "" "")
                            )
                            (setq syncCnt (1+ syncCnt))
                          )
                        )
                      )
                    )
                    (setq idx (1+ idx))
                  )
                  (princ (strcat "\nSDSVPSYNC: Synchronized " (itoa syncCnt)
                                 " target viewport(s)"
                                 (if (> skipCnt 0)
                                   (strcat " (skipped " (itoa skipCnt) " on locked layers).")
                                   ".")))
                )
              )
            )
          )
        )
      )
    )
  )

  (if old-ce (setvar "CMDECHO" old-ce))
  (if (and undo-on sds-undo-doc)
    (progn
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-on nil)
    )
  )
  (princ)
)

(princ)
