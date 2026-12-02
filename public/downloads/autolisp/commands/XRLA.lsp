;;; XRLA.lsp
;;;
;;; Reloads every xref immediately. When save-all is on, every open
;;; drawing with unsaved changes is saved first.
;;;
;;; Use it: Reload everything in one command before plotting.
;;;
;;; Command: XRLA
;;; From the EASYWORKFLOW suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (not (boundp '*xrl-saveall*)) (setq *xrl-saveall* T))

(setq *xrl-saveall* T)

(defun xra:get-xref-list ( / blk flags xlist)
  (setq xlist nil blk (tblnext "BLOCK" T))
  (while blk
    (setq flags (cdr (assoc 70 blk)))
    (if (and flags (= (logand flags 4) 4))
      (setq xlist (cons (cdr (assoc 2 blk)) xlist))
    )
    (setq blk (tblnext "BLOCK"))
  )
  (reverse xlist)
)

(defun xra:writable-p (path / f res)

  (if (and path (/= path ""))
    (progn
      (setq res (vl-catch-all-apply 'open (list path "a")))
      (if (and res (not (vl-catch-all-error-p res)))
        (progn (close res) T)
        nil
      )
    )
    nil
  )
)

(defun xra:saveall ( / acad docs doc docpath docname i modified saveerr saved skipped
                       activedoc activepath isactive old-filedia)
  (if *xrl-saveall*
    (progn
      (setq old-filedia (getvar "FILEDIA"))
      (setvar "FILEDIA" 0)
      (setq acad      (vlax-get-acad-object)
            docs      (vla-get-documents acad)
            activedoc (vla-get-ActiveDocument acad)
            i         0
            saved     0
            skipped   0)
      (setq activepath (vl-catch-all-apply 'vla-get-fullname (list activedoc)))
      (if (vl-catch-all-error-p activepath) (setq activepath nil))
      (repeat (vla-get-count docs)
        (setq doc (vl-catch-all-apply 'vla-item (list docs i)))
        (if (not (vl-catch-all-error-p doc))
          (progn
            (setq docpath (vl-catch-all-apply 'vla-get-fullname (list doc)))
            (if (vl-catch-all-error-p docpath) (setq docpath nil))
            (setq docname (vl-catch-all-apply 'vla-get-name (list doc)))
            (if (vl-catch-all-error-p docname) (setq docname "(unknown)"))
            (setq isactive
              (and activepath docpath (= (strcase docpath) (strcase activepath))))
            (setq modified (vl-catch-all-apply 'vla-get-saved (list doc)))
            (if (and (not (vl-catch-all-error-p modified))
                     (= modified :vlax-false))
              (cond

                ((or (null docpath) (= docpath ""))
                 (princ (strcat "\n  [SKIP] " docname
                                " - never saved (no path); save manually."))
                 (setq skipped (1+ skipped))
                )

                ((not (xra:writable-p docpath))
                 (princ (strcat "\n  [SKIP] " docname
                                " - file locked or read-only; save manually."))
                 (setq skipped (1+ skipped))
                )
                (isactive
                 (princ (strcat "\n  [SAVE] " docname " (active, via QSAVE)"))
                 (setq saveerr (vl-catch-all-apply '(lambda () (command "_.QSAVE")) nil))
                 (if (vl-catch-all-error-p saveerr)
                   (progn
                     (princ (strcat "\n  [!] Save failed: " docname " - "
                                    (vl-catch-all-error-message saveerr)
                                    " -- skipped, moving on."))
                     (setq skipped (1+ skipped))
                   )
                   (setq saved (1+ saved))
                 )
                )
                (T
                 (princ (strcat "\n  [SAVE] " docname))
                 (setq saveerr (vl-catch-all-apply 'vla-save (list doc)))
                 (if (vl-catch-all-error-p saveerr)
                   (progn
                     (princ (strcat "\n  [!] Save failed: " docname " - "
                                    (vl-catch-all-error-message saveerr)
                                    " -- skipped, moving on."))
                     (setq skipped (1+ skipped))
                   )
                   (setq saved (1+ saved))
                 )
                )
              )
            )
          )
        )
        (setq i (1+ i))
      )
      (setvar "FILEDIA" old-filedia)
      (if (> saved 0)
        (princ (strcat "\n  " (itoa saved) " drawing(s) saved."))
      )
      (if (> skipped 0)
        (princ (strcat "\n  " (itoa skipped) " drawing(s) SKIPPED (not saved) -- see [SKIP]/[!] above."))
      )
      (princ "\n")
    )
  )
)

(defun xra:xref-path (xname / bd)

  (setq bd (tblsearch "BLOCK" xname))
  (if bd (cdr (assoc 1 bd)) nil)
)

(defun xra:reload-and-report (names / oknames skipnames xname xpath)
  (setq oknames nil skipnames nil)
  (foreach xname names
    (setq xpath (xra:xref-path xname))
    (cond
      ((or (null xpath) (= xpath ""))
       (princ (strcat "\n  [SKIP] " xname " - no path on record; check in XREF manager."))
       (setq skipnames (cons xname skipnames))
      )
      ((not (findfile xpath))
       (princ (strcat "\n  [SKIP] " xname " - file not found: \"" xpath "\"; resolve path manually."))
       (setq skipnames (cons xname skipnames))
      )
      (T
       (if (vl-catch-all-error-p
             (vl-catch-all-apply '(lambda () (command "._-XREF" "_Reload" xname)) nil))
         (progn
           (princ (strcat "\n  [!] " xname " - reload failed; skipped."))
           (setq skipnames (cons xname skipnames))
         )
         (progn
           (princ (strcat "\n  [OK] " xname))
           (setq oknames (cons xname oknames))
         )
       )
      )
    )
  )
  (setq oknames (reverse oknames) skipnames (reverse skipnames))
  (princ (strcat "\n\n  " (itoa (length oknames)) " xref(s) reloaded"
                 (if skipnames (strcat ", " (itoa (length skipnames)) " skipped.") ".")))
  (list oknames skipnames)
)

(defun xra:run-mode (mode / *error* old-cmdecho old-filedia xlist targets)
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if old-filedia (setvar "FILEDIA" old-filedia))
    (if (not (member msg '("Function cancelled" "quit / exit abort")))
      (princ (strcat "\n  [!] " (if (= mode "All") "XRLA" "XRL") " error: " msg))
    )
    (princ)
  )
  (setq old-cmdecho (getvar "CMDECHO") old-filedia (getvar "FILEDIA"))
  (setvar "CMDECHO" 0)
  (setvar "FILEDIA" 0)

  (xra:saveall)

  (setq xlist (xra:get-xref-list))
  (if (null xlist)
    (princ "\n  No xrefs found in this drawing.")
    (progn
      (setq targets xlist)

      (if (not targets)
        (princ "\n  No xrefs matched.")
        (xra:reload-and-report targets)
      )
    )
  )

  (setvar "CMDECHO" old-cmdecho)
  (setvar "FILEDIA" old-filedia)
  (princ)
)

(defun c:XRLA () (xra:run-mode "All"))

(princ "\nXRLA loaded. Type XRLA to run it.")
(princ)
