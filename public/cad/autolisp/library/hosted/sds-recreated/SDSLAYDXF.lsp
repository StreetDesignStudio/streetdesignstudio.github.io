;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSLAYDXF — Export each populated layer to its own separate standalone DXF/DWG file
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:laydxf-norm-dir (raw / dir lastCh)
  (setq dir (if (= (type raw) 'STR) (vl-string-trim " \t\r\n" raw) ""))
  (if (= dir "")
    (progn
      (setq dir (getvar "DWGPREFIX"))
      (if (/= (type dir) 'STR)
        (setq dir "")
      )
    )
  )
  (if (> (strlen dir) 0)
    (progn
      (setq lastCh (substr dir (strlen dir) 1))
      (if (and (/= lastCh "\\") (/= lastCh "/"))
        (setq dir (strcat dir "\\"))
      )
    )
  )
  dir
)

(defun sds:laydxf-safe-name (raw / bad idx len ch out)
  (setq bad "\\/:*?\"<>|"
        idx 1
        len (strlen raw)
        out "")
  (while (<= idx len)
    (setq ch (substr raw idx 1))
    (if (vl-string-search ch bad)
      (setq out (strcat out "_"))
      (setq out (strcat out ch))
    )
    (setq idx (1+ idx))
  )
  (setq out (vl-string-trim " ." out))
  (if (= out "") "LAYER" out)
)

(defun sds:laydxf-unique-stem (stem usedKeys / cand n)
  (setq cand stem
        n 2)
  (while (member (strcase cand) usedKeys)
    (setq cand (strcat stem "_" (itoa n))
          n (1+ n))
  )
  cand
)

(defun sds:laydxf-drop-ss (ssets setKey / prior)
  (setq prior (vl-catch-all-apply 'vla-Item (list ssets setKey)))
  (if (and prior (not (vl-catch-all-error-p prior)))
    (vl-catch-all-apply 'vla-Delete (list prior))
  )
)

(defun sds:laydxf-group-ms (pat / en ed etype tab psFlag isMs layName
                                  patUp groups entry)
  (setq patUp (strcase pat)
        groups nil
        en (entnext))
  (while en
    (setq ed (entget en)
          etype (cdr (assoc 0 ed)))
    (if (and (= (type etype) 'STR)
             (not (member (strcase etype) '("VERTEX" "ATTRIB" "SEQEND"))))
      (progn
        (setq tab (cdr (assoc 410 ed))
              psFlag (cdr (assoc 67 ed))
              isMs (if (= (type tab) 'STR)
                     (= (strcase tab) "MODEL")
                     (or (null psFlag) (= psFlag 0))))
        (if isMs
          (progn
            (setq layName (cdr (assoc 8 ed)))
            (if (and (= (type layName) 'STR)
                     (wcmatch (strcase layName) patUp))
              (progn
                (setq entry (assoc layName groups))
                (if entry
                  (setq groups (subst (cons layName (cons en (cdr entry))) entry groups))
                  (setq groups (cons (list layName en) groups))
                )
              )
            )
          )
        )
      )
    )
    (setq en (entnext en))
  )
  (reverse groups)
)

(defun C:SDSLAYDXF ( / *error* old-ce doc rawDir folder rawPat pat
                       groups ssets setKey tmpSS usedKeys grp layName
                       enames en obj objs stem outPath sa wRes exported)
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
      (princ (strcat "\nSDSLAYDXF error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        doc (vla-get-ActiveDocument (vlax-get-acad-object))
        tmpSS nil
        setKey "SDS_LAYDXF_TMP"
        usedKeys nil
        exported 0)
  (setvar "CMDECHO" 0)

  (setq rawDir (getstring T "\nOutput folder <drawing folder>: "))
  (setq folder (sds:laydxf-norm-dir rawDir))

  (setq rawPat (getstring T "\nLayer name wildcard <*>: "))
  (setq pat (if (= (type rawPat) 'STR) (vl-string-trim " \t\r\n" rawPat) ""))
  (if (= pat "")
    (setq pat "*")
  )

  (setq groups (sds:laydxf-group-ms pat))
  (if (null groups)
    (princ (strcat "\nSDSLAYDXF: No populated Model Space layers matched \"" pat "\". Exported 0 files."))
    (progn
      (setq ssets (vla-get-SelectionSets doc))
      (foreach grp groups
        (setq layName (car grp)
              enames (reverse (cdr grp))
              objs nil)
        (foreach en enames
          (setq obj (vl-catch-all-apply 'vlax-ename->vla-object (list en)))
          (if (and obj (not (vl-catch-all-error-p obj)))
            (setq objs (cons obj objs))
          )
        )
        (setq objs (reverse objs))
        (if objs
          (progn
            (setq stem (sds:laydxf-unique-stem (sds:laydxf-safe-name layName) usedKeys)
                  usedKeys (cons (strcase stem) usedKeys)
                  outPath (strcat folder stem ".dxf"))
            (sds:laydxf-drop-ss ssets setKey)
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
              (princ (strcat "\n  [WARN] Failed exporting layer \"" layName "\": "
                             (vl-catch-all-error-message wRes)))
              (setq exported (1+ exported))
            )
          )
        )
      )
      (princ (strcat "\nSDSLAYDXF: Exported " (itoa exported)
                     " layer file(s) to " folder))
    )
  )

  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
