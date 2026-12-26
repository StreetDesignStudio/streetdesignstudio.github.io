;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSCPY2DWG — Export selected objects cleanly to a standalone DWG/DXF file
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:cpydwg-trim (val)
  (if (= (type val) 'STR)
    (vl-string-trim " \t\r\n" val)
    ""
  )
)

(defun sds:cpydwg-drop-ss (ssets setKey / prior)
  (setq prior (vl-catch-all-apply 'vla-Item (list ssets setKey)))
  (if (and prior (not (vl-catch-all-error-p prior)))
    (vl-catch-all-apply 'vla-Delete (list prior))
  )
)

(defun sds:cpydwg-to-vla (ss / idx cnt obj acc)
  (setq idx 0
        cnt (sslength ss)
        acc nil)
  (while (< idx cnt)
    (setq obj (vl-catch-all-apply 'vlax-ename->vla-object (list (ssname ss idx))))
    (if (and obj (not (vl-catch-all-error-p obj)))
      (setq acc (cons obj acc))
    )
    (setq idx (1+ idx))
  )
  (reverse acc)
)

(defun C:SDSCPY2DWG ( / *error* old-ce doc ss outPath ssets setKey
                        tmpSS objs sa wRes)
  (defun *error* (msg)
    (if tmpSS
      (progn
        (vl-catch-all-apply 'vla-Delete (list tmpSS))
        (setq tmpSS nil)
      )
    )
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSCPY2DWG error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        doc (vla-get-ActiveDocument (vlax-get-acad-object))
        tmpSS nil
        setKey "SDS_WBLK_TMP")
  (setvar "CMDECHO" 0)

  (princ "\nSelect objects to export: ")
  (setq ss (ssget))
  (cond
    ((or (null ss) (= (sslength ss) 0))
      (princ "\nSDSCPY2DWG: No objects selected.")
    )
    (T
      (setq outPath (sds:cpydwg-trim (getstring T "\nOutput DWG/DXF file path: ")))
      (if (= outPath "")
        (princ "\nSDSCPY2DWG: Blank output path; export cancelled.")
        (progn
          (setq objs (sds:cpydwg-to-vla ss))
          (if (null objs)
            (princ "\nSDSCPY2DWG: No exportable objects found in selection.")
            (progn
              (setq ssets (vla-get-SelectionSets doc))
              (sds:cpydwg-drop-ss ssets setKey)
              (setq tmpSS (vla-Add ssets setKey))
              (setq sa (vlax-make-safearray
                         vlax-vbObject
                         (cons 0 (1- (length objs)))))
              (vlax-safearray-fill sa objs)
              (vla-AddItems tmpSS sa)
              (setq wRes (vl-catch-all-apply 'vla-Wblock (list doc outPath tmpSS)))
              (vl-catch-all-apply 'vla-Delete (list tmpSS))
              (setq tmpSS nil)
              (if (vl-catch-all-error-p wRes)
                (princ (strcat "\nSDSCPY2DWG: Export failed -> "
                               (vl-catch-all-error-message wRes)))
                (princ (strcat "\nSDSCPY2DWG: Exported " (itoa (length objs))
                               " object(s) to " outPath))
              )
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
