;;; PSFR.lsp
;;;
;;; Finds and replaces TEXT and MTEXT in paper space across every open
;;; drawing, then rescans to confirm nothing was missed. A wildcard
;;; pattern replaces whole strings; plain text replaces just the
;;; matching part.
;;;
;;; Use it: Update a project name or sheet total in every open title
;;; block, then confirm nothing was missed. Native FIND works one
;;; drawing at a time.
;;;
;;; Command: PSFR
;;; From the EASYTEXT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun PSFR:wcmatch-ci (str pat)
  (wcmatch (strcase str) (strcase pat))
)

(defun PSFR:has-wildcard (s)
  (or (vl-string-search "*" s)
      (vl-string-search "?" s)
      (vl-string-search "#" s)
      (vl-string-search "@" s)
      (vl-string-search "~" s)
      (vl-string-search "[" s)
      (vl-string-search "," s)
      (vl-string-search "`" s)
  )
)

(defun PSFR:str-replace-all (str old new / pos result oldlen)
  (setq oldlen (strlen old))
  (setq result "")
  (setq pos 1)
  (while (<= pos (strlen str))
    (if (and (<= (+ (1- pos) oldlen) (strlen str))
             (= (substr str pos oldlen) old)
        )
      (progn
        (setq result (strcat result new))
        (setq pos (+ pos oldlen))
      )
      (progn
        (setq result (strcat result (substr str pos 1)))
        (setq pos (1+ pos))
      )
    )
  )
  result
)

(defun PSFR:process-vla-ent (obj find new wildmode / oname grp1 newval changed)
  (setq changed nil)
  (if (not (vl-catch-all-error-p
             (setq oname (vl-catch-all-apply 'vla-get-ObjectName (list obj)))
           )
      )
    (progn
      (if (member oname '("AcDbText" "AcDbMText"))
        (progn
          (setq grp1 (vl-catch-all-apply 'vla-get-TextString (list obj)))
          (if (and grp1 (not (vl-catch-all-error-p grp1)))
            (progn
              (if wildmode
                (if (PSFR:wcmatch-ci grp1 find)
                  (progn (setq newval new) (setq changed T))
                )
                (if (vl-string-search (strcase find) (strcase grp1))
                  (progn
                    (setq newval (PSFR:str-replace-all grp1 find new))
                    (if (/= newval grp1) (setq changed T))
                  )
                )
              )
              (if changed
                (if (vl-catch-all-error-p (vl-catch-all-apply 'vla-put-TextString (list obj newval)))
                  (setq changed nil)
                )
              )
            )
          )
        )
      )
    )
  )
  changed
)

(defun PSFR:process-doc-layouts (doc find new wildmode / layouts lo blk obj i cnt docerr)
  (setq cnt 0)
  (setq docerr nil)
  (setq layouts (vl-catch-all-apply 'vla-get-Layouts (list doc)))
  (if (vl-catch-all-error-p layouts)
    (setq docerr T)
    (vlax-for lo layouts
      (if (/= (strcase (vla-get-Name lo)) "MODEL")
        (progn
          (setq blk (vl-catch-all-apply 'vla-get-Block (list lo)))
          (if (not (vl-catch-all-error-p blk))
            (vlax-for obj blk
              (if (PSFR:process-vla-ent obj find new wildmode)
                (setq cnt (1+ cnt))
              )
            )
          )
        )
      )
    )
  )
  (cons cnt docerr)
)

(defun PSFR:verify-doc-layouts (doc find wildmode / layouts lo blk obj grp1 remaining docerr oname)
  (setq remaining 0)
  (setq docerr nil)
  (setq layouts (vl-catch-all-apply 'vla-get-Layouts (list doc)))
  (if (vl-catch-all-error-p layouts)
    (setq docerr T)
    (vlax-for lo layouts
      (if (/= (strcase (vla-get-Name lo)) "MODEL")
        (progn
          (setq blk (vl-catch-all-apply 'vla-get-Block (list lo)))
          (if (not (vl-catch-all-error-p blk))
            (vlax-for obj blk
              (setq oname (vl-catch-all-apply 'vla-get-ObjectName (list obj)))
              (if (and (not (vl-catch-all-error-p oname))
                       (member oname '("AcDbText" "AcDbMText"))
                  )
                (progn
                  (setq grp1 (vl-catch-all-apply 'vla-get-TextString (list obj)))
                  (if (and grp1 (not (vl-catch-all-error-p grp1)))
                    (if wildmode
                      (if (PSFR:wcmatch-ci grp1 find) (setq remaining (1+ remaining)))
                      (if (vl-string-search (strcase find) (strcase grp1))
                        (setq remaining (1+ remaining))
                      )
                    )
                  )
                )
              )
            )
          )
        )
      )
    )
  )
  (cons remaining docerr)
)

(defun C:PSFR (/ find new wildmode docs doc total result cnt docerr errdocs
                 vresult vremaining vdocerr vtotal vflagged)

  (setq find (getstring T "\nFIND text/wildcard pattern: "))
  (if (= find "")
    (progn (princ "\nNo pattern entered. Command cancelled.") (princ) (exit))
  )

  (setq new (getstring T "\nREPLACE with (blank = delete match): "))

  (setq wildmode (PSFR:has-wildcard find))
  (if wildmode
    (princ "\n[Wildcard mode: whole TEXT/MTEXT string must match pattern; entire string content is replaced.]")
    (princ "\n[Literal mode: substring replace within TEXT/MTEXT content.]")
  )

  (setq docs (vla-get-Documents (vlax-get-acad-object)))
  (setq total 0)
  (setq errdocs '())

  (vlax-for doc docs
    (setq result (PSFR:process-doc-layouts doc find new wildmode))
    (setq cnt (car result))
    (setq docerr (cdr result))
    (if docerr
      (setq errdocs (cons (vla-get-Name doc) errdocs))
      (progn
        (setq total (+ total cnt))
        (if (> cnt 0)
          (princ (strcat "\n  " (vla-get-Name doc) ": " (itoa cnt) " replaced"))
        )
      )
    )
  )

  (princ (strcat "\nPSFR replace pass complete. Total replaced: " (itoa total) " across "
                 (itoa (fix (vla-get-Count docs))) " open drawing(s)."))
  (if errdocs
    (princ (strcat "\nSkipped (locked/inaccessible): "
                   (apply 'strcat (mapcar '(lambda (x) (strcat x " ")) errdocs))))
  )

  (princ "\n\n--- HARD VERIFY: rescanning all open drawings for original FIND pattern ---")
  (setq vtotal 0)
  (setq vflagged '())
  (vlax-for doc docs
    (setq vresult (PSFR:verify-doc-layouts doc find wildmode))
    (setq vremaining (car vresult))
    (setq vdocerr (cdr vresult))
    (cond
      (vdocerr
        (princ (strcat "\n  " (vla-get-Name doc) ": VERIFY SKIPPED (locked/inaccessible)"))
      )
      ((> vremaining 0)
        (setq vtotal (+ vtotal vremaining))
        (setq vflagged (cons (vla-get-Name doc) vflagged))
        (princ (strcat "\n  " (vla-get-Name doc) ": " (itoa vremaining)
                        " MATCH(ES) STILL PRESENT - NOT REPLACED"))
      )
      (T
        (princ (strcat "\n  " (vla-get-Name doc) ": clean (0 matches remain)"))
      )
    )
  )

  (if (> vtotal 0)
    (princ (strcat "\n\nVERIFY RESULT: FAILED. " (itoa vtotal)
                    " unreplaced match(es) remain in: "
                    (apply 'strcat (mapcar '(lambda (x) (strcat x " ")) (reverse vflagged)))))
    (princ "\n\nVERIFY RESULT: PASSED. No remaining matches in any open drawing.")
  )

  (princ)
)

(princ "\nPSFR loaded. Type PSFR to run it.")
(princ)
