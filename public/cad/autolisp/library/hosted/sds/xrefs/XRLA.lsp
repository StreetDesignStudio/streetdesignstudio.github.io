;;; XRLA.lsp
;;;
;;; Reloads every xref immediately. When save-all is on, every open
;;; drawing with unsaved changes is saved first.
;;;
;;; Use it: Reload everything in one command before plotting.
;;;
;;; Command: XRLA
;;; Settings: XRLCONFIG (included in this file)
;;; Also loads: XRL (used by XRLA)
;;; From the EASYWORKFLOW suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (not (boundp '*xrl-saveall*)) (setq *xrl-saveall* T))

(setq *xrl-mode*    "V")

(setq *xrl-saveall* T)

(if (not *xrl-saved*) (setq *xrl-saved* nil))

(setq *xrl-default-keywords* nil)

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

;; AutoCAD saves most xref paths relative to the host drawing, and findfile alone does not look there.
(defun xra:find-xref (path / dir)
  (setq dir (getvar "DWGPREFIX"))
  (cond
    ((findfile path))
    ((findfile (strcat dir path)))
    ((findfile (strcat dir (vl-filename-base path) (cond ((vl-filename-extension path)) ("")))))
  )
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
      ((not (xra:find-xref xpath))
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

(defun xrl:get-xref-list ( / blk flags xlist)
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

(defun xrl:trim (str / lo hi)
  (setq lo 1 hi (strlen str))
  (while (and (<= lo hi) (= (substr str lo 1) " ")) (setq lo (1+ lo)))
  (while (and (>= hi lo) (= (substr str hi 1) " ")) (setq hi (1- hi)))
  (if (< hi lo) "" (substr str lo (- hi lo -1)))
)

(defun xrl:split-string (str delim / pos parts)
  (setq parts nil)
  (while (setq pos (vl-string-search delim str))
    (setq parts (cons (substr str 1 pos) parts)
          str   (substr str (+ pos 2)))
  )
  (reverse (cons str parts))
)

(defun xrl:parse-range (str / seg dashpos lo hi n result)
  (setq result nil)
  (foreach seg (xrl:split-string str ",")
    (setq seg (xrl:trim seg))
    (if (/= seg "")
      (progn
        (setq dashpos (vl-string-search "-" seg))
        (if dashpos
          (progn
            (setq lo (atoi (substr seg 1 dashpos))
                  hi (atoi (substr seg (+ dashpos 2))))
            (if (and (> lo 0) (> hi 0) (<= lo hi))
              (progn
                (setq n lo)
                (while (<= n hi)
                  (if (not (member n result)) (setq result (cons n result)))
                  (setq n (1+ n))
                )
              )
            )
          )
          (progn
            (setq n (atoi seg))
            (if (and (> n 0) (not (member n result)))
              (setq result (cons n result))
            )
          )
        )
      )
    )
  )
  (reverse result)
)

(defun xrl:mode-name (code)
  (cond ((= code "Q") "Quick")
        ((= code "E") "Select")
        ((= code "V") "Saved")
        (T            "Quick"))
)

(defun xrl:pick-xrefs-range (xlist show-all / i xname input nums picked)
  (princ "\n  +-------------------------------------")
  (setq i 1)
  (foreach xname xlist
    (princ (strcat "\n  | " (itoa i) ". " xname))
    (setq i (1+ i))
  )
  (if show-all (princ "\n  | *  All"))
  (princ "\n  | 0  Cancel")
  (princ "\n  +-------------------------------------")
  (setq input (xrl:trim (getstring T "\n  Select (1,3,5-8 or *): ")))
  (cond
    ((or (= input "") (= input "0")) nil)
    ((and show-all (= input "*"))    xlist)
    (T
     (setq nums (xrl:parse-range input) picked nil)
     (foreach n nums
       (if (and (>= n 1) (<= n (length xlist)))
         (progn
           (setq xname (nth (1- n) xlist))
           (if (not (member xname picked))
             (setq picked (cons xname picked))
           )
         )
         (princ (strcat "\n  [!] Invalid #" (itoa n)))
       )
     )
     (reverse picked)
    )
  )
)

(defun xrl:set-filepath ( / prefix sep)
  (setq prefix (getvar "DWGPREFIX"))
  (if (and prefix (/= prefix ""))
    (progn
      (setq sep (substr prefix (strlen prefix) 1))
      (if (and (/= sep "\\") (/= sep "/"))
        (setq prefix (strcat prefix "\\"))
      )
      (strcat prefix (vl-filename-base (getvar "DWGNAME")) ".xrl")
    )
    nil
  )
)

(defun xrl:set-write ( / fpath f xname)
  (setq fpath (xrl:set-filepath))
  (if (and fpath *xrl-saved*)
    (progn
      (setq f (open fpath "w"))
      (if f
        (progn
          (foreach xname *xrl-saved* (write-line xname f))
          (close f)
        )
      )
    )
  )
)

(defun xrl:set-read ( / fpath f line names)
  (setq fpath (xrl:set-filepath))
  (if (and fpath (vl-file-size fpath))
    (progn
      (setq f (open fpath "r") names nil)
      (if f
        (progn
          (while (setq line (read-line f))
            (setq line (xrl:trim line))
            (if (and (/= line "") (not (member line names)))
              (setq names (cons line names))
            )
          )
          (close f)
          (setq *xrl-saved* (reverse names))
        )
      )
    )
  )
)

(defun xrl:matches-default (name / name-lower)
  (setq name-lower (strcase name))
  (vl-some
    (function (lambda (kw) (vl-string-search (strcase kw) name-lower)))
    *xrl-default-keywords*
  )
)

(defun xrl:set-autoload ( / xlist matches)
  (cond
    ((not (null *xrl-saved*)) nil)
    ((and (xrl:set-filepath)
          (vl-file-size (xrl:set-filepath)))
     (xrl:set-read)
    )
    (T
     (setq xlist   (xrl:get-xref-list)
           matches (vl-remove-if-not 'xrl:matches-default xlist))
     (if matches
       (progn
         (setq *xrl-saved* matches)
         (xrl:set-write)
         (princ (strcat "\n  [AUTO] Saved set initialized: "
                        (itoa (length matches)) " xref(s) matched."))
       )
     )
    )
  )
)

(defun xrl:saveall-targets (target-names / acad active active-path docs doc docpath i basename modified saveerr saved)
  (if *xrl-saveall*
    (progn
      (setq acad         (vlax-get-acad-object)
            active       (vla-get-activedocument acad)
            docs         (vla-get-documents acad)
            i            0
            saved        0
            target-names (mapcar 'strcase target-names))
      (setq active-path (strcase (vla-get-fullname active)))
      (repeat (vla-get-count docs)
        (setq doc (vl-catch-all-apply 'vla-item (list docs i)))
        (if (vl-catch-all-error-p doc)
          (setq docpath nil)
          (setq docpath (vl-catch-all-apply 'vla-get-fullname (list doc)))
        )
        (if (and (not (vl-catch-all-error-p docpath))
                 (/= (strcase docpath) active-path))
          (progn
            (setq basename (vl-filename-base docpath))
            (if (member (strcase basename) target-names)
              (progn
                (setq modified (vl-catch-all-apply 'vla-get-saved (list doc)))
                (if (and (not (vl-catch-all-error-p modified))
                         (= modified :vlax-false))
                  (progn
                    (princ (strcat "\n  [SAVE] " basename))
                    (setq saveerr (vl-catch-all-apply 'vla-save (list doc)))
                    (if (vl-catch-all-error-p saveerr)
                      (princ (strcat "\n  [!] Save failed: " (vl-catch-all-error-message saveerr)))
                      (setq saved (1+ saved))
                    )
                  )
                )
              )
            )
          )
        )
        (setq i (1+ i))
      )
      (if (> saved 0)
        (princ (strcat "\n  " (itoa saved) " drawing(s) saved.\n"))
      )
    )
  )
)

(defun xrl:reload-and-report (names xlist / count xname)
  (setq count 0)
  (foreach xname names
    (if (member xname xlist)
      (progn
        (command "._-XREF" "_Reload" xname)
        (setq count (1+ count))
        (princ (strcat "\n  [OK] " xname))
      )
      (princ (strcat "\n  [--] Not found: " xname))
    )
  )
  (princ (strcat "\n\n  " (itoa count) " of " (itoa (length names)) " xref(s) reloaded."))
  count
)

(defun xrl:quick-mode ( / xlist)
  (setq xlist (xrl:get-xref-list))
  (if xlist
    (progn (xrl:saveall-targets xlist) (xrl:reload-and-report xlist xlist))
    (princ "\n  No xrefs found.")
  )
)

(defun xrl:select-mode ( / xlist picked)
  (setq xlist (xrl:get-xref-list))
  (if (null xlist)
    (princ "\n  No xrefs found.")
    (progn
      (setq picked (xrl:pick-xrefs-range xlist T))
      (if picked
        (progn (xrl:saveall-targets picked) (xrl:reload-and-report picked xlist))
        (princ "\n  Cancelled.")
      )
    )
  )
)

(defun xrl:saved-mode ( / xlist)
  (setq xlist (xrl:get-xref-list))
  (cond
    ((null xlist)
     (princ "\n  No xrefs in this drawing.")
    )
    ((null *xrl-saved*)
     (princ "\n  Saved set is empty -- opening XRLCONFIG to build one...")
     (c:XRLCONFIG)
    )
    (T
     (xrl:saveall-targets *xrl-saved*)
     (xrl:reload-and-report *xrl-saved* xlist)
    )
  )
)

(defun xrlconfig:mode ( / input)
  (initget "Quick sElect saVed")
  (setq input (getkword "\n  Mode [Quick/sElect/saVed] <Saved>: "))
  (cond
    ((= input "Quick")  (setq *xrl-mode* "Q"))
    ((= input "sElect") (setq *xrl-mode* "E"))
    (T                  (setq *xrl-mode* "V"))
  )
  (princ (strcat "\n  Mode: " (xrl:mode-name *xrl-mode*)))
)

(defun xrlconfig:set ( / input xlist picked)
  (initget "Add Remove Clear")
  (setq input (getkword "\n  Saved set [Add/Remove/Clear] <Add>: "))
  (if (null input) (setq input "Add"))
  (cond
    ((= input "Add")
     (setq xlist (xrl:get-xref-list))
     (if (null xlist)
       (princ "\n  No xrefs in this drawing.")
       (progn
         (setq picked (xrl:pick-xrefs-range xlist nil))
         (if picked
           (progn
             (foreach xname picked
               (if (not (member xname *xrl-saved*))
                 (setq *xrl-saved* (cons xname *xrl-saved*))
               )
             )
             (setq *xrl-saved* (reverse *xrl-saved*))
             (xrl:set-write)
           )
           (princ "\n  Nothing added.")
         )
       )
     )
    )
    ((= input "Remove")
     (if (null *xrl-saved*)
       (princ "\n  Saved set is already empty.")
       (progn
         (setq picked (xrl:pick-xrefs-range *xrl-saved* nil))
         (if picked
           (progn
             (foreach xname picked
               (setq *xrl-saved* (vl-remove xname *xrl-saved*))
             )
             (xrl:set-write)
           )
           (princ "\n  Nothing removed.")
         )
       )
     )
    )
    ((= input "Clear")
     (setq *xrl-saved* nil)
     (xrl:set-write)
     (princ "\n  Saved set cleared.")
    )
  )
)

(defun xrlconfig:saveall ( / input)
  (initget "On Off")
  (setq input (getkword (strcat "\n  SaveAll [On/Off] <"
                                (if *xrl-saveall* "On" "Off") ">: ")))
  (if (null input) (setq input (if *xrl-saveall* "On" "Off")))
  (cond
    ((= input "On")  (setq *xrl-saveall* T)   (princ "\n  SaveAll: ON"))
    ((= input "Off") (setq *xrl-saveall* nil) (princ "\n  SaveAll: OFF"))
  )
)

(defun xrlconfig:print-status ( / xname)
  (princ (strcat
    "\n  +--- XRL Config --------------------------"
    "\n  |  Mode:    " (xrl:mode-name *xrl-mode*)
    "\n  |  SaveAll: " (if *xrl-saveall* "ON" "OFF")
    "\n  |  Saved set:"
  ))
  (if *xrl-saved*
    (foreach xname *xrl-saved*
      (princ (strcat "\n  |    " xname))
    )
    (princ "\n  |    (empty)")
  )
  (princ "\n  +-----------------------------------------")
)

(defun c:XRLCONFIG ( / *error* old-cmdecho old-filedia input)

  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if old-filedia (setvar "FILEDIA" old-filedia))
    (if (not (member msg '("Function cancelled" "quit / exit abort")))
      (princ (strcat "\n  [!] XRLCONFIG error: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        old-filedia (getvar "FILEDIA"))
  (setvar "CMDECHO" 0)
  (setvar "FILEDIA" 0)

  (xrl:set-autoload)
  (xrlconfig:print-status)

  (initget "Mode Set saveAll")
  (setq input (getkword "\n  [Mode/Set/saveAll] <Set>: "))
  (if (null input) (setq input "Set"))
  (cond
    ((= input "Mode")    (xrlconfig:mode))
    ((= input "Set")     (xrlconfig:set))
    ((= input "saveAll") (xrlconfig:saveall))
  )

  (xrlconfig:print-status)

  (initget "Yes No")
  (setq input (getkword "\n  Run XRL now? [Yes/No] <Yes>: "))
  (if (or (null input) (= input "Yes"))
    (progn
      (setvar "CMDECHO" old-cmdecho)
      (setvar "FILEDIA" old-filedia)
      (c:XRL)
      (princ)
      (exit)
    )
  )

  (setvar "CMDECHO" old-cmdecho)
  (setvar "FILEDIA" old-filedia)
  (princ)
)

(defun c:XRL ( / *error* old-cmdecho old-filedia)

  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if old-filedia (setvar "FILEDIA" old-filedia))
    (if (not (member msg '("Function cancelled" "quit / exit abort")))
      (princ (strcat "\n  [!] XRL error: " msg))
    )
    (princ)
  )

  (setq old-cmdecho (getvar "CMDECHO")
        old-filedia (getvar "FILEDIA"))
  (setvar "CMDECHO" 0)
  (setvar "FILEDIA" 0)

  (xrl:set-autoload)

  (princ (strcat "\n  XRL  " (xrl:mode-name *xrl-mode*)
                 "  |  SaveAll: " (if *xrl-saveall* "ON" "OFF")))

  (cond
    ((= *xrl-mode* "E") (xrl:select-mode))
    ((= *xrl-mode* "V") (xrl:saved-mode))
    (T                   (xrl:quick-mode))
  )

  (setvar "CMDECHO" old-cmdecho)
  (setvar "FILEDIA" old-filedia)
  (princ)
)

(defun c:XRLCFG () (c:XRLCONFIG))

(princ "\nXRLA loaded. Type XRLA to run it.")
(princ)
