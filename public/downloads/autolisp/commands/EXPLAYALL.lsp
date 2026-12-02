;;; EXPLAYALL.lsp
;;;
;;; Exports each paper space layout to its own drawing in a Layouts
;;; folder beside the current drawing.
;;;
;;; Use it: Split a multi-layout drawing into one file per sheet for
;;; submittal or for a team that works sheet by sheet.
;;;
;;; Command: EXPLAYALL   Aliases: ELA
;;; From the EASYWORKFLOW suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun EXPLAYALL:sanitize (s / out ch i n)

  (setq out "" n (strlen s) i 1)
  (while (<= i n)
    (setq ch (substr s i 1))
    (setq out
      (strcat out
        (if (member ch (list "\\" "/" ":" "*" "?" "\"" "<" ">" "|"))
          "_"
          ch
        )
      )
    )
    (setq i (1+ i))
  )
  out
)

(defun c:EXPLAYALL (/ *error* old-error old-cmdecho old-filedia old-expert old-laynotify old-xrefnotify orig-ctab
                      acadObj srcDoc layouts outdir dwgbase lay
                      fname fpath expresult newDoc closeerr switcherr
                      ok fail total results)

  (setq old-error *error*)
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if old-filedia (setvar "FILEDIA" old-filedia))
    (if old-expert (setvar "EXPERT" old-expert))
    (if old-laynotify (setvar "LAYERNOTIFY" old-laynotify))
    (if old-xrefnotify (setvar "XREFNOTIFY" old-xrefnotify))
    (if (and acadObj srcDoc)
      (vl-catch-all-apply 'vla-put-ActiveDocument (list acadObj srcDoc))
    )
    (if orig-ctab (vl-catch-all-apply 'setvar (list "CTAB" orig-ctab)))
    (setq *error* old-error)
    (if (not (member msg '("Function cancelled" "quit / exit abort")))
      (princ (strcat "\n  [!] EXPLAYALL error: " msg))
    )
    (princ)
  )

  (setq acadObj (vlax-get-acad-object))
  (setq srcDoc  (vla-get-ActiveDocument acadObj))
  (setq orig-ctab (getvar "CTAB"))
  (setq old-cmdecho    (getvar "CMDECHO"))
  (setq old-filedia    (getvar "FILEDIA"))
  (setq old-expert     (getvar "EXPERT"))
  (setq old-laynotify  (getvar "LAYERNOTIFY"))
  (setq old-xrefnotify (getvar "XREFNOTIFY"))

  (setvar "EXPERT" 5)
  (setvar "LAYERNOTIFY" 0)
  (setvar "XREFNOTIFY" 0)

  (setq outdir (strcat (getvar "DWGPREFIX") "Layouts\\"))
  (if (not (vl-file-directory-p outdir)) (vl-mkdir outdir))

  (setq dwgbase (vla-get-Name srcDoc))
  (if (and (>= (strlen dwgbase) 4)
           (= (strcase (substr dwgbase (- (strlen dwgbase) 3))) ".DWG"))
    (setq dwgbase (substr dwgbase 1 (- (strlen dwgbase) 4)))
  )
  (setq dwgbase (EXPLAYALL:sanitize dwgbase))

  (setq layouts (layoutlist))

  (if (not layouts)
    (princ "\n  EXPLAYALL: no paper space layouts found in this drawing.")
    (progn
      (setvar "CMDECHO" 0)
      (setvar "FILEDIA" 0)

      (setq ok 0 fail 0 results nil total (length layouts))

      (foreach lay layouts
        (setq fname (EXPLAYALL:sanitize (strcat dwgbase "-" lay)))
        (setq fpath (strcat outdir fname ".dwg"))

        (setq expresult
          (vl-catch-all-apply
            (function (lambda ()
              (setvar "CTAB" lay)
              (command "_.EXPORTLAYOUT" fpath)
            ))
            nil
          )
        )

        (if (vl-catch-all-error-p expresult)
          (progn
            (setq fail (1+ fail))
            (setq results (cons (list lay "FAIL" (vl-catch-all-error-message expresult)) results))

            (vl-catch-all-apply 'vla-put-ActiveDocument (list acadObj srcDoc))
          )
          (progn

            (setq newDoc (vl-catch-all-apply 'vla-get-ActiveDocument (list acadObj)))
            (if (and (not (vl-catch-all-error-p newDoc)) (not (eq newDoc srcDoc)))
              (setq closeerr (vl-catch-all-apply 'vla-Close (list newDoc :vlax-false)))
            )
            (setq switcherr (vl-catch-all-apply 'vla-put-ActiveDocument (list acadObj srcDoc)))
            (setq ok (1+ ok))
            (setq results (cons (list lay "OK" fpath) results))
          )
        )
      )

      (setq results (reverse results))
      (vl-catch-all-apply 'setvar (list "CTAB" orig-ctab))
      (setvar "CMDECHO" old-cmdecho)
      (setvar "FILEDIA" old-filedia)

      (princ (strcat "\n  EXPLAYALL: " (itoa ok) " of " (itoa total) " layout(s) exported to\n  " outdir))
      (if (> fail 0)
        (progn
          (princ (strcat "\n  " (itoa fail) " FAILED:"))
          (foreach r results
            (if (= (nth 1 r) "FAIL")
              (princ (strcat "\n    " (nth 0 r) " - " (nth 2 r)))
            )
          )
        )
      )
    )
  )

  (setvar "EXPERT" old-expert)
  (setvar "LAYERNOTIFY" old-laynotify)
  (setvar "XREFNOTIFY" old-xrefnotify)
  (setq *error* old-error)
  (princ)
)

(defun c:ELA () (c:EXPLAYALL))

(princ "\nEXPLAYALL loaded. Type EXPLAYALL to run it.")
(princ)
