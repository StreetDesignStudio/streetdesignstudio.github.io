;;; EASYWORKFLOW.lsp
;;;
;;; Reload xrefs, reset the UCS and view, save views from viewports,
;;; lock viewports, set plot styles, control draw order, export
;;; layouts, list a sheet set, export quantities and reload your LISP
;;; files.
;;;
;;; COMMANDS (aliases in brackets)
;;;   XREFS
;;;     XRL - Reload xrefs
;;;     XRLA - Reload all xrefs, no prompt
;;;     XRLCONFIG [XRLCFG] - Xref reload settings
;;;     XRESETLAYERS [XREFRESET] - Reload xrefs with their own layer settings
;;;   VIEW AND UCS
;;;     CPLAN - UCS by two points, plan view
;;;     CWORLD [CWCS] - World UCS, plan view
;;;     BOXVIEW - Named view from a rectangle
;;;   VIEWPORTS AND SHEETS
;;;     VPL - Lock a viewport
;;;     VPU - Unlock a viewport
;;;     VPLA - Lock all viewports
;;;     VPUA - Unlock all viewports
;;;     VP2NV - Viewports to named views
;;;     PSCTB - Assign a plot style to every layout
;;;     EXPLAYALL [ELA] - Export every layout to its own DWG
;;;     DSTTREE - Sheet set file tree
;;;   DRAW ORDER
;;;     D2B - Send to back by type
;;;     D2F - Bring to front by type
;;;     D2BCFG - D2B and D2F filter
;;;     IMGD2B - Images and underlays to back
;;;   QUANTITIES
;;;     QTYBASE - Quantity workbook from the drawing
;;;   LISP
;;;     LISPY [RELOADLISP] - Reload recently saved .lsp files
;;;     LISPYCFG - LISPY settings
;;;
;;; Type EASYWORKFLOW (or EASYWF) for a numbered menu of every command.
;;; Load with APPLOAD, or add this file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (not (boundp '*xrl-saveall*)) (setq *xrl-saveall* T))

(if (not (boundp '*xrl-lastmode*)) (setq *xrl-lastmode* "Filtered"))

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

(defun EV:capture-view ()
  (cons (trans (getvar "VIEWCTR") 1 0) (getvar "VIEWSIZE"))
)

(defun EV:restore-view (capture)
  (command "_.ZOOM" "_C" (trans (car capture) 0 1) (cdr capture))
  (command "_.REGEN")
)

(defun c:CPLAN (/ ce os oserr p1 p2 ang capture)

  (setq ce (getvar "CMDECHO")
        os (getvar "OSMODE"))

  (setq oserr *error*)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*")))
      (princ (strcat "\nError: " msg)))
    (setvar "CMDECHO" ce)
    (setvar "OSMODE" os)
    (setq *error* oserr)
    (princ)
  )

  (setq capture (EV:capture-view))

  (setvar "OSMODE" 8737)
  (setvar "CMDECHO" 1)

  (if (and (setq p1 (getpoint "\nNew UCS origin: "))
           (setq p2 (getpoint p1 "\nPoint on positive X axis: ")))
    (progn
      (setvar "OSMODE" os)
      (setvar "CMDECHO" 0)

      (setq p1  (trans p1 1 0)
            p2  (trans p2 1 0)
            ang (* (/ (angle (list (car p1) (cadr p1) 0.0)
                             (list (car p2) (cadr p2) 0.0))
                      pi) 180.0))
      (command "_.UCS" "_World")
      (command "_.UCS" "_Origin" (list (car p1) (cadr p1) 0.0))
      (command "_.UCS" "_Z" ang)
      (command "_.PLAN" "_C")
      (EV:restore-view capture)
      (princ "\nTop-locked UCS set, plan view applied, prior zoom restored."))
    (princ "\nCancelled - origin and X-axis point required."))

  (setvar "CMDECHO" ce)
  (setvar "OSMODE" os)
  (setq *error* oserr)
  (princ)
)

(defun c:CWORLD (/ ce capture)

  (setq ce (getvar "CMDECHO"))

  (setq oserr *error*)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*")))
      (princ (strcat "\nError: " msg)))
    (setvar "CMDECHO" ce)
    (setq *error* oserr)
    (princ)
  )

  (setq capture (EV:capture-view))

  (setvar "CMDECHO" 0)
  (command "_.UCS" "_World")
  (command "_.PLAN" "_C")
  (EV:restore-view capture)

  (setvar "CMDECHO" ce)
  (setq *error* oserr)
  (princ "\nWorld UCS set, plan view applied, similar view kept (rotated).")
)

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

(defun DSTT:line (s)
  (setq DSTT:*out* (cons s DSTT:*out*))
)

(defun DSTT:read-bytes (path / stm res v)
  (setq stm (vl-catch-all-apply 'vlax-create-object (list "ADODB.Stream")))
  (if (or (null stm) (vl-catch-all-error-p stm))
    "ADODB.Stream not available"
    (progn
      (setq res
        (vl-catch-all-apply
          (function
            (lambda ()
              (vlax-put-property stm 'Type 1)
              (vlax-invoke stm 'Open)
              (vlax-invoke stm 'LoadFromFile path)
              (vlax-put-property stm 'Position 0)
              (setq v (vlax-invoke-method stm 'Read -1))
              (if (= (type v) 'VARIANT) (setq v (vlax-variant-value v)))
              (if (= (type v) 'SAFEARRAY) (vlax-safearray->list v) v)
            )
          )
          nil
        )
      )
      (vl-catch-all-apply 'vlax-invoke (list stm 'Close))
      (vl-catch-all-apply 'vlax-release-object (list stm))
      (cond
        ((vl-catch-all-error-p res) (vl-catch-all-error-message res))
        ((listp res) res)
        (T "unexpected data returned from binary read")
      )
    )
  )
)

(defun DSTT:decode (bytes)
  (mapcar
    (function
      (lambda (c / hc)
        (setq hc (lsh c -4))
        (logand 255
          (+ 255
             (lsh (logand 15 (+ hc (if (= 1 (logand hc 1)) 6 8))) 4)
             (boole 6 (logand c 15) 13)
          )
        )
      )
    )
    bytes
  )
)

(defun DSTT:utf8 (lst / out b)
  (while lst
    (setq b (car lst) lst (cdr lst))
    (cond
      ((< b 128) (setq out (cons b out)))
      ((and (>= b 194) (< b 224) lst)
       (setq out (cons (+ (lsh (logand b 31) 6) (logand (car lst) 63)) out)
             lst (cdr lst))
      )
      ((and (>= b 224) (< b 240) (cdr lst))
       (setq out (cons (+ (lsh (logand b 15) 12)
                          (lsh (logand (car lst) 63) 6)
                          (logand (cadr lst) 63))
                       out)
             lst (cddr lst))
      )
      ((and (>= b 240) (cddr lst))
       (setq out (cons 63 out) lst (cdddr lst))
      )
      (T (setq out (cons 63 out)))
    )
  )
  (reverse out)
)

(defun DSTT:to-string (codes / s)
  (setq codes (vl-remove 0 codes))
  (if (vl-some (function (lambda (b) (> b 127))) codes)
    (progn
      (setq s (vl-catch-all-apply 'vl-list->string (list (DSTT:utf8 codes))))
      (if (or (vl-catch-all-error-p s) (/= (type s) 'STR))
        (setq s (vl-list->string codes))
      )
    )
    (setq s (vl-list->string codes))
  )
  s
)

(defun DSTT:replace (new old s / i)
  (setq i 0)
  (while (setq i (vl-string-search old s i))
    (setq s (vl-string-subst new old s i)
          i (+ i (strlen new)))
  )
  s
)

(defun DSTT:unesc (s)
  (setq s (DSTT:replace "<"  "&lt;"   s))
  (setq s (DSTT:replace ">"  "&gt;"   s))
  (setq s (DSTT:replace "\"" "&quot;" s))
  (setq s (DSTT:replace "'"  "&apos;" s))
  (DSTT:replace "&" "&amp;" s)
)

(defun DSTT:between (s otag ctag start / a b)
  (if (and (setq a (vl-string-search otag s start))
           (setq b (vl-string-search ctag s a)))
    (cons (substr s (1+ a) (- (+ b (strlen ctag)) a))
          (+ b (strlen ctag)))
  )
)

(defun DSTT:cut (s otag ctag / a b)
  (if (and (setq a (vl-string-search otag s))
           (setq b (vl-string-search ctag s a)))
    (strcat (substr s 1 a) (substr s (+ b (strlen ctag) 1)))
    s
  )
)

(defun DSTT:prop (s name / i j)
  (if (and (setq i (vl-string-search (strcat "<AcSmProp propname=\"" name "\"") s))
           (setq i (vl-string-search ">" s i))
           (/= (substr s i 1) "/")
           (setq j (vl-string-search "</AcSmProp>" s i)))
    (DSTT:unesc (substr s (+ i 2) (- j i 1)))
  )
)

(defun DSTT:split (s d / i out)
  (while (setq i (vl-string-search d s))
    (setq out (cons (substr s 1 i) out)
          s   (substr s (+ i 2)))
  )
  (reverse (cons s out))
)

(defun DSTT:join (lst d / s x)
  (setq s (car lst))
  (foreach x (cdr lst) (setq s (strcat s d x)))
  s
)

(defun DSTT:drop (n lst)
  (repeat n (setq lst (cdr lst)))
  lst
)

(defun DSTT:abs-p (p)
  (or (= (substr p 2 1) ":")
      (= (substr p 1 2) "\\\\")
      (= (substr p 1 2) "//"))
)

(defun DSTT:pcomps (p / unc out x)
  (setq p (vl-string-translate "/" "\\" p))
  (if (= (substr p 1 2) "\\\\")
    (setq unc T p (substr p 3))
  )
  (foreach x (DSTT:split p "\\")
    (cond
      ((or (= x "") (= x ".")))
      ((= x "..") (if (cdr out) (setq out (cdr out))))
      (T (setq out (cons x out)))
    )
  )
  (setq out (reverse out))
  (if (and unc out)
    (setq out (cons (strcat "\\\\" (car out)) (cdr out)))
  )
  out
)

(defun DSTT:resolve (fn rel dstdir / c1 c2)
  (if (and fn (/= fn "")) (setq c1 (DSTT:pcomps fn)))
  (if (and rel (/= rel ""))
    (setq c2 (DSTT:pcomps (if (DSTT:abs-p rel) rel (strcat dstdir rel))))
  )
  (cond
    ((and c1 (findfile (DSTT:join c1 "\\"))) (list c1 T))
    ((and c2 (findfile (DSTT:join c2 "\\"))) (list c2 T))
    (c1 (list c1 nil))
    (c2 (list c2 nil))
  )
)

(defun DSTT:sheet-label (num ttl lay / s)
  (setq s (strcat (if (and num (/= num "")) (strcat num "  ") "")
                  (if (and ttl (/= ttl "")) ttl "(untitled)")))
  (if (and lay (/= lay "")) (strcat s "  [" lay "]") s)
)

(defun DSTT:sheets (xml dstdir / pos hit blk lay res out)
  (setq pos 0)
  (while (setq hit (DSTT:between xml "<AcSmSheet " "</AcSmSheet>" pos))
    (setq blk (car hit) pos (cdr hit))
    (setq lay (DSTT:between blk "<AcSmAcDbLayoutReference" "</AcSmAcDbLayoutReference>" 0))
    (setq lay (if lay (car lay) ""))
    (setq res (DSTT:resolve (DSTT:prop lay "FileName")
                            (DSTT:prop lay "Relative_FileName")
                            dstdir))
    (setq blk (DSTT:cut blk "<AcSmSheetViews" "</AcSmSheetViews>"))
    (setq out (cons (list res
                          (DSTT:prop blk "Number")
                          (DSTT:prop blk "Title")
                          (DSTT:prop lay "Name"))
                    out))
  )
  (reverse out)
)

(defun DSTT:common (a b / out)
  (while (and a b (= (strcase (car a)) (strcase (car b))))
    (setq out (cons (car a) out) a (cdr a) b (cdr b))
  )
  (reverse out)
)

(defun DSTT:emit (items pre / it key grp dirs files n i lastp sub lbl)
  (foreach it items
    (if (cdar it)
      (progn
        (setq key (strcase (caar it)))
        (if (setq grp (assoc key dirs))
          (setq dirs (subst (list key (cadr grp)
                                  (cons (cons (cdar it) (cdr it)) (caddr grp)))
                            grp dirs))
          (setq dirs (cons (list key (caar it) (list (cons (cdar it) (cdr it))))
                           dirs))
        )
      )
      (setq files (cons it files))
    )
  )
  (setq dirs  (vl-sort dirs  (function (lambda (a b) (< (car a) (car b)))))
        files (vl-sort files (function (lambda (a b) (< (strcase (caar a)) (strcase (caar b))))))
        n     (+ (length dirs) (length files))
        i     0)
  (foreach grp dirs
    (setq i (1+ i) lastp (= i n))
    (DSTT:line (strcat pre (if lastp "\\---" "+---") (cadr grp)))
    (DSTT:emit (reverse (caddr grp)) (strcat pre (if lastp "    " "|   ")))
  )
  (foreach it files
    (setq i (1+ i) lastp (= i n))
    (DSTT:line (strcat pre (if lastp "\\---" "+---") (caar it)
                       (if (cadr it) "" "   <<< NOT FOUND")))
    (setq sub (strcat pre (if lastp "    " "|   ") "    - "))
    (foreach lbl (caddr it) (DSTT:line (strcat sub lbl)))
  )
)

(defun DSTT:open-w (path / fh)
  (setq fh (vl-catch-all-apply 'open (list path "w" "utf8")))
  (if (or (null fh) (vl-catch-all-error-p fh))
    (setq fh (vl-catch-all-apply 'open (list path "w")))
  )
  (if (vl-catch-all-error-p fh) nil fh)
)

(defun c:DSTTREE (/ cur kw dst dstdir bytes xml recs r comps key lbl f
                    files nofile seen root d items miss outpath fh ln)

  (setq cur (getvar "SSFOUND"))
  (if (not (and (= (type cur) 'STR) (/= cur "") (findfile cur)))
    (setq cur nil)
  )
  (if cur
    (progn
      (initget "Yes Browse")
      (setq kw (getkword (strcat "\n  Sheet set: " cur
                                 "\n  Use it? [Yes/Browse] <Yes>: ")))
      (if (/= kw "Browse") (setq dst cur))
    )
  )
  (if (not dst)
    (setq dst (getfiled "Select sheet set (DST)" (getvar "DWGPREFIX") "dst" 0))
  )
  (if dst (setq dstdir (strcat (vl-filename-directory dst) "\\")))

  (cond
    ((not dst)
     (princ "\n  DSTTREE: cancelled.")
    )
    ((not (listp (setq bytes (DSTT:read-bytes dst))))
     (princ (strcat "\n  [!] DSTTREE: could not read \"" dst "\" - " bytes))
    )
    ((null bytes)
     (princ "\n  [!] DSTTREE: file is empty.")
    )
    ((not (vl-string-search "<AcSmDatabase"
            (setq xml (DSTT:to-string (DSTT:decode bytes)))))
     (princ "\n  [!] DSTTREE: decode failed -- not a recognizable sheet set file.")
    )
    ((null (setq recs (DSTT:sheets xml dstdir)))
     (princ "\n  DSTTREE: sheet set contains no sheets.")
    )
    (T
     (setq bytes nil xml nil)

     (foreach r recs
       (setq lbl (DSTT:sheet-label (nth 1 r) (nth 2 r) (nth 3 r)))
       (if (car r)
         (progn
           (setq comps (car (car r))
                 key   (strcase (DSTT:join comps "\\")))
           (if (setq f (assoc key files))
             (setq files (subst (list key (nth 1 f) (nth 2 f)
                                      (append (nth 3 f) (list lbl)))
                                f files))
             (setq files (cons (list key comps (cadr (car r)) (list lbl)) files))
           )
         )
         (setq nofile (cons lbl nofile))
       )
     )
     (setq nofile (reverse nofile)
           files  (reverse files))

     (setq miss 0)
     (foreach f files
       (if (not (nth 2 f)) (setq miss (1+ miss)))
       (setq d (reverse (cdr (reverse (nth 1 f)))))
       (if seen
         (setq root (DSTT:common root d))
         (setq root d seen T)
       )
     )
     (setq items
       (mapcar
         (function
           (lambda (f)
             (list (DSTT:drop (length root) (nth 1 f)) (nth 2 f) (nth 3 f))
           )
         )
         files
       )
     )

     (setq DSTT:*out* nil)
     (DSTT:line "SHEET SET FILE TREE")
     (DSTT:line (strcat "DST:        " dst))
     (DSTT:line (strcat "Generated:  "
                        (menucmd "M=$(edtime,$(getvar,date),YYYY-MO-DD HH:MM)")))
     (DSTT:line (strcat "Sheets: " (itoa (length recs))
                        "   DWGs: " (itoa (length files))
                        "   DWGs not found: " (itoa miss)
                        "   Sheets with no DWG reference: " (itoa (length nofile))))
     (DSTT:line "")
     (if files
       (progn
         (DSTT:line (if root (strcat (DSTT:join root "\\") "\\") "(no common root folder)"))
         (DSTT:emit items "")
       )
     )
     (if nofile
       (progn
         (DSTT:line "")
         (DSTT:line "SHEETS WITH NO DWG REFERENCE:")
         (foreach lbl nofile (DSTT:line (strcat "  - " lbl)))
       )
     )
     (setq DSTT:*out* (reverse DSTT:*out*))

     (setq outpath (strcat dstdir (vl-filename-base dst) "-FILETREE.txt"))
     (if (not (setq fh (DSTT:open-w outpath)))
       (progn
         (setq outpath (strcat (getvar "TEMPPREFIX") (vl-filename-base dst) "-FILETREE.txt"))
         (setq fh (DSTT:open-w outpath))
       )
     )
     (if fh
       (progn
         (foreach ln DSTT:*out* (write-line ln fh))
         (close fh)
       )
     )

     (princ "\n")
     (foreach ln DSTT:*out* (princ (strcat "\n" ln)))
     (if fh
       (progn
         (princ (strcat "\n\n  DSTTREE: written to " outpath))
         (startapp "notepad.exe" (strcat "\"" outpath "\""))
       )
       (princ "\n\n  [!] DSTTREE: could not write the .txt (tree above is command-line only).")
     )
     (setq DSTT:*out* nil)
    )
  )
  (princ)
)

(defun c:XRLA () (xra:run-mode "All"))

(defun EW:vp-lock (ss lock / i e n bad sheets lay)
  (setq n 0 bad 0 sheets nil)
  (if ss
    (repeat (setq i (sslength ss))
      (setq e (ssname ss (setq i (1- i))))
      (if (/= (cdr (assoc 69 (entget e))) 1)
        (if (vl-catch-all-error-p
              (vl-catch-all-apply 'vla-put-DisplayLocked
                (list (vlax-ename->vla-object e) lock)))
          (setq bad (1+ bad))
          (progn
            (setq n (1+ n))
            (setq lay (cdr (assoc 410 (entget e))))
            (if (and lay (not (member (strcase lay) sheets)))
              (setq sheets (cons (strcase lay) sheets))
            )
          )
        )
      )
    )
  )
  (list n (length sheets) bad)
)

(defun EW:vp-one (lock / ss r)
  (princ (strcat "\nSelect a viewport to " (if (= lock :vlax-true) "lock" "unlock") ": "))
  (setq ss (ssget "_+.:E:S:L" '((0 . "VIEWPORT"))))
  (cond
    ((null ss) (princ "\nNo viewport selected."))
    ((> (car (setq r (EW:vp-lock ss lock))) 0)
     (princ (if (= lock :vlax-true) "\nViewport locked." "\nViewport unlocked.")))
    (T (princ "\nThat viewport could not be changed."))
  )
  (princ)
)

(defun EW:vp-all (lock / r)
  (setq r (EW:vp-lock (ssget "_X" '((0 . "VIEWPORT"))) lock))
  (princ (strcat "\n" (if (= lock :vlax-true) "Locked " "Unlocked ")
                 (itoa (car r)) " viewport(s) on " (itoa (cadr r)) " layout(s)."
                 (if (> (caddr r) 0) (strcat " " (itoa (caddr r)) " could not be changed.") "")))
  (princ)
)

(defun c:VPL  () (EW:vp-one :vlax-true))

(defun c:VPU  () (EW:vp-one :vlax-false))

(defun c:VPLA () (EW:vp-all :vlax-true))

(defun c:VPUA () (EW:vp-all :vlax-false))

(defun c:PSCTB ( / def nm doc cnt bad ext)
  (setq def (getenv "EasyWorkflowPlotStyle"))
  (if (= def "") (setq def nil))
  (setq nm (getstring T (strcat "\nPlot style table for every layout"
                                (if def (strcat " <" def ">") "") ": ")))
  (if (= nm "") (setq nm def))
  (if (or (null nm) (= nm ""))
    (princ "\nPSCTB: no plot style table given.")
    (progn
      (setq nm (vl-string-trim " \"" nm))
      (setq ext (vl-filename-extension nm))
      (if (not (and ext (member (strcase ext) '(".CTB" ".STB"))))
        (setq nm (strcat nm (if (= (getvar "PSTYLEMODE") 1) ".ctb" ".stb")))
      )
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)) cnt 0 bad 0)
      (vlax-for lay (vla-get-Layouts doc)
        (if (vl-catch-all-error-p (vl-catch-all-apply 'vla-put-StyleSheet (list lay nm)))
          (setq bad (1+ bad))
          (setq cnt (1+ cnt))
        )
      )
      (if (> cnt 0) (setenv "EasyWorkflowPlotStyle" nm))
      (vl-catch-all-apply 'vla-Regen (list doc acAllViewports))
      (princ (strcat "\nPSCTB: " nm " assigned to " (itoa cnt) " layout(s)."))
      (if (> bad 0)
        (princ (strcat "\n  " (itoa bad) " layout(s) refused it. Check the name, and that the drawing uses "
                       (if (= (vl-filename-extension nm) ".stb") "named" "color-dependent")
                       " plot styles."))
      )
    )
  )
  (princ)
)

(defun XRS:list ( / b out ss path)
  (setq b (tblnext "BLOCK" T) out '())
  (while b
    (if (= 4 (logand 4 (cdr (assoc 70 b))))
      (progn
        (setq path (cdr (assoc 1 b)))
        (if (and (setq ss (ssget "_X" (list '(0 . "INSERT") (cons 2 (cdr (assoc 2 b))))))
                 (not (member (strcase (cond ((vl-filename-extension path)) (""))) '(".JPG" ".JPEG" ".PNG" ".TIF" ".TIFF" ".BMP" ".GIF" ".SID" ".ECW"))))
          (setq out (cons (cdr (assoc 2 b)) out)))))
    (setq b (tblnext "BLOCK")))
  (reverse out)
)

(defun XRS:save-open (names / acad me docs i d p n)
  (setq acad (vlax-get-acad-object) me (strcase (vla-get-FullName (vla-get-ActiveDocument acad)))
        docs (vla-get-Documents acad) i 0 n 0 names (mapcar 'strcase names))
  (repeat (vla-get-Count docs)
    (setq d (vla-Item docs i) p (vl-catch-all-apply 'vla-get-FullName (list d)))
    (if (and (not (vl-catch-all-error-p p)) (/= (strcase p) me)
             (member (strcase (vl-filename-base p)) names)
             (= :vlax-false (vla-get-Saved d)))
      (if (not (vl-catch-all-error-p (vl-catch-all-apply 'vla-Save (list d)))) (setq n (1+ n))))
    (setq i (1+ i)))
  n
)

(defun c:XRESETLAYERS ( / *error* oldce oldvr xl n)
  (vl-load-com)
  (setq oldce (getvar "CMDECHO") oldvr (getvar "VISRETAIN"))
  (defun *error* (msg)
    (if oldce (setvar "CMDECHO" oldce))
    (if oldvr (setvar "VISRETAIN" oldvr))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*"))) (princ (strcat "\nXRESETLAYERS: " msg)))
    (princ))
  (setvar "CMDECHO" 0)
  (setq xl (XRS:list))
  (if (null xl)
    (princ "\nXRESETLAYERS: no attached xrefs to reload.")
    (progn
      (if (> (setq n (XRS:save-open xl)) 0) (princ (strcat "\n  Saved " (itoa n) " open xref drawing(s) first.")))
      (setvar "VISRETAIN" 0)
      (foreach x xl (command "._-XREF" "_Reload" x))
      (setvar "VISRETAIN" oldvr)
      (command "_.REGEN")
      (princ (strcat "\nXRESETLAYERS: " (itoa (length xl)) " xref(s) reloaded with their own layer settings (color, linetype, freeze, plot)."))))
  (setvar "CMDECHO" oldce)
  (princ)
)

(defun VP2NV:clean (s) (vl-string-translate "\\/<>?\":;*|,=`" "______________" s))

(defun VP2NV:sorted (lst)
  ;; top to bottom, then left to right
  (mapcar '(lambda (k) (nth k lst))
    (vl-sort-i lst
      (function (lambda (a b / pa pb)
        (setq pa (cdr (assoc 10 (entget a))) pb (cdr (assoc 10 (entget b))))
        (if (equal (cadr pa) (cadr pb) 0.01) (< (car pa) (car pb)) (> (cadr pa) (cadr pb)))))))
)

(defun c:VP2NV ( / *error* doc oldtab oldce oldfol made over views ucss ss i lst n name uname vo locked num)
  (vl-load-com)
  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object))
        oldtab (getvar "CTAB") oldce (getvar "CMDECHO") oldfol (getvar "UCSFOLLOW") made 0 over 0)
  (defun *error* (msg)
    (if oldfol (setvar "UCSFOLLOW" oldfol))
    (if oldce (setvar "CMDECHO" oldce))
    (if (> (getvar "CVPORT") 1) (vl-catch-all-apply 'command-s (list "_.PSPACE")))
    (if oldtab (setvar "CTAB" oldtab))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*"))) (princ (strcat "\nVP2NV: " msg)))
    (princ))
  (setvar "CMDECHO" 0)
  (setvar "UCSFOLLOW" 0)
  (vlax-for v (vla-get-Views doc) (setq views (cons (strcase (vla-get-Name v)) views)))
  (vlax-for u (vla-get-UserCoordinateSystems doc) (setq ucss (cons (strcase (vla-get-Name u)) ucss)))
  (vlax-for lay (vla-get-Layouts doc)
    (if (/= (strcase (vla-get-Name lay)) "MODEL")
      (progn
        (setvar "CTAB" (vla-get-Name lay))
        (if (> (getvar "CVPORT") 1) (command "_.PSPACE"))
        (setq lst '())
        (if (setq ss (ssget "_X" (list '(0 . "VIEWPORT") (cons 410 (vla-get-Name lay)))))
          (progn
            (setq i 0)
            (repeat (sslength ss)
              (if (/= 1 (cdr (assoc 69 (entget (ssname ss i))))) (setq lst (cons (ssname ss i) lst)))
              (setq i (1+ i)))))
        (setq lst (VP2NV:sorted lst) n 1)
        (foreach vp lst
          (setq name (VP2NV:clean (if (= (length lst) 1) (vla-get-Name lay) (strcat (vla-get-Name lay) "-" (itoa n))))
                uname (VP2NV:clean (strcat "VP-" name)))
          (if (/= 0 (cond ((cdr (assoc 68 (entget vp)))) (1)))
            (progn
              (if (member (strcase name) views) (progn (command "_.-VIEW" "_D" name) (setq over (1+ over))))
              (if (member (strcase uname) ucss) (progn (command "_.UCS" "_W") (command "_.UCS" "_D" uname)))
              (setq vo (vlax-ename->vla-object vp) locked (= :vlax-true (vla-get-DisplayLocked vo)))
              (if locked (vl-catch-all-apply 'vla-put-DisplayLocked (list vo :vlax-false)))
              (setq num (cdr (assoc 69 (entget vp))))
              (command "_.MSPACE")
              (vl-catch-all-apply 'setvar (list "CVPORT" num))
              (if (= (getvar "CVPORT") num)
                (progn
                  (command "_.UCS" "_V")
                  (command "_.UCS" "_S" uname)
                  (command "_.-VIEW" "_S" name)
                  (setq views (cons (strcase name) views) ucss (cons (strcase uname) ucss) made (1+ made))
                  (princ (strcat "\n  " name)))
                (princ (strcat "\n  Skipped a viewport on " (vla-get-Name lay) " (could not be activated).")))
              (command "_.PSPACE")
              (if locked (vl-catch-all-apply 'vla-put-DisplayLocked (list vo :vlax-true)))))
          (setq n (1+ n))))))
  (setvar "CTAB" oldtab)
  (command "_.UCS" "_W")
  (setvar "UCSFOLLOW" oldfol)
  (setvar "CMDECHO" oldce)
  (princ (strcat "\nVP2NV: " (itoa made) " named view(s) saved, each with a matching UCS named VP-<view>"
                 (if (> over 0) (strcat ", " (itoa over) " replaced.") ".")))
  (princ)
)

(if (not (boundp '*D2B-TYPES*)) (setq *D2B-TYPES* nil))

(if (not (boundp '*D2B-INCXREF*)) (setq *D2B-INCXREF* nil))

(if (not (boundp '*D2B-XWILD*)) (setq *D2B-XWILD* nil))

(defun D2B:xrefblock-p (nm / bd)
  (and (setq bd (tblsearch "BLOCK" nm)) (= 4 (logand 4 (cdr (assoc 70 bd)))))
)

(defun D2B:wild (nm wl / hit)
  (if (null wl) T
    (progn (foreach w wl (if (wcmatch (strcase nm) (strcase w)) (setq hit T))) hit))
)

(defun D2B:xref-hit (e / ed nm)
  (setq ed (entget e))
  (and (= (cdr (assoc 0 ed)) "INSERT") (setq nm (cdr (assoc 2 ed)))
       (D2B:xrefblock-p nm) (D2B:wild nm *D2B-XWILD*))
)

(defun D2B:passes (e / tp)
  (setq tp (cdr (assoc 0 (entget e))))
  (or (and (null *D2B-TYPES*) (not *D2B-INCXREF*))
      (and *D2B-TYPES* (member tp *D2B-TYPES*))
      (and *D2B-INCXREF* (D2B:xref-hit e)))
)

(defun D2B:filter (ss / i out e)
  (setq i 0 out (ssadd))
  (repeat (sslength ss)
    (setq e (ssname ss i))
    (if (D2B:passes e) (ssadd e out))
    (setq i (1+ i)))
  (if (> (sslength out) 0) out nil)
)

(defun D2B:join (l / s)
  (setq s "")
  (foreach x l (setq s (strcat s (if (= s "") "" ",") x)))
  s
)

(defun D2B:split (str / out cur ch i)
  (setq out '() cur "" i 1)
  (while (<= i (strlen str))
    (setq ch (substr str i 1))
    (if (= ch ",")
      (progn (if (/= (vl-string-trim " " cur) "") (setq out (cons (vl-string-trim " " cur) out))) (setq cur ""))
      (setq cur (strcat cur ch)))
    (setq i (1+ i)))
  (if (/= (vl-string-trim " " cur) "") (setq out (cons (vl-string-trim " " cur) out)))
  (reverse out)
)

(defun D2B:run (dir label / *error* oldce ss k done fss)
  (setq oldce (getvar "CMDECHO"))
  (defun *error* (msg)
    (if oldce (setvar "CMDECHO" oldce))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*"))) (princ (strcat "\n" label ": " msg)))
    (princ))
  (setvar "CMDECHO" 0)
  (princ (strcat "\n" label ": types [" (if *D2B-TYPES* (D2B:join *D2B-TYPES*) "ALL") "]  xrefs "
                 (if *D2B-INCXREF* (strcat "ON {" (if *D2B-XWILD* (D2B:join *D2B-XWILD*) "any") "}") "OFF")))
  (setq ss (ssget "_I"))
  (while (and (not ss) (not done))
    (initget "All Settings")
    (setq k (getkword "\nEnter to select objects, or [All/Settings] <select>: "))
    (cond
      ((= k "Settings") (c:D2BCFG))
      ((= k "All") (setq ss (ssget "_X") done T))
      (T (setq ss (ssget) done T)))
  )
  (cond
    ((null ss) (princ (strcat "\n" label ": nothing selected.")))
    ((null (setq fss (D2B:filter ss))) (princ (strcat "\n" label ": nothing in the selection matches the filter.")))
    (T (command "_.DRAWORDER" fss "" dir)
       (princ (strcat "\n" label ": " (itoa (sslength fss)) " object(s) to " (if (= dir "_Back") "back." "front.")))))
  (setvar "CMDECHO" oldce)
  (princ)
)

(defun c:D2B () (D2B:run "_Back" "D2B"))

(defun c:D2F () (D2B:run "_Front" "D2F"))

(defun c:D2BCFG ( / pick s)
  (while
    (progn
      (princ "\n-- D2B and D2F filter --")
      (princ (strcat "\n  1  Object types   [" (if *D2B-TYPES* (D2B:join *D2B-TYPES*) "ALL") "]"))
      (princ (strcat "\n  2  Include xrefs  [" (if *D2B-INCXREF* "ON" "OFF") "]"))
      (princ (strcat "\n  3  Xref names     [" (if *D2B-XWILD* (D2B:join *D2B-XWILD*) "any") "]"))
      (setq pick (getint "\nEdit [1/2/3, -1 = reset, Enter = done]: "))
      (cond
        ((or (null pick) (= pick 0)) nil)
        ((= pick -1) (setq *D2B-TYPES* nil *D2B-INCXREF* nil *D2B-XWILD* nil) T)
        ((= pick 1)
         (setq s (getstring T "\n  Object types, comma separated, for example HATCH,IMAGE (blank = all): "))
         (setq *D2B-TYPES* (mapcar 'strcase (D2B:split s))) T)
        ((= pick 2) (setq *D2B-INCXREF* (not *D2B-INCXREF*)) T)
        ((= pick 3)
         (setq s (getstring T "\n  Xref name wildcards, comma separated (blank = any): "))
         (setq *D2B-XWILD* (D2B:split s)) T)
        (T T)))
  )
  (princ)
)

(defun c:IMGD2B ( / *error* oldce ss i e tp out)
  (setq oldce (getvar "CMDECHO"))
  (defun *error* (msg) (if oldce (setvar "CMDECHO" oldce)) (princ))
  (setvar "CMDECHO" 0)
  (setq out (ssadd))
  (if (setq ss (ssget "_X" '((0 . "IMAGE,OLE2FRAME,PDFUNDERLAY,DWFUNDERLAY,DGNUNDERLAY,INSERT"))))
    (progn
      (setq i 0)
      (repeat (sslength ss)
        (setq e (ssname ss i) tp (cdr (assoc 0 (entget e))))
        (if (or (/= tp "INSERT") (and *D2B-INCXREF* (D2B:xref-hit e))) (ssadd e out))
        (setq i (1+ i)))))
  (if (> (sslength out) 0)
    (progn (command "_.DRAWORDER" out "" "_Back")
           (princ (strcat "\nIMGD2B: " (itoa (sslength out)) " image(s), underlay(s) and OLE object(s) sent to back.")))
    (princ "\nIMGD2B: no images, underlays or OLE objects found."))
  (setvar "CMDECHO" oldce)
  (princ)
)

(setq *xrl-mode*    "V")

(setq *xrl-saveall* T)

(if (not *xrl-saved*) (setq *xrl-saved* nil))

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

(setq *xrl-default-keywords* nil)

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

(if (null *BV:PREFIX*) (setq *BV:PREFIX* "VIEW"))

(if (null *BV:MARGIN*) (setq *BV:MARGIN* 0.0))

(defun bv:dot (v1 v2)
  (+ (* (car v1) (car v2)) (* (cadr v1) (cadr v2)) (* (caddr v1) (caddr v2)))
)

(defun bv:cross (v1 v2)
  (list (- (* (cadr v1) (caddr v2)) (* (caddr v1) (cadr v2)))
        (- (* (caddr v1) (car v2)) (* (car v1) (caddr v2)))
        (- (* (car v1) (cadr v2)) (* (cadr v1) (car v2)))
  )
)

(defun bv:vlen (v) (sqrt (bv:dot v v)))

(defun bv:unitvec (v / l)
  (setq l (bv:vlen v))
  (if (equal l 0.0 1e-9)
    (list 0.0 0.0 1.0)
    (mapcar '(lambda (x) (/ x l)) v)
  )
)

(defun bv:digits-only (s / i n c out)
  (setq out "" i 1 n (strlen s))
  (while (<= i n)
    (setq c (substr s i 1))
    (if (and (>= (ascii c) 48) (<= (ascii c) 57)) (setq out (strcat out c)))
    (setq i (1+ i))
  )
  out
)

(defun bv:alldigits (s / i n ok c)
  (setq ok (> (strlen s) 0) i 1 n (strlen s))
  (while (and ok (<= i n))
    (setq c (substr s i 1))
    (if (not (and (>= (ascii c) 48) (<= (ascii c) 57))) (setq ok nil))
    (setq i (1+ i))
  )
  ok
)

(defun bv:next-name (prefix / rec nm suf maxn num plen)
  (setq maxn 0 plen (strlen prefix))
  (setq rec (tblnext "VIEW" T))
  (while rec
    (setq nm (cdr (assoc 2 rec)))
    (if (and nm (>= (strlen nm) (1+ plen))
             (= (strcase (substr nm 1 plen)) (strcase prefix)))
      (progn
        (setq suf (substr nm (1+ plen)))
        (if (bv:alldigits suf)
          (progn (setq num (atoi suf)) (if (> num maxn) (setq maxn num)))
        )
      )
    )
    (setq rec (tblnext "VIEW"))
  )
  (strcat prefix (itoa (1+ maxn)))
)

(defun bv:print-settings ()
  (princ "\n==== BOXVIEW SETTINGS ====")
  (princ (strcat "\n  P  View-name prefix            : " *BV:PREFIX*))
  (princ (strcat "\n  M  Zoom margin (% per side)    : " (rtos *BV:MARGIN* 2 2) "%"))
  (princ "\n  Q  Done")
)

(defun bv:show-settings ( / kw done newstr newval)
  (setq done nil)
  (while (not done)
    (bv:print-settings)
    (initget "P M Q")
    (setq kw (getkword "\nOption [P/M/Q] <Q>: "))
    (cond
      ((= kw "P")
       (setq newstr (getstring t (strcat "View-name prefix <" *BV:PREFIX* ">: ")))
       (if (/= newstr "") (setq *BV:PREFIX* newstr))
      )
      ((= kw "M")
       (initget 4)
       (setq newval (getreal (strcat "Zoom margin percent per side <" (rtos *BV:MARGIN* 2 2) ">: ")))
       (if newval (setq *BV:MARGIN* newval))
      )
      ((or (null kw) (= kw "Q")) (setq done T))
    )
  )
)

(defun bv:pick-tolerance ( / vsize scrsize h wuperpix pb)
  (setq vsize (getvar "VIEWSIZE"))
  (setq scrsize (getvar "SCREENSIZE"))
  (setq h (cadr scrsize))
  (if (or (null h) (<= h 0)) (setq h 1000.0))
  (setq wuperpix (/ vsize (float h)))
  (setq pb (getvar "PICKBOX"))
  (if (or (null pb) (< pb 1)) (setq pb 3))
  (* (float pb) wuperpix)
)

(defun bv:resolve-ent (pt / tol gbox p1 p2 ss n i en best bestd d clpt)
  (setq tol (bv:pick-tolerance))
  (setq gbox (* tol 4.0))
  (setq p1 (list (- (car pt) gbox) (- (cadr pt) gbox)))
  (setq p2 (list (+ (car pt) gbox) (+ (cadr pt) gbox)))
  (setq ss (ssget "_C" p1 p2 (list (cons 0 "LWPOLYLINE"))))
  (setq best nil bestd nil)
  (if ss
    (progn
      (setq i 0 n (sslength ss))
      (while (< i n)
        (setq en (ssname ss i))
        (setq clpt (vlax-curve-getClosestPointTo en pt))
        (setq d (distance pt clpt))
        (if (and (<= d tol) (or (null bestd) (< d bestd)))
          (setq bestd d best en)
        )
        (setq i (1+ i))
      )
    )
  )
  best
)

(defun bv:get-corners (en / edata norm elev flag closed vlist bulges nv pts v)
  (setq edata (entget en))
  (setq norm (cdr (assoc 210 edata)))
  (if (null norm) (setq norm (list 0.0 0.0 1.0)))
  (setq elev (cdr (assoc 38 edata)))
  (if (null elev) (setq elev 0.0))
  (setq flag (cdr (assoc 70 edata)))
  (if (null flag) (setq flag 0))
  (setq closed (= 1 (logand 1 flag)))
  (setq vlist nil bulges nil)
  (foreach pr edata
    (cond
      ((= (car pr) 10) (setq vlist (cons (cdr pr) vlist)))
      ((= (car pr) 42) (setq bulges (cons (cdr pr) bulges)))
    )
  )
  (setq vlist (reverse vlist))
  (setq nv (length vlist))
  (cond
    ((not closed)
     (princ "\nBOXVIEW: selected polyline is not closed -- skipped.")
     nil
    )
    ((/= nv 4)
     (princ (strcat "\nBOXVIEW: selected polyline has " (itoa nv) " vertices (need 4) -- skipped."))
     nil
    )
    ((vl-some '(lambda (b) (/= b 0.0)) bulges)
     (princ "\nBOXVIEW: selected polyline has an arc segment (nonzero bulge) -- not a rectangle, skipped.")
     nil
    )
    (T
      (setq pts nil)
      (foreach v vlist
        (setq pts (cons (trans (list (car v) (cadr v) elev) norm 0) pts))
      )
      (list (reverse pts) norm)
    )
  )
)

(defun bv:angdiff (a1 a2 / d)
  (setq d (- a2 a1))
  (while (> d pi) (setq d (- d (* 2.0 pi))))
  (while (< d (- pi)) (setq d (+ d (* 2.0 pi))))
  d
)

(defun bv:check-rect (pts / i p0 p1 p2 a1 a2 d ok tol)
  (setq ok T i 0 tol (/ pi 180.0))
  (while (< i 4)
    (setq p0 (nth (rem (+ i 3) 4) pts)
          p1 (nth i pts)
          p2 (nth (rem (+ i 1) 4) pts))
    (setq a1 (angle p1 p0) a2 (angle p1 p2))
    (setq d (abs (- (abs (bv:angdiff a1 a2)) (/ pi 2.0))))
    (if (> d tol) (setq ok nil))
    (setq i (1+ i))
  )
  ok
)

(defun bv:bottom-edge-index (pts / i best bestY midY p1 p2)
  (setq best 0 bestY nil i 0)
  (while (< i 4)
    (setq p1 (nth i pts) p2 (nth (rem (1+ i) 4) pts))
    (setq midY (/ (+ (cadr p1) (cadr p2)) 2.0))
    (if (or (null bestY) (< midY bestY)) (setq bestY midY best i))
    (setq i (1+ i))
  )
  best
)

(defun bv:build-ucs-points (pts normal bottomidx / pA pB cen xdir ydir dotv origin xpt yhint)
  (setq pA (nth bottomidx pts))
  (setq pB (nth (rem (1+ bottomidx) 4) pts))
  (setq cen (list (/ (apply '+ (mapcar 'car pts)) 4.0)
                  (/ (apply '+ (mapcar 'cadr pts)) 4.0)
                  (/ (apply '+ (mapcar 'caddr pts)) 4.0)))
  (setq xdir (bv:unitvec (mapcar '- pB pA)))
  (setq ydir (bv:unitvec (bv:cross normal xdir)))
  (setq dotv (bv:dot (mapcar '- cen pA) ydir))
  (if (< dotv 0.0)
    (progn
      (setq origin pB xpt pA)
      (setq xdir (bv:unitvec (mapcar '- xpt origin)))
      (setq ydir (bv:unitvec (bv:cross normal xdir)))
    )
    (setq origin pA xpt pB)
  )
  (setq yhint (mapcar '+ origin ydir))
  (list origin xpt yhint)
)

(defun bv:process-one (en prefix margin / result pts normal bidx ucspts
                        origin xpt yhint localpts minx maxx miny maxy
                        w h padx pady viewname)
  (setq result (bv:get-corners en))
  (if (null result)
    nil
    (progn
      (setq pts (car result) normal (cadr result))
      (if (not (bv:check-rect pts))
        (princ "\nBOXVIEW: WARNING -- corners are not ~90 deg; proceeding anyway.")
      )
      (setq bidx (bv:bottom-edge-index pts))
      (setq ucspts (bv:build-ucs-points pts normal bidx))
      (setq origin (nth 0 ucspts) xpt (nth 1 ucspts) yhint (nth 2 ucspts))

      (setq *BV:SAVED-UCSVIEW* (getvar "UCSVIEW"))
      (if (vl-catch-all-error-p (vl-catch-all-apply 'setvar (list "UCSVIEW" 1)))
        (princ "\nBOXVIEW: WARNING -- could not set UCSVIEW to 1; saved view's UCS association depends on its current ambient value.")
      )

      (setq *BV:OPEN-TEMPVIEW* (strcat "BVCKPT" (bv:digits-only (rtos (getvar "CDATE") 2 6))))
      (command "_.-VIEW" "_Save" *BV:OPEN-TEMPVIEW*)

      (command "_.UCS" "_World")
      (command "_.UCS" origin xpt yhint)
      (command "_.PLAN" "")

      (setq localpts (mapcar '(lambda (p) (trans p 0 1)) pts))
      (setq minx (apply 'min (mapcar 'car localpts)))
      (setq maxx (apply 'max (mapcar 'car localpts)))
      (setq miny (apply 'min (mapcar 'cadr localpts)))
      (setq maxy (apply 'max (mapcar 'cadr localpts)))
      (setq w (- maxx minx) h (- maxy miny))
      (setq padx (* w (/ margin 100.0)) pady (* h (/ margin 100.0)))
      (setq minx (- minx padx) maxx (+ maxx padx))
      (setq miny (- miny pady) maxy (+ maxy pady))

      (command "_.ZOOM" "_Window" (list minx miny) (list maxx maxy))

      (setq viewname (bv:next-name prefix))
      (command "_.-VIEW" "_Save" viewname)

      (command "_.-VIEW" "_Restore" *BV:OPEN-TEMPVIEW*)
      (command "_.-VIEW" "_Delete" *BV:OPEN-TEMPVIEW*)
      (setq *BV:OPEN-TEMPVIEW* nil)

      (setvar "UCSVIEW" *BV:SAVED-UCSVIEW*)
      (setq *BV:SAVED-UCSVIEW* nil)

      (princ (strcat "\nBOXVIEW: saved \"" viewname "\" (no layer snapshot)."))
      viewname
    )
  )
)

(defun bv:pick-one ( / pt en)
  (initget "S")
  (setq pt (getpoint "\nSelect rectangle (Enter to exit, S for settings): "))
  (cond
    ((and pt (= (type pt) 'STR) (= pt "S")) 'settings)
    ((not pt) 'exit)
    (T
      (setq en (bv:resolve-ent pt))
      (if en en 'miss)
    )
  )
)

(defun c:BOXVIEW ( / *error* saved-cmdecho done r)

  (defun *error* (msg)
    (if *BV:SAVED-UCSVIEW*
      (progn (setvar "UCSVIEW" *BV:SAVED-UCSVIEW*) (setq *BV:SAVED-UCSVIEW* nil))
    )
    (if saved-cmdecho (setvar "CMDECHO" saved-cmdecho))
    (if *BV:OPEN-TEMPVIEW*
      (progn
        (vl-catch-all-apply 'command-s (list "_.-VIEW" "_Restore" *BV:OPEN-TEMPVIEW*))
        (vl-catch-all-apply 'command-s (list "_.-VIEW" "_Delete" *BV:OPEN-TEMPVIEW*))
        (setq *BV:OPEN-TEMPVIEW* nil)
      )
    )
    (if (and msg (not (member msg '("Function cancelled" "quit / exit abort"))))
      (princ (strcat "\nBOXVIEW error: " msg))
    )
    (princ)
  )

  (setq *BV:OPEN-TEMPVIEW* nil)
  (setq *BV:SAVED-UCSVIEW* nil)
  (setq saved-cmdecho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (setq done nil)
  (while (not done)
    (setq r (bv:pick-one))
    (cond
      ((eq r 'exit) (setq done T))
      ((eq r 'settings) (bv:show-settings))
      ((eq r 'miss) (princ "\nBOXVIEW: no closed 4-vertex LWPOLYLINE found at that pick -- try again."))
      (T (bv:process-one r *BV:PREFIX* *BV:MARGIN*))
    )
  )

  (setvar "CMDECHO" saved-cmdecho)
  (princ)
)

(setq *LISPY-DEFAULT-HOURS* 12.0)

(setq *LISPY-DEFAULT-SKIP* "ARCHIVE,BACKUP,BACKUPS,OLD")

(defun LISPY:get (key default / v)
  (setq v (getenv key))
  (if (and v (/= v "")) v default)
)

(defun LISPY:folder ( / f)
  (setq f (LISPY:get "LISPY_FOLDER" nil))
  (if f (LISPY:normpath f) nil)
)

(defun LISPY:hours ( / v)
  (setq v (distof (LISPY:get "LISPY_HOURS" (rtos *LISPY-DEFAULT-HOURS* 2 2)) 2))
  (if (and v (> v 0.0)) v *LISPY-DEFAULT-HOURS*)
)

(defun LISPY:subfolders-p () (= (LISPY:get "LISPY_SUBFOLDERS" "0") "1"))

(defun LISPY:save-p ()       (= (LISPY:get "LISPY_SAVE" "0") "1"))

(defun LISPY:pattern ()      (LISPY:get "LISPY_PATTERN" "*"))

(defun LISPY:skip ()         (LISPY:get "LISPY_SKIP" *LISPY-DEFAULT-SKIP*))

(defun LISPY:normpath (p / n)
  (setq n (vl-string-translate "/" "\\" p))
  (while (and (> (strlen n) 3) (= (substr n (strlen n)) "\\"))
    (setq n (substr n 1 (1- (strlen n))))
  )
  n
)

(defun LISPY:split (s / out cur i ch)
  (setq out nil cur "" i 1)
  (while (<= i (strlen s))
    (setq ch (substr s i 1))
    (if (= ch ",")
      (progn (if (/= cur "") (setq out (cons (strcase cur) out))) (setq cur ""))
      (if (/= ch " ") (setq cur (strcat cur ch)))
    )
    (setq i (1+ i))
  )
  (if (/= cur "") (setq out (cons (strcase cur) out)))
  (reverse out)
)

(defun LISPY:parseCDATE ( / cd datepart frac y m d hms h mi s)
  (setq cd (getvar "CDATE"))
  (setq datepart (fix cd))
  (setq y (fix (/ datepart 10000)))
  (setq m (fix (/ (rem datepart 10000) 100)))
  (setq d (rem datepart 100))
  (setq frac (- cd datepart))
  (setq hms (fix (+ (* frac 1000000.0) 0.5)))
  (setq h  (fix (/ hms 10000)))
  (setq mi (fix (/ (rem hms 10000) 100)))
  (setq s  (rem hms 100))
  (list y m d h mi s)
)

(defun LISPY:ifloor (a b / q)
  (setq q (/ a b))
  (if (and (/= (rem a b) 0) (< (* a b) 0))
    (1- q)
    q
  )
)

(defun LISPY:days-from-civil (y m d / yy era yoe mm doy doe)
  (setq yy  (- y (if (<= m 2) 1 0)))
  (setq era (LISPY:ifloor (if (>= yy 0) yy (- yy 399)) 400))
  (setq yoe (- yy (* era 400)))
  (setq mm  (if (> m 2) (- m 3) (+ m 9)))
  (setq doy (+ (LISPY:ifloor (+ (* 153 mm) 2) 5) d -1))
  (setq doe (+ (* yoe 365) (LISPY:ifloor yoe 4) (- (LISPY:ifloor yoe 100)) doy))
  (+ (* era 146097) doe -719468)
)

(defun LISPY:oledate ( / c y m d h mi s daysunix)
  (setq c (LISPY:parseCDATE))
  (setq y (nth 0 c) m (nth 1 c) d (nth 2 c) h (nth 3 c) mi (nth 4 c) s (nth 5 c))
  (setq daysunix (LISPY:days-from-civil y m d))
  (+ (float (+ daysunix 25569))
     (/ (+ (* h 3600.0) (* mi 60.0) s) 86400.0))
)

(defun LISPY:filedate (fname / fso file date res)
  (setq res
    (vl-catch-all-apply
      '(lambda ()
         (setq fso  (vlax-create-object "Scripting.FileSystemObject"))
         (setq file (vlax-invoke-method fso 'GetFile fname))
         (setq date (vlax-get-property file 'DateLastModified))
         (vlax-release-object file)
         (vlax-release-object fso)
       )
    )
  )
  (if (vl-catch-all-error-p res) nil date)
)

(defun LISPY:agestr (daysdelta / hrs mins)
  (setq hrs (* 24.0 daysdelta))
  (if (< hrs 1.0)
    (progn
      (setq mins (* 60.0 hrs))
      (strcat (rtos mins 2 0) " min ago")
    )
    (strcat (rtos hrs 2 1) " hr ago")
  )
)

(defun LISPY:spaces (n / s)
  (setq s "")
  (repeat n (setq s (strcat s " ")))
  s
)

(defun LISPY:pad (s n / d)
  (setq d (- n (strlen s)))
  (if (< d 1) (setq d 1))
  (strcat s (LISPY:spaces d))
)

(defun LISPY:isLsp (nm / ext)
  (setq ext (vl-filename-extension nm))
  (and ext (= (strcase ext) ".LSP"))
)

(defun LISPY:collect (folder skiplist pattern deep / out nm sub)
  (setq out nil)
  (foreach nm (vl-directory-files folder "*.*" 1)
    (if (and (LISPY:isLsp nm) (wcmatch (strcase nm) (strcase pattern)))
      (setq out (cons (strcat folder "\\" nm) out))
    )
  )
  (if deep
    (foreach sub (vl-directory-files folder nil -1)
      (if (and (not (member sub '("." "..")))
               (not (member (strcase sub) skiplist)))
        (setq out (append (LISPY:collect (strcat folder "\\" sub) skiplist pattern deep) out))
      )
    )
  )
  out
)

(defun LISPY:relname (full root)
  (if (and (> (strlen full) (strlen root)) (= (strcase (substr full 1 (strlen root))) (strcase root)))
    (substr full (+ 2 (strlen root)))
    full
  )
)

(defun LISPY:run (rerun / root hrs files now cutoff hits full fd loaded failed res h selfhit)
  (setq root (LISPY:folder))
  (setq hrs  (LISPY:hours))
  (princ (strcat "\n[LISPY -- RELOAD .lsp FILES SAVED IN THE LAST " (rtos hrs 2 1) " HOURS]"))
  (cond
    ((not root)
      (princ "\n  No folder set. Run LISPYCFG to choose one.")
    )
    ((not (vl-file-directory-p root))
      (princ (strcat "\n  Folder not found: " root "\n  Run LISPYCFG to choose another."))
    )
    (T
      (setq files (LISPY:collect root (LISPY:split (LISPY:skip)) (LISPY:pattern) (LISPY:subfolders-p)))
      (if (not files)
        (princ "\n  No .lsp files found.")
        (progn
          (setq now    (LISPY:oledate)
                cutoff (- now (/ hrs 24.0))
                hits   nil)
          (foreach full files
            (setq fd (LISPY:filedate full))
            (if fd
              (if (>= fd cutoff)
                (setq hits (cons (list (LISPY:relname full root) full fd) hits))
              )
              (princ (strcat "\n  [!] Could not read modified time: " (LISPY:relname full root)))
            )
          )
          (if (not hits)
            (princ (strcat "\n  No .lsp files modified in the last " (rtos hrs 2 1) " hours."))
            (progn
              (setq hits (mapcar '(lambda (k) (nth k hits)) (vl-sort-i hits '(lambda (a b) (> (caddr a) (caddr b))))))
              (setq loaded 0 failed nil selfhit nil)
              (foreach h hits
                (setq res (vl-catch-all-apply 'load (list (cadr h))))
                (if (vl-catch-all-error-p res)
                  (progn
                    (setq failed (cons (car h) failed))
                    (princ (strcat "\n  " (LISPY:pad (car h) 28)
                                   (LISPY:agestr (- now (caddr h)))
                                   "   [FAILED: " (vl-catch-all-error-message res) "]"))
                  )
                  (progn
                    (setq loaded (1+ loaded))
                    (if (member (strcase (vl-filename-base (car h))) '("LISPY" "EASYWORKFLOW")) (setq selfhit T))
                    (princ (strcat "\n  " (LISPY:pad (car h) 28)
                                   (LISPY:agestr (- now (caddr h)))))
                  )
                )
              )
              (princ (strcat "\n\n" (itoa loaded) " loaded"
                             (if failed (strcat ", " (itoa (length failed)) " failed") "")
                             "."))
              (if (and selfhit (not rerun))
                (progn
                  (princ "\n\n[LISPY -- LISPY itself was reloaded; running again to pick up the update]")
                  (LISPY:run T)
                )
              )
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun c:LISPY ( / *error* old-cmdecho)
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*BREAK*")))
      (princ (strcat "\nLISPY error: " msg)))
    (princ))
  (if (not (LISPY:folder))
    (progn
      (princ "\n[LISPY] First run: choose your LISP folder.")
      (c:LISPYCFG)
    )
  )
  (if (LISPY:folder)
    (progn
      (LISPY:run nil)
      (if (LISPY:save-p)
        (progn
          (setq old-cmdecho (getvar "CMDECHO"))
          (setvar "CMDECHO" 0)
          (command "_.QSAVE")
          (setvar "CMDECHO" old-cmdecho)
          (princ "\n[LISPY] Drawing saved (QSAVE).")
        )
      )
    )
  )
  (princ)
)

(defun LISPY:show ()
  (princ "\n---------------- LISPY SETTINGS ----------------")
  (princ (strcat "\n  Folder      : " (if (LISPY:folder) (LISPY:folder) "(not set)")))
  (princ (strcat "\n  Hours       : " (rtos (LISPY:hours) 2 1)))
  (princ (strcat "\n  Subfolders  : " (if (LISPY:subfolders-p) "ON" "OFF")))
  (princ (strcat "\n  Skip folders: " (LISPY:skip)))
  (princ (strcat "\n  Name filter : " (LISPY:pattern)))
  (princ (strcat "\n  Save drawing after reload: " (if (LISPY:save-p) "ON" "OFF")))
  (princ "\n-------------------------------------------------")
)

(defun LISPY:setfolder ( / typed picked p)
  (setq typed (getstring T "\n  Folder path, or press Enter to pick any file inside the folder: "))
  (if (= typed "")
    (progn
      (setq picked (getfiled "Pick any file inside your LISP folder" "" "" 16))
      (if picked (setq p (vl-filename-directory picked)))
    )
    (setq p typed)
  )
  (cond
    ((not p) (princ "\n  No change."))
    ((not (vl-file-directory-p (LISPY:normpath p)))
      (princ "\n  That folder was not found. No change.")
    )
    (T
      (setenv "LISPY_FOLDER" (LISPY:normpath p))
      (princ (strcat "\n  Folder set to " (LISPY:normpath p)))
    )
  )
)

(defun c:LISPYCFG ( / done kw n s)
  (setq done nil)
  (if (not (LISPY:folder)) (LISPY:setfolder))
  (while (not done)
    (LISPY:show)
    (initget "Folder Hours Subfolders Skip Name Save Done")
    (setq kw (getkword "\n  [Folder/Hours/Subfolders/Skip/Name/Save/Done] <Done>: "))
    (cond
      ((or (not kw) (= kw "Done")) (setq done T))
      ((= kw "Folder") (LISPY:setfolder))
      ((= kw "Hours")
        (setq n (getreal (strcat "\n  Hours to look back <" (rtos (LISPY:hours) 2 1) ">: ")))
        (if (and n (> n 0.0)) (setenv "LISPY_HOURS" (rtos n 2 2)))
      )
      ((= kw "Subfolders")
        (setenv "LISPY_SUBFOLDERS" (if (LISPY:subfolders-p) "0" "1"))
      )
      ((= kw "Skip")
        (setq s (getstring T "\n  Folder names to skip, separated by commas: "))
        (if (/= s "") (setenv "LISPY_SKIP" s))
      )
      ((= kw "Name")
        (setq s (getstring T "\n  File name filter, for example * or MY*  <*>: "))
        (setenv "LISPY_PATTERN" (if (= s "") "*" s))
      )
      ((= kw "Save")
        (setenv "LISPY_SAVE" (if (LISPY:save-p) "0" "1"))
      )
    )
  )
  (princ)
)

(setq *QTB:SEP* (chr 1))

(defun QTB:IsNum (v)
  (if (member (type v) '(INT REAL)) T nil)
)

(defun QTB:Num (val dec / s)
  (setq s (rtos (float val) 2 dec))
  (if (and (vl-string-search "." s) (not (vl-string-search "E" (strcase s))))
    (progn
      (while (= (substr s (strlen s) 1) "0")
        (setq s (substr s 1 (1- (strlen s))))
      )
      (if (= (substr s (strlen s) 1) ".")
        (setq s (substr s 1 (1- (strlen s))))
      )
    )
  )
  (if (= (substr s 1 1) ".") (setq s (strcat "0" s)))
  (if (= (substr s 1 2) "-.") (setq s (strcat "-0" (substr s 2))))
  (if (or (= s "") (= s "-") (= s "-0")) (setq s "0"))
  s
)

(defun QTB:NZ (v)
  (if (and (QTB:IsNum v) (/= v 0)) v nil)
)

(defun QTB:Join (lst sep / s x n)
  (setq s "" n 0)
  (foreach x lst
    (setq s (if (= n 0) x (strcat s sep x)))
    (setq n (1+ n))
  )
  s
)

(defun QTB:Key (parts / s p)
  (setq s "")
  (foreach p parts
    (setq s (strcat s p *QTB:SEP*))
  )
  s
)

(defun QTB:Squeeze (s / out prev c)
  (setq out nil prev 32)
  (foreach c (vl-string->list s)
    (if (not (and (= c 32) (= prev 32)))
      (setq out (cons c out))
    )
    (setq prev c)
  )
  (if (and out (= (car out) 32)) (setq out (cdr out)))
  (vl-list->string (reverse out))
)

(defun QTB:Hex4 (lst / v i c d)
  (setq v 0 i 0)
  (while (and v (< i 4))
    (setq c (nth i lst))
    (setq d
      (cond
        ((null c) nil)
        ((and (>= c 48) (<= c 57)) (- c 48))
        ((and (>= c 65) (<= c 70)) (- c 55))
        ((and (>= c 97) (<= c 102)) (- c 87))
      )
    )
    (setq v (if d (+ (* v 16) d) nil) i (1+ i))
  )
  v
)

(defun QTB:SubAll (s old new / p)
  (setq p 0)
  (while (setq p (vl-string-search old s p))
    (setq s (strcat (substr s 1 p) new (substr s (+ p 1 (strlen old)))))
    (setq p (+ p (strlen new)))
  )
  s
)

(defun QTB:Specials (s / u)
  (if (vl-string-search "%%" s)
    (progn
      (setq s (QTB:SubAll s "%%%" (chr 1)))
      (foreach u (list (cons "%%d" (chr 176)) (cons "%%D" (chr 176))
                       (cons "%%p" (chr 177)) (cons "%%P" (chr 177))
                       (cons "%%c" (chr 216)) (cons "%%C" (chr 216))
                       (cons "%%u" "") (cons "%%U" "") (cons "%%o" "") (cons "%%O" ""))
        (setq s (QTB:SubAll s (car u) (cdr u)))
      )
      (setq s (QTB:SubAll s (chr 1) "%"))
    )
  )
  s
)

(defun QTB:Unformat (s / lst out c n)
  (setq lst (vl-string->list (QTB:Specials s)) out nil)
  (while lst
    (setq c (car lst) lst (cdr lst))
    (cond

      ((= c 92)
       (setq n (car lst))
       (cond
         ((null n))

         ((member n '(92 123 125))
          (setq out (cons n out) lst (cdr lst))
         )

         ((and (= n 85) (= (cadr lst) 43) (QTB:Hex4 (cddr lst)) (<= (QTB:Hex4 (cddr lst)) 255))
          (setq out (cons (QTB:Hex4 (cddr lst)) out) lst (cddr (cddddr lst)))
         )

         ((member n '(80 78 88 126))
          (setq out (cons 32 out) lst (cdr lst))
         )

         ((member n '(76 108 79 111 75 107))
          (setq lst (cdr lst))
         )

         ((= n 83)
          (setq lst (cdr lst))
          (while (and lst (/= (car lst) 59))
            (setq out (cons (if (member (car lst) '(94 35)) 47 (car lst)) out))
            (setq lst (cdr lst))
          )
          (setq lst (cdr lst))
         )

         ((member n '(65 67 99 70 102 72 112 81 84 87))
          (while (and lst (/= (car lst) 59))
            (setq lst (cdr lst))
          )
          (setq lst (cdr lst))
         )

         (T (setq out (cons 92 out)))
       )
      )

      ((or (= c 123) (= c 125)))

      ((and (= c 94) (member (car lst) '(73 74 77)))
       (setq out (cons 32 out) lst (cdr lst))
      )

      ((< c 32) (setq out (cons 32 out)))
      (T (setq out (cons c out)))
    )
  )
  (QTB:Squeeze (vl-list->string (reverse out)))
)

(defun QTB:Xml (s / lst out c acc k)
  (if (/= (type s) 'STR) (setq s (vl-princ-to-string s)))
  (if (> (strlen s) 32000) (setq s (substr s 1 32000)))
  (setq lst (vl-string->list s))
  (if (vl-every
        (function
          (lambda (c)
            (and (> c 31) (< c 127) (/= c 34) (/= c 38) (/= c 60) (/= c 62))
          )
        )
        lst
      )
    s
    (progn
      (setq out nil acc "" k 0)
      (foreach c lst
        (setq out
          (cons
            (cond
              ((= c 38) "&amp;")
              ((= c 60) "&lt;")
              ((= c 62) "&gt;")
              ((= c 34) "&quot;")
              ((< c 32) " ")
              ((< c 127) (chr c))
              ((and (>= c 55296) (<= c 57343)) "?")
              ((or (= c 65534) (= c 65535)) "?")
              (T (strcat "&#" (itoa c) ";"))
            )
            out
          )
        )
        (setq k (1+ k))

        (if (>= k 200)
          (progn
            (setq acc (strcat acc (apply 'strcat (reverse out))))
            (setq out nil k 0)
          )
        )
      )
      (strcat acc (apply 'strcat (reverse out)))
    )
  )
)

(defun QTB:Amp2 (s / out c)
  (setq out "")
  (foreach c (vl-string->list s)
    (setq out (strcat out (if (= c 38) "&&" (chr c))))
  )
  out
)

(defun QTB:Units ( / u names)
  (setq u (getvar "INSUNITS"))
  (setq names
    '((0 . "Unitless") (1 . "Inches") (2 . "Feet") (3 . "Miles")
      (4 . "Millimeters") (5 . "Centimeters") (6 . "Meters")
      (7 . "Kilometers") (10 . "Yards") (14 . "Decimeters")
      (21 . "US survey feet"))
  )
  (strcat (if (assoc u names) (cdr (assoc u names)) "Other")
          " (INSUNITS = " (itoa u) ")")
)

(defun QTB:Layers ( / rec nm ed fl col tc lw out)
  (setq out nil)
  (setq rec (tblnext "LAYER" T))
  (while rec
    (setq nm (cdr (assoc 2 rec)))
    (setq ed
      (vl-catch-all-apply
        (function (lambda () (entget (tblobjname "LAYER" nm)))) nil
      )
    )
    (if (or (vl-catch-all-error-p ed) (null ed)) (setq ed rec))
    (setq fl (cdr (assoc 70 ed)))
    (if (null fl) (setq fl 0))
    (setq col (cdr (assoc 62 ed)))
    (if (null col) (setq col 7))
    (setq tc (cdr (assoc 420 ed)))
    (setq lw (cdr (assoc 370 ed)))
    (setq out
      (cons
        (list
          (strcase nm)
          nm
          (if tc
            (strcat "RGB " (itoa (rem (/ tc 65536) 256)) ","
                    (itoa (rem (/ tc 256) 256)) "," (itoa (rem tc 256)))
            (abs col)
          )
          (strcase (if (cdr (assoc 6 ed)) (cdr (assoc 6 ed)) "CONTINUOUS"))
          (cond
            ((or (null lw) (= lw -3)) "Default")
            ((= lw -1) "ByLayer")
            ((= lw -2) "ByBlock")
            (T (strcat (QTB:Num (/ lw 100.0) 2) " mm"))
          )
          (if (< col 0) "No" "Yes")
          (if (= (logand fl 1) 1) "Yes" "No")
          (if (= (logand fl 4) 4) "Yes" "No")
          (if (and (assoc 290 ed) (= (cdr (assoc 290 ed)) 0)) "No" "Yes")
          (if (or (= (logand fl 16) 16) (vl-string-search "|" nm)) "Yes" "No")
        )
        out
      )
    )
    (setq rec (tblnext "LAYER"))
  )
  (reverse out)
)

(defun QTB:LayRec (lyr lays / r)
  (setq r (assoc (strcase lyr) lays))
  (if r
    r
    (list (strcase lyr) lyr 7 "CONTINUOUS" "Default" "Yes" "No" "No" "Yes" "No")
  )
)

(defun QTB:CurveLen (ent / r)
  (setq r
    (vl-catch-all-apply
      (function
        (lambda ()
          (vlax-curve-getDistAtParam ent (vlax-curve-getEndParam ent))
        )
      ) nil
    )
  )
  (if (or (vl-catch-all-error-p r) (not (QTB:IsNum r))) 0.0 r)
)

(defun QTB:CurveArea (ent / r)
  (setq r
    (vl-catch-all-apply (function (lambda () (vlax-curve-getArea ent))) nil)
  )
  (if (or (vl-catch-all-error-p r) (not (QTB:IsNum r))) 0.0 (abs r))
)

(defun QTB:RecCurve (ent edata etype lyr lay / lt fl w vw closed disp len ar)
  (setq lt (cdr (assoc 6 edata)))
  (setq lt (strcase (if (and lt (/= (strcase lt) "BYLAYER")) lt (nth 3 lay))))
  (setq fl (cdr (assoc 70 edata)))
  (if (null fl) (setq fl 0))
  (setq closed nil w nil disp etype)
  (cond
    ((= etype "LWPOLYLINE")
     (setq disp "POLYLINE")
     (setq closed (= (logand fl 1) 1))

     (setq w (cdr (assoc 43 edata)))
     (if (null w) (setq w 0.0))
     (setq vw
       (mapcar 'cdr
         (vl-remove-if-not
           (function (lambda (g) (member (car g) '(40 41))))
           edata
         )
       )
     )
     (cond
       ((null vw))
       ((vl-every (function (lambda (x) (equal x (car vw) 1.0e-9))) vw)
        (if (/= (car vw) 0.0) (setq w (car vw)))
       )
       (T (setq w "VARIES"))
     )
    )
    ((= etype "POLYLINE")
     (setq closed (= (logand fl 1) 1))
     (setq w (cdr (assoc 40 edata)))
     (if (null w) (setq w 0.0))
     (if (and (cdr (assoc 41 edata)) (/= (cdr (assoc 41 edata)) w))
       (setq w "VARIES")
     )
    )
    ((= etype "CIRCLE") (setq closed T))
    ((= etype "SPLINE") (setq closed (= (logand fl 1) 1)))
    ((= etype "ELLIPSE")
     (setq closed
       (and (equal (cdr (assoc 41 edata)) 0.0 1.0e-9)
            (equal (cdr (assoc 42 edata)) (* 2.0 pi) 1.0e-9))
     )
    )
  )
  (setq len (QTB:CurveLen ent))
  (setq ar (if closed (QTB:CurveArea ent) 0.0))
  (list
    (list "L"
          (QTB:Key
            (list (strcase lyr) disp lt
                  (cond ((null w) "") ((QTB:IsNum w) (QTB:Num w 4)) (T w))
                  (if closed "Y" "N"))
          )
          (list lyr disp lt w (if closed "Yes" "No"))
          (list 1 len ar)
    )
  )
)

(defun QTB:RecHatch (ent edata lyr / pat solid r ar bad)
  (setq pat (cdr (assoc 2 edata)))
  (if (null pat) (setq pat ""))
  (setq solid (= (cdr (assoc 70 edata)) 1))
  (setq r
    (vl-catch-all-apply
      (function (lambda () (vla-get-Area (vlax-ename->vla-object ent)))) nil
    )
  )
  (if (or (vl-catch-all-error-p r) (not (QTB:IsNum r)))
    (setq ar 0.0 bad 1)
    (setq ar (abs r) bad 0)
  )
  (list
    (list "H"
          (QTB:Key (list (strcase lyr) (strcase pat) (if solid "S" "P")))
          (list lyr pat (if solid "Solid" "Pattern"))
          (list 1 ar bad)
    )
  )
)

(defun QTB:Attribs (ent / sub sd st tag val out)
  (setq out nil)
  (setq sub (entnext ent))
  (while (and sub
              (setq sd (entget sub))
              (/= (setq st (cdr (assoc 0 sd))) "SEQEND"))
    (if (= st "ATTRIB")
      (progn
        (setq tag (cdr (assoc 2 sd)))
        (setq val (cdr (assoc 1 sd)))
        (if (and tag val (/= (QTB:Squeeze val) ""))
          (setq out (cons (strcat tag "=" (QTB:Squeeze (QTB:Specials val))) out))
        )
      )
    )
    (setq sub (entnext sub))
  )
  (QTB:Join (reverse out) "; ")
)

(defun QTB:RecInsert (ent edata lyr / raw nm kind obj isd r props p pn pv ut
                      vis lens oth atts bt lenval lenkey)
  (setq raw (cdr (assoc 2 edata)))
  (setq nm raw)
  (setq kind "Block" vis nil lens nil oth nil)
  (setq obj (vl-catch-all-apply 'vlax-ename->vla-object (list ent)))
  (if (not (vl-catch-all-error-p obj))
    (progn
      (setq isd
        (vl-catch-all-apply (function (lambda () (vlax-get obj 'IsDynamicBlock))) nil)
      )

      (if (and (not (vl-catch-all-error-p isd))
               (or (= isd :vlax-true) (= isd -1) (eq isd T)))
        (progn
          (setq kind "Dynamic")
          (setq r
            (vl-catch-all-apply (function (lambda () (vlax-get obj 'EffectiveName))) nil)
          )
          (if (and (not (vl-catch-all-error-p r)) (= (type r) 'STR))
            (setq nm r)
          )
          (setq props
            (vl-catch-all-apply
              (function (lambda () (vlax-invoke obj 'GetDynamicBlockProperties))) nil
            )
          )
          (if (vl-catch-all-error-p props) (setq props nil))
          (if (and props (not (listp props)))
            (progn
              (setq props
                (vl-catch-all-apply
                  (function
                    (lambda () (vlax-safearray->list (vlax-variant-value props)))
                  ) nil
                )
              )
              (if (vl-catch-all-error-p props) (setq props nil))
            )
          )
          (foreach p props
            (setq pn
              (vl-catch-all-apply (function (lambda () (vla-get-PropertyName p))) nil)
            )
            (if (or (vl-catch-all-error-p pn) (/= (type pn) 'STR)) (setq pn ""))
            (setq pv (vl-catch-all-apply (function (lambda () (vlax-get p 'Value))) nil))
            (cond
              ((vl-catch-all-error-p pv))
              ((= (strcase pn) "ORIGIN"))
              ((wcmatch (strcase pn) "*VISIBILITY*")
               (setq vis (cons (if (= (type pv) 'STR) pv (vl-princ-to-string pv)) vis))
              )
              ((= (type pv) 'STR)
               (setq oth (cons (strcat pn "=" pv) oth))
              )
              ((QTB:IsNum pv)

               (setq ut
                 (vl-catch-all-apply (function (lambda () (vla-get-UnitsType p))) nil)
               )
               (if (and (not (vl-catch-all-error-p ut)) (= ut 2))
                 (setq lens (cons pv lens))
               )
              )
            )
          )
        )
      )
    )
  )

  (setq bt (tblsearch "BLOCK" raw))
  (if (and bt (cdr (assoc 70 bt)) (/= (logand (cdr (assoc 70 bt)) 12) 0))
    (setq kind "Xref")
  )
  (setq atts (if (= (cdr (assoc 66 edata)) 1) (QTB:Attribs ent) ""))
  (setq vis (QTB:Join (reverse vis) "; "))
  (setq oth (QTB:Join (reverse oth) "; "))
  (setq lens (reverse lens))
  (setq lenkey
    (QTB:Join (mapcar (function (lambda (v) (QTB:Num v 2))) lens) "; ")
  )
  (setq lenval
    (cond
      ((null lens) nil)
      ((= (length lens) 1) (atof lenkey))
      (T lenkey)
    )
  )
  (list
    (list "B"
          (QTB:Key (list (strcase lyr) (strcase nm) kind vis lenkey oth atts))
          (list lyr nm kind vis lenval oth atts)
          (list 1)
    )
    (list "C" (QTB:Key (list nm)) (list nm) (list 1 0 0 0 1))
  )
)

(defun QTB:RecText (edata etype lyr / raw txt ht n g emb)
  (if (= etype "MTEXT")
    (progn

      (setq raw "" emb nil)
      (foreach g edata
        (cond
          ((= (car g) 101) (setq emb T))
          ((and (not emb) (or (= (car g) 1) (= (car g) 3)))
           (setq raw (strcat raw (cdr g)))
          )
        )
      )
    )
    (setq raw (cdr (assoc 1 edata)))
  )
  (if (null raw) (setq raw ""))
  (setq txt (if (= etype "MTEXT") (QTB:Unformat raw) (QTB:Squeeze (QTB:Specials raw))))
  (setq ht (cdr (assoc 40 edata)))
  (if (null ht) (setq ht 0.0))
  (setq n (length (vl-remove 32 (vl-string->list txt))))
  (append
    (list
      (list "T"
            (QTB:Key (list (strcase lyr) etype txt (QTB:Num ht 4)))
            (list lyr etype txt ht n)
            (list 1 n)
      )
    )
    (if (/= txt "")
      (list
        (list "C" (QTB:Key (list txt)) (list txt)
              (if (= etype "MTEXT") (list 0 0 1 0 1) (list 0 1 0 0 1)))
      )
      nil
    )
  )
)

(defun QTB:MLContent (edata / g inctx txt g341 bd efn atts pend slot tag nl)
  (setq inctx T txt nil g341 nil nl 0)
  (foreach g edata
    (cond
      ((and (= (car g) 302) (= (cdr g) "LEADER{")) (setq inctx nil))
      ((and (= (car g) 301) (= (cdr g) "}")) (setq inctx nil))
      ((= (car g) 304)
       (cond
         ((= (cdr g) "LEADER_LINE{") (setq nl (1+ nl)))
         ((and inctx (null txt)) (setq txt (cdr g)))
       )
      )
      ((and (= (car g) 341) inctx (null g341)) (setq g341 (cdr g)))
    )
  )
  (cond
    (txt (list "Text" (QTB:Unformat txt) "" nl))
    (T
     (setq efn nil)
     (if g341
       (progn
         (setq bd (vl-catch-all-apply (function (lambda () (entget g341))) nil))
         (if (and (not (vl-catch-all-error-p bd)) bd (assoc 2 bd))
           (setq efn (cdr (assoc 2 bd)))
         )
       )
     )
     (if (null efn)
       (list "None" "" "" nl)
       (progn

         (setq atts nil pend nil slot nil)
         (foreach g edata
           (cond
             ((= (car g) 330)
              (setq tag nil)
              (setq bd (vl-catch-all-apply (function (lambda () (entget (cdr g)))) nil))
              (if (and (not (vl-catch-all-error-p bd)) bd (assoc 2 bd))
                (setq tag (cdr (assoc 2 bd)))
              )
              (setq pend tag)
             )
             ((= (car g) 177) (setq slot (cdr g)))
             ((= (car g) 302)
              (cond
                ((= (cdr g) ""))
                ((wcmatch (cdr g) "*{") (setq pend nil))
                (T
                 (setq tag (if pend pend (strcat "SLOT" (itoa (if slot slot 0)))))
                 (setq atts (cons (strcat tag "=" (QTB:Squeeze (cdr g))) atts))
                 (setq pend nil)
                )
              )
             )
           )
         )
         (list "Block" efn (QTB:Join (reverse atts) "; ") nl)
       )
     )
    )
  )
)

(defun QTB:RecMLeader (edata lyr / ml kind cont atts)
  (setq ml (QTB:MLContent edata))
  (setq kind (nth 0 ml) cont (nth 1 ml) atts (nth 2 ml))
  (append
    (list
      (list "M"
            (QTB:Key (list (strcase lyr) kind cont atts))
            (list lyr kind cont atts)
            (list 1 (nth 3 ml))
      )
    )
    (if (/= cont "")
      (list (list "C" (QTB:Key (list cont)) (list cont) (list 0 0 0 1 1)))
      nil
    )
  )
)

(defun QTB:RecDim (edata lyr / st nm ms ov)
  (setq st (cdr (assoc 70 edata)))
  (setq st (if st (logand st 7) 0))
  (setq nm
    (cond
      ((= st 0) "Linear")
      ((= st 1) "Aligned")
      ((= st 2) "Angular")
      ((= st 3) "Diameter")
      ((= st 4) "Radius")
      ((= st 5) "Angular 3-point")
      ((= st 6) "Ordinate")
      (T "Other")
    )
  )
  (setq ms (cdr (assoc 42 edata)))
  (if (and (QTB:IsNum ms) (member st '(2 5))) (setq ms (* ms (/ 180.0 pi))))
  (setq ms (if (QTB:IsNum ms) (atof (QTB:Num ms 2)) nil))
  (setq ov (cdr (assoc 1 edata)))
  (if (or (null ov) (= ov "<>")) (setq ov ""))
  (setq ov (QTB:Unformat ov))
  (list
    (list "D"
          (QTB:Key (list (strcase lyr) nm (if ms (QTB:Num ms 2) "") ov))
          (list lyr nm ms ov)
          (list 1)
    )
  )
)

(defun QTB:Entity (ent lays / edata etype lyr)
  (setq edata (entget ent))
  (setq etype (cdr (assoc 0 edata)))
  (setq lyr (cdr (assoc 8 edata)))
  (if (null lyr) (setq lyr "0"))
  (cond
    ((member etype '("LINE" "ARC" "CIRCLE" "LWPOLYLINE" "POLYLINE" "SPLINE" "ELLIPSE"))
     (QTB:RecCurve ent edata etype lyr (QTB:LayRec lyr lays))
    )
    ((= etype "HATCH") (QTB:RecHatch ent edata lyr))
    ((= etype "INSERT") (QTB:RecInsert ent edata lyr))
    ((member etype '("TEXT" "MTEXT")) (QTB:RecText edata etype lyr))
    ((= etype "MULTILEADER") (QTB:RecMLeader edata lyr))
    ((= etype "DIMENSION") (QTB:RecDim edata lyr))
    (T
     (list
       (list "O" (QTB:Key (list (strcase lyr) etype)) (list lyr etype) (list 1))
     )
    )
  )
)

(defun QTB:Collapse (recs / out cur r)
  (setq out nil cur nil)
  (foreach r (mapcar '(lambda (k) (nth k recs)) (vl-sort-i recs (function (lambda (a b) (< (car a) (car b))))))
    (if (and cur (= (car r) (car cur)))
      (setq cur
        (list (car cur) (cadr cur) (caddr cur)
              (mapcar '+ (nth 3 cur) (nth 3 r)))
      )
      (progn
        (if cur (setq out (cons cur out)))
        (setq cur r)
      )
    )
  )
  (if cur (setq out (cons cur out)))
  (reverse out)
)

(defun QTB:SumRec (c typ nums seq)
  (list (QTB:Key (list (strcase (nth 0 (nth 2 c))) typ))
        seq
        (list (nth 0 (nth 2 c)) typ)
        nums)
)

(defun QTB:RowL (c)
  (append (nth 2 c)
          (list (nth 0 (nth 3 c)) (QTB:NZ (nth 1 (nth 3 c))) (QTB:NZ (nth 2 (nth 3 c)))))
)

(defun QTB:RowH (c)
  (append (nth 2 c)
          (list (nth 0 (nth 3 c)) (QTB:NZ (nth 1 (nth 3 c))) (QTB:NZ (nth 2 (nth 3 c)))))
)

(defun QTB:RowB (c)
  (append (nth 2 c) (list (nth 0 (nth 3 c))))
)

(defun QTB:RowT (c)
  (append (nth 2 c) (list (nth 0 (nth 3 c)) (nth 1 (nth 3 c))))
)

(defun QTB:RowM (c)
  (append (nth 2 c) (list (nth 0 (nth 3 c)) (QTB:NZ (nth 1 (nth 3 c)))))
)

(defun QTB:RowD (c)
  (append (nth 2 c) (list (nth 0 (nth 3 c))))
)

(defun QTB:RowC (c)
  (append (nth 2 c)
          (list (QTB:NZ (nth 0 (nth 3 c))) (QTB:NZ (nth 1 (nth 3 c)))
                (QTB:NZ (nth 2 (nth 3 c))) (QTB:NZ (nth 3 (nth 3 c)))
                (nth 4 (nth 3 c))))
)

(defun QTB:Cell (v kind band)
  (cond
    ((or (null v) (and (= (type v) 'STR) (= v "")))
     (strcat "<Cell ss:StyleID=\"s" band "\"/>")
    )
    ((and (/= kind "S") (QTB:IsNum v))
     (strcat "<Cell ss:StyleID=\""
             (cond ((= kind "I") "i") ((= kind "D") "d") (T "g"))
             band "\"><Data ss:Type=\"Number\">"
             (if (= kind "I") (itoa (fix v)) (QTB:Num v 4))
             "</Data></Cell>")
    )
    (T
     (strcat "<Cell ss:StyleID=\"s" band "\"><Data ss:Type=\"String\">"
             (QTB:Xml (if (QTB:IsNum v) (QTB:Num v 4) v))
             "</Data></Cell>")
    )
  )
)

(defun QTB:CellX (v sid merge)
  (strcat "<Cell ss:StyleID=\"" sid "\""
          (if (> merge 0) (strcat " ss:MergeAcross=\"" (itoa merge) "\"") "")
          (cond
            ((or (null v) (and (= (type v) 'STR) (= v ""))) "/>")
            ((QTB:IsNum v)
             (strcat "><Data ss:Type=\"Number\">" (QTB:Num v 4) "</Data></Cell>")
            )
            (T (strcat "><Data ss:Type=\"String\">" (QTB:Xml v) "</Data></Cell>"))
          )
  )
)

(defun QTB:Options (f foot frozen grid)
  (write-line "<WorksheetOptions xmlns=\"urn:schemas-microsoft-com:office:excel\">" f)
  (write-line
    (strcat "<PageSetup><Layout x:Orientation=\"Landscape\"/>"
            "<Header x:Margin=\"0.3\"/>"
            "<Footer x:Margin=\"0.3\" x:Data=\"" foot "\"/>"
            "<PageMargins x:Bottom=\"0.75\" x:Left=\"0.5\" x:Right=\"0.5\" x:Top=\"0.75\"/>"
            "</PageSetup>")
    f
  )
  (write-line "<FitToPage/><Print><FitHeight>0</FitHeight><ValidPrinterInfo/></Print>" f)
  (if (not grid) (write-line "<DoNotDisplayGridlines/>" f))
  (if frozen
    (write-line
      (strcat "<FreezePanes/><FrozenNoSplit/><SplitHorizontal>1</SplitHorizontal>"
              "<TopRowBottomPane>1</TopRowBottomPane><ActivePane>2</ActivePane>"
              "<Panes><Pane><Number>3</Number></Pane><Pane><Number>2</Number></Pane></Panes>")
      f
    )
  )
  (write-line "</WorksheetOptions>" f)
)

(defun QTB:Sheet (f name cols rows foot / c r line i band v nr)
  (write-line (strcat "<Worksheet ss:Name=\"" name "\">") f)
  (write-line
    (strcat "<Names><NamedRange ss:Name=\"Print_Titles\" ss:RefersTo=\"=" name
            "!R1\"/></Names>")
    f
  )
  (write-line "<Table ss:DefaultRowHeight=\"15\">" f)
  (foreach c cols
    (write-line
      (strcat "<Column ss:AutoFitWidth=\"0\" ss:Width=\"" (itoa (cadr c)) "\"/>")
      f
    )
  )
  (setq line "<Row ss:AutoFitHeight=\"0\" ss:Height=\"24\">")
  (foreach c cols
    (setq line
      (strcat line "<Cell ss:StyleID=\"" (if (= (caddr c) "S") "hd" "hr")
              "\"><Data ss:Type=\"String\">" (QTB:Xml (car c)) "</Data></Cell>")
    )
  )
  (write-line (strcat line "</Row>") f)
  (setq nr 0)
  (foreach r rows
    (setq band (if (= (rem nr 2) 0) "0" "1"))
    (setq line "<Row>" i 0)
    (foreach c cols
      (setq v (nth i r))
      (setq line (strcat line (QTB:Cell v (caddr c) band)))
      (setq i (1+ i))
    )
    (write-line (strcat line "</Row>") f)
    (setq nr (1+ nr))
  )
  (write-line "</Table>" f)
  (QTB:Options f foot T T)
  (write-line
    (strcat "<AutoFilter x:Range=\"R1C1:R" (itoa (1+ nr)) "C" (itoa (length cols))
            "\" xmlns=\"urn:schemas-microsoft-com:office:excel\"></AutoFilter>")
    f
  )
  (write-line "</Worksheet>" f)
)

(defun QTB:Readme (f meta tabs totals notes foot / m tb r s)
  (write-line "<Worksheet ss:Name=\"README\">" f)
  (write-line "<Table ss:DefaultRowHeight=\"16\">" f)
  (write-line "<Column ss:AutoFitWidth=\"0\" ss:Width=\"150\"/>" f)
  (write-line "<Column ss:AutoFitWidth=\"0\" ss:Width=\"360\"/>" f)
  (write-line "<Column ss:AutoFitWidth=\"0\" ss:Width=\"90\"/>" f)
  (write-line "<Column ss:AutoFitWidth=\"0\" ss:Width=\"110\"/>" f)
  (write-line "<Column ss:AutoFitWidth=\"0\" ss:Width=\"110\"/>" f)
  (write-line
    (strcat "<Row ss:AutoFitHeight=\"0\" ss:Height=\"40\">"
            (QTB:CellX "Drawing Quantity Base" "ti" 4) "</Row>")
    f
  )
  (write-line
    (strcat "<Row ss:AutoFitHeight=\"0\" ss:Height=\"22\">"
            (QTB:CellX "Raw totals by layer and object type. Not mapped to bid items." "su" 4)
            "</Row>")
    f
  )
  (write-line "<Row/>" f)
  (foreach m meta
    (write-line
      (strcat "<Row>" (QTB:CellX (car m) "ky" 0) (QTB:CellX (cdr m) "tx" 3) "</Row>")
      f
    )
  )
  (write-line "<Row/>" f)

  (write-line
    (strcat "<Row ss:AutoFitHeight=\"0\" ss:Height=\"22\">" (QTB:CellX "Tabs" "se" 4) "</Row>")
    f
  )
  (write-line
    (strcat "<Row ss:AutoFitHeight=\"0\" ss:Height=\"20\">"
            (QTB:CellX "TAB" "hd" 0) (QTB:CellX "CONTENTS" "hd" 2)
            (QTB:CellX "ROWS" "hr" 0) "</Row>")
    f
  )
  (foreach tb tabs
    (write-line
      (strcat "<Row>" (QTB:CellX (nth 0 tb) "ky" 0) (QTB:CellX (nth 1 tb) "tx" 2)
              "<Cell ss:StyleID=\"ni\"><Data ss:Type=\"Number\">"
              (itoa (length (nth 3 tb))) "</Data></Cell></Row>")
      f
    )
  )
  (write-line "<Row/>" f)

  (write-line
    (strcat "<Row ss:AutoFitHeight=\"0\" ss:Height=\"22\">"
            (QTB:CellX "Totals by object type" "se" 4) "</Row>")
    f
  )
  (write-line
    (strcat "<Row ss:AutoFitHeight=\"0\" ss:Height=\"20\">"
            (QTB:CellX "OBJECT TYPE" "hd" 1)
            (QTB:CellX "COUNT" "hr" 0) (QTB:CellX "LENGTH" "hr" 0)
            (QTB:CellX "AREA" "hr" 0) "</Row>")
    f
  )
  (foreach r totals
    (setq s (strcat "<Row>" (QTB:CellX (nth 0 r) "tx" 1)))
    (setq s
      (strcat s "<Cell ss:StyleID=\"ni\"><Data ss:Type=\"Number\">"
              (itoa (fix (nth 1 r))) "</Data></Cell>")
    )
    (setq s
      (strcat s
              (if (QTB:NZ (nth 2 r))
                (strcat "<Cell ss:StyleID=\"nd\"><Data ss:Type=\"Number\">"
                        (QTB:Num (nth 2 r) 4) "</Data></Cell>")
                "<Cell ss:StyleID=\"nd\"/>"
              )
              (if (QTB:NZ (nth 3 r))
                (strcat "<Cell ss:StyleID=\"nd\"><Data ss:Type=\"Number\">"
                        (QTB:Num (nth 3 r) 4) "</Data></Cell>")
                "<Cell ss:StyleID=\"nd\"/>"
              )
      )
    )
    (write-line (strcat s "</Row>") f)
  )
  (write-line "<Row/>" f)

  (write-line
    (strcat "<Row ss:AutoFitHeight=\"0\" ss:Height=\"22\">" (QTB:CellX "Notes" "se" 4) "</Row>")
    f
  )
  (foreach s notes
    (write-line (strcat "<Row>" (QTB:CellX s "tx" 4) "</Row>") f)
  )
  (write-line "</Table>" f)
  (QTB:Options f foot nil nil)
  (write-line "</Worksheet>" f)
)

(defun QTB:Styles (f / fnt aL aR band b)
  (setq fnt "<Font ss:FontName=\"Gill Sans MT\" ss:Size=\"10\" ss:Color=\"#22221F\"/>")
  (setq aL "<Alignment ss:Horizontal=\"Left\" ss:Vertical=\"Center\"/>")
  (setq aR "<Alignment ss:Horizontal=\"Right\" ss:Vertical=\"Center\" ss:Indent=\"1\"/>")
  (write-line "<Styles>" f)
  (write-line
    (strcat "<Style ss:ID=\"Default\" ss:Name=\"Normal\">"
            "<Alignment ss:Vertical=\"Center\"/>" fnt "</Style>")
    f
  )
  (write-line
    (strcat "<Style ss:ID=\"hd\"><Alignment ss:Horizontal=\"Left\" ss:Vertical=\"Center\" ss:WrapText=\"1\"/>"
            "<Font ss:FontName=\"Gill Sans MT\" ss:Size=\"10\" ss:Color=\"#F6F1E7\" ss:Bold=\"1\"/>"
            "<Interior ss:Color=\"#22221F\" ss:Pattern=\"Solid\"/></Style>")
    f
  )
  (write-line
    (strcat "<Style ss:ID=\"hr\"><Alignment ss:Horizontal=\"Right\" ss:Vertical=\"Center\" ss:WrapText=\"1\" ss:Indent=\"1\"/>"
            "<Font ss:FontName=\"Gill Sans MT\" ss:Size=\"10\" ss:Color=\"#F6F1E7\" ss:Bold=\"1\"/>"
            "<Interior ss:Color=\"#22221F\" ss:Pattern=\"Solid\"/></Style>")
    f
  )
  (foreach b '("0" "1")
    (setq band
      (if (= b "1") "<Interior ss:Color=\"#F6F1E7\" ss:Pattern=\"Solid\"/>" "")
    )
    (write-line (strcat "<Style ss:ID=\"s" b "\">" aL fnt band "</Style>") f)
    (write-line
      (strcat "<Style ss:ID=\"i" b "\">" aR fnt band
              "<NumberFormat ss:Format=\"#,##0\"/></Style>")
      f
    )
    (write-line
      (strcat "<Style ss:ID=\"d" b "\">" aR fnt band
              "<NumberFormat ss:Format=\"#,##0.00\"/></Style>")
      f
    )
    (write-line (strcat "<Style ss:ID=\"g" b "\">" aR fnt band "</Style>") f)
  )
  (write-line
    (strcat "<Style ss:ID=\"ti\"><Alignment ss:Horizontal=\"Left\" ss:Vertical=\"Center\" ss:Indent=\"1\"/>"
            "<Font ss:FontName=\"Gill Sans MT\" ss:Size=\"20\" ss:Color=\"#22221F\"/></Style>")
    f
  )
  (write-line
    (strcat "<Style ss:ID=\"su\"><Alignment ss:Horizontal=\"Left\" ss:Vertical=\"Center\" ss:Indent=\"1\"/>"
            "<Font ss:FontName=\"Gill Sans MT\" ss:Size=\"11\" ss:Color=\"#2E563B\"/></Style>")
    f
  )
  (write-line
    (strcat "<Style ss:ID=\"se\"><Alignment ss:Horizontal=\"Left\" ss:Vertical=\"Center\"/>"
            "<Borders><Border ss:Position=\"Bottom\" ss:LineStyle=\"Continuous\" ss:Weight=\"1\" ss:Color=\"#2E563B\"/></Borders>"
            "<Font ss:FontName=\"Gill Sans MT\" ss:Size=\"12\" ss:Color=\"#2E563B\" ss:Bold=\"1\"/></Style>")
    f
  )
  (write-line
    (strcat "<Style ss:ID=\"ky\">" aL
            "<Font ss:FontName=\"Gill Sans MT\" ss:Size=\"10\" ss:Color=\"#22221F\" ss:Bold=\"1\"/></Style>")
    f
  )
  (write-line (strcat "<Style ss:ID=\"tx\">" aL fnt "</Style>") f)
  (write-line
    (strcat "<Style ss:ID=\"ni\">" aR fnt "<NumberFormat ss:Format=\"#,##0\"/></Style>")
    f
  )
  (write-line
    (strcat "<Style ss:ID=\"nd\">" aR fnt "<NumberFormat ss:Format=\"#,##0.00\"/></Style>")
    f
  )
  (write-line "</Styles>" f)
)

(defun QTB:WriteBook (f meta tabs totals notes foot title / tb)
  (write-line "<?xml version=\"1.0\" encoding=\"UTF-8\"?>" f)
  (write-line "<?mso-application progid=\"Excel.Sheet\"?>" f)
  (write-line
    (strcat "<Workbook xmlns=\"urn:schemas-microsoft-com:office:spreadsheet\""
            " xmlns:o=\"urn:schemas-microsoft-com:office:office\""
            " xmlns:x=\"urn:schemas-microsoft-com:office:excel\""
            " xmlns:ss=\"urn:schemas-microsoft-com:office:spreadsheet\""
            " xmlns:html=\"http://www.w3.org/TR/REC-html40\">")
    f
  )
  (write-line
    (strcat "<DocumentProperties xmlns=\"urn:schemas-microsoft-com:office:office\">"
            "<Title>" (QTB:Xml title) "</Title>"
            "</DocumentProperties>")
    f
  )
  (QTB:Styles f)
  (QTB:Readme f meta tabs totals notes foot)
  (foreach tb tabs
    (QTB:Sheet f (nth 0 tb) (nth 2 tb) (nth 3 tb) foot)
  )
  (write-line "</Workbook>" f)
  T
)

(defun QTB:ToXlsx (xmlpath xlsxpath / xl wbs wb r shut)
  (setq r nil wb nil wbs nil shut nil)
  (setq xl (vl-catch-all-apply 'vlax-create-object (list "Excel.Application")))
  (if (or (null xl) (vl-catch-all-error-p xl))
    nil
    (progn
      (setq r
        (vl-catch-all-apply
          (function
            (lambda ()
              (vlax-put-property xl 'DisplayAlerts :vlax-false)
              (setq wbs (vlax-get-property xl 'Workbooks))
              (setq wb (vlax-invoke-method wbs 'Open xmlpath))
              (vlax-invoke-method wb 'SaveAs xlsxpath 51)
              (vlax-invoke-method wb 'Close :vlax-false)
              (setq shut T)
              T
            )
          ) nil
        )
      )

      (if (and wb (not shut))
        (vl-catch-all-apply
          (function (lambda () (vlax-invoke-method wb 'Close :vlax-false))) nil
        )
      )
      (vl-catch-all-apply (function (lambda () (vlax-invoke-method xl 'Quit))) nil)
      (if wb (vl-catch-all-apply 'vlax-release-object (list wb)))
      (if wbs (vl-catch-all-apply 'vlax-release-object (list wbs)))
      (vl-catch-all-apply 'vlax-release-object (list xl))
      (if (vl-catch-all-error-p r) nil T)
    )
  )
)

(defun QTB:Run (ss scope pick ts / lays n i ent res r tb rec seq nerr stop msg
                rL rH rB rT rM rD rO rC cL cH cB cT cM cD cO cC
                rS cS cLay cTyp c lay tot rowsS rowsLay totals
                ext base xmlpath xlsxpath f wr okx tabs meta notes foot dwg)

  (setq lays (QTB:Layers))
  (setq n (sslength ss) i 0 seq 0 nerr 0 stop nil)
  (setq rL nil rH nil rB nil rT nil rM nil rD nil rO nil rC nil)

  (while (and (< i n) (not stop))
    (setq ent (ssname ss i))
    (setq res (vl-catch-all-apply 'QTB:Entity (list ent lays)))
    (if (vl-catch-all-error-p res)
      (progn
        (setq msg (strcase (vl-catch-all-error-message res)))

        (if (wcmatch msg "*CANCEL*,*BREAK*,*QUIT*")
          (setq stop T)
          (setq nerr (1+ nerr))
        )
      )
      (foreach r res
        (setq seq (1+ seq))
        (setq tb (car r))
        (setq rec (list (nth 1 r) seq (nth 2 r) (nth 3 r)))
        (cond
          ((= tb "L") (setq rL (cons rec rL)))
          ((= tb "H") (setq rH (cons rec rH)))
          ((= tb "B") (setq rB (cons rec rB)))
          ((= tb "T") (setq rT (cons rec rT)))
          ((= tb "M") (setq rM (cons rec rM)))
          ((= tb "D") (setq rD (cons rec rD)))
          ((= tb "C") (setq rC (cons rec rC)))
          (T (setq rO (cons rec rO)))
        )
      )
    )
    (setq i (1+ i))
    (if (= (rem i 2000) 0)
      (princ (strcat "\rQTYBASE: read " (itoa i) " of " (itoa n) " objects..."))
    )
  )

  (if stop
    (princ "\nQTYBASE: cancelled - no file written.")
    (progn
      (princ (strcat "\rQTYBASE: read " (itoa n) " objects. Grouping..."))

      (setq cL (QTB:Collapse rL) cH (QTB:Collapse rH) cB (QTB:Collapse rB)
            cT (QTB:Collapse rT) cM (QTB:Collapse rM) cD (QTB:Collapse rD)
            cO (QTB:Collapse rO) cC (QTB:Collapse rC))

      (setq rS nil)
      (foreach c cL
        (setq seq (1+ seq))
        (setq rS (cons (QTB:SumRec c (nth 1 (nth 2 c)) (nth 3 c) seq) rS))
      )
      (foreach c cH
        (setq seq (1+ seq))
        (setq rS
          (cons (QTB:SumRec c "HATCH" (list (nth 0 (nth 3 c)) 0.0 (nth 1 (nth 3 c))) seq) rS)
        )
      )
      (foreach c cB
        (setq seq (1+ seq))
        (setq rS (cons (QTB:SumRec c "BLOCK" (list (nth 0 (nth 3 c)) 0.0 0.0) seq) rS))
      )
      (foreach c cT
        (setq seq (1+ seq))
        (setq rS
          (cons (QTB:SumRec c (nth 1 (nth 2 c)) (list (nth 0 (nth 3 c)) 0.0 0.0) seq) rS)
        )
      )
      (foreach c cM
        (setq seq (1+ seq))
        (setq rS (cons (QTB:SumRec c "MLEADER" (list (nth 0 (nth 3 c)) 0.0 0.0) seq) rS))
      )
      (foreach c cD
        (setq seq (1+ seq))
        (setq rS (cons (QTB:SumRec c "DIMENSION" (list (nth 0 (nth 3 c)) 0.0 0.0) seq) rS))
      )
      (foreach c cO
        (setq seq (1+ seq))
        (setq rS
          (cons (QTB:SumRec c (nth 1 (nth 2 c)) (list (nth 0 (nth 3 c)) 0.0 0.0) seq) rS)
        )
      )
      (setq cS (QTB:Collapse rS))

      (setq cLay
        (QTB:Collapse
          (mapcar
            (function
              (lambda (c)
                (list (QTB:Key (list (strcase (nth 0 (nth 2 c))))) (nth 1 c)
                      (list (nth 0 (nth 2 c))) (nth 3 c))
              )
            )
            cS
          )
        )
      )
      (setq cTyp
        (QTB:Collapse
          (mapcar
            (function
              (lambda (c)
                (list (QTB:Key (list (nth 1 (nth 2 c)))) (nth 1 c)
                      (list (nth 1 (nth 2 c))) (nth 3 c))
              )
            )
            cS
          )
        )
      )

      (setq rowsS nil)
      (foreach c cS
        (setq lay (QTB:LayRec (nth 0 (nth 2 c)) lays))
        (setq rowsS
          (cons
            (list (nth 0 (nth 2 c)) (nth 1 (nth 2 c))
                  (nth 0 (nth 3 c)) (QTB:NZ (nth 1 (nth 3 c))) (QTB:NZ (nth 2 (nth 3 c)))
                  (nth 8 lay)
                  (if (and (= (nth 5 lay) "Yes") (= (nth 6 lay) "No")) "Yes" "No"))
            rowsS
          )
        )
      )
      (setq rowsS (reverse rowsS))

      (setq rowsLay nil)
      (foreach lay lays
        (setq tot (assoc (QTB:Key (list (nth 0 lay))) cLay))
        (setq tot (if tot (nth 3 tot) (list 0 0.0 0.0)))
        (setq rowsLay
          (cons
            (list (nth 1 lay) (nth 2 lay) (nth 3 lay) (nth 4 lay) (nth 5 lay)
                  (nth 6 lay) (nth 7 lay) (nth 8 lay) (nth 9 lay)
                  (nth 0 tot) (QTB:NZ (nth 1 tot)) (QTB:NZ (nth 2 tot)))
            rowsLay
          )
        )
      )
      (setq rowsLay
        (vl-sort rowsLay
          (function (lambda (a b) (< (strcase (car a)) (strcase (car b)))))
        )
      )

      (setq totals
        (mapcar
          (function
            (lambda (c)
              (list (nth 0 (nth 2 c)) (nth 0 (nth 3 c)) (nth 1 (nth 3 c)) (nth 2 (nth 3 c)))
            )
          )
          cTyp
        )
      )

      (setq tabs
        (list
          (list "SUMMARY" "Layer x object type: count, length, area"
                '(("LAYER" 220 "S") ("OBJECT TYPE" 105 "S") ("COUNT" 70 "I")
                  ("LENGTH" 100 "D") ("AREA" 100 "D") ("LAYER PLOTS" 85 "S")
                  ("LAYER VISIBLE" 90 "S"))
                rowsS)
          (list "LAYERS" "Every layer in the drawing: states and totals"
                '(("LAYER" 220 "S") ("COLOR" 75 "G") ("LINETYPE" 110 "S")
                  ("LINEWEIGHT" 80 "S") ("ON" 45 "S") ("FROZEN" 55 "S")
                  ("LOCKED" 55 "S") ("PLOTS" 50 "S") ("XREF LAYER" 75 "S")
                  ("OBJECTS" 70 "I") ("LENGTH" 100 "D") ("AREA" 100 "D"))
                rowsLay)
          (list "LINEWORK" "Lines, arcs, circles, polylines, splines, ellipses"
                '(("LAYER" 220 "S") ("OBJECT TYPE" 105 "S") ("LINETYPE" 110 "S")
                  ("WIDTH" 65 "G") ("CLOSED" 60 "S") ("COUNT" 65 "I")
                  ("LENGTH" 100 "D") ("CLOSED AREA" 100 "D"))
                (mapcar 'QTB:RowL cL))
          (list "HATCHES" "Hatch area by layer, pattern and fill"
                '(("LAYER" 220 "S") ("PATTERN" 120 "S") ("FILL" 65 "S")
                  ("COUNT" 65 "I") ("AREA" 100 "D") ("AREA ERRORS" 85 "I"))
                (mapcar 'QTB:RowH cH))
          (list "BLOCKS" "Block counts by layer, name, state and attributes"
                '(("LAYER" 190 "S") ("BLOCK NAME" 170 "S") ("KIND" 65 "S")
                  ("VISIBILITY STATE" 190 "S") ("LENGTH/DISTANCE" 110 "G")
                  ("OTHER STATES" 150 "S") ("ATTRIBUTES" 220 "S") ("COUNT" 65 "I"))
                (mapcar 'QTB:RowB cB))
          (list "TEXT" "Text and mtext by layer, content and height"
                '(("LAYER" 190 "S") ("TYPE" 60 "S") ("CONTENT" 380 "S")
                  ("HEIGHT" 65 "G") ("CHARS EACH" 80 "I") ("COUNT" 65 "I")
                  ("CHARS TOTAL" 85 "I"))
                (mapcar 'QTB:RowT cT))
          (list "MLEADERS" "Multileaders by layer and content"
                '(("LAYER" 190 "S") ("CONTENT TYPE" 95 "S") ("CONTENT" 320 "S")
                  ("ATTRIBUTES" 200 "S") ("COUNT" 65 "I") ("LEADER LINES" 90 "I"))
                (mapcar 'QTB:RowM cM))
          (list "DIMENSIONS" "Dimensions by layer, type, measurement and override"
                '(("LAYER" 190 "S") ("TYPE" 110 "S") ("MEASUREMENT" 100 "G")
                  ("OVERRIDE TEXT" 260 "S") ("COUNT" 65 "I"))
                (mapcar 'QTB:RowD cD))
          (list "CONTENT" "Each text string or block name, counted across types"
                '(("CONTENT" 380 "S") ("BLOCK" 65 "I") ("TEXT" 65 "I")
                  ("MTEXT" 65 "I") ("MLEADER" 75 "I") ("TOTAL" 65 "I"))
                (mapcar 'QTB:RowC cC))
        )
      )

      (setq dwg (getvar "DWGNAME"))
      (setq meta
        (list
          (cons "Drawing" dwg)
          (cons "Folder" (getvar "DWGPREFIX"))
          (cons "Exported" (menucmd "M=$(edtime,$(getvar,date),YYYY-MO-DD HH:MM)"))
          (cons "Scope" scope)
          (cons "Objects read"
                (strcat (itoa n)
                        (if (> nerr 0)
                          (strcat " (" (itoa nerr) " not readable, not counted)")
                          "")))
          (cons "Layers in drawing" (itoa (length lays)))
          (cons "Drawing units" (QTB:Units))
          (cons "Tool" "QTYBASE")
        )
      )
      (setq notes
        (list
          "Lengths and areas are in drawing units, as drawn. No dash or skip-pattern reduction is applied."
          "Areas are hatch areas (HATCHES) and the enclosed area of closed linework (LINEWORK)."
          "Blocks are counted as inserted. Contents of nested blocks and xrefs are not expanded."
          "Layers that are off, frozen or non-plotting are included. Filter on the LAYER PLOTS / LAYER VISIBLE columns."
          "Rows with the same layer, type and properties are merged. Nothing is assigned to a bid item."
          "Angular dimension measurements are in degrees. Other measurements are in drawing units."
        )
      )
      (setq foot
        (QTB:Xml
          (strcat "&L&\"Gill Sans MT,Regular\"&8QTYBASE  |  " (QTB:Amp2 dwg)
                  "&R&\"Gill Sans MT,Regular\"&8Page &P of &N")
        )
      )

      (setq ext (vl-filename-extension pick))
      (setq base (if ext (substr pick 1 (- (strlen pick) (strlen ext))) pick))
      (setq xlsxpath (strcat base ".xlsx"))
      (setq xmlpath (strcat base ".xml"))
      (if (findfile xmlpath) (setq xmlpath (strcat base "-" ts ".xml")))

      (setq f (open xmlpath "w"))
      (if (null f)
        (princ (strcat "\nQTYBASE: could not write to " xmlpath))
        (progn
          (setq wr
            (vl-catch-all-apply 'QTB:WriteBook
              (list f meta tabs totals notes foot
                    (strcat "Drawing Quantity Base - " dwg))
            )
          )
          (close f)
          (if (vl-catch-all-error-p wr)
            (princ (strcat "\nQTYBASE: write failed - " (vl-catch-all-error-message wr)))
            (progn
              (princ "\rQTYBASE: saving workbook...                              ")
              (setq okx (QTB:ToXlsx xmlpath xlsxpath))
              (if okx (vl-file-delete xmlpath))
              (princ (strcat "\n\nQTYBASE - " scope ", " (itoa n) " objects, "
                             (itoa (length lays)) " layers"))
              (foreach tb tabs
                (princ (strcat "\n  " (nth 0 tb) ": " (itoa (length (nth 3 tb))) " rows"))
              )
              (if (> nerr 0)
                (princ (strcat "\n  Not readable, not counted: " (itoa nerr) " object(s)."))
              )
              (if okx
                (princ (strcat "\nWorkbook: " xlsxpath))
                (progn
                  (princ (strcat "\nWorkbook: " xmlpath))
                  (princ "\n  Excel did not convert it to .xlsx; the .xml opens in Excel with the same tabs and formatting.")
                )
              )
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun c:QTYBASE ( / pre dflt kw ss scope ts dname pick)

  (setq pre (ssget "_I"))
  (setq dflt (if pre "Select" "All"))
  (initget "All Select")
  (setq kw (getkword (strcat "\nQTYBASE scope [All/Select] <" dflt ">: ")))
  (if (null kw) (setq kw dflt))
  (if (= kw "Select")
    (progn
      (setq scope "Selection")
      (if pre
        (progn
          (setq ss pre)
          (princ (strcat "\nUsing " (itoa (sslength ss)) " preselected objects."))
        )
        (progn
          (princ "\nSelect objects for the quantity base: ")
          (setq ss (ssget))
        )
      )
    )
    (progn
      (setq scope "All model space")
      (setq ss (ssget "_X" (list (cons 410 "Model"))))
    )
  )
  (if (null ss)
    (princ "\nQTYBASE: nothing to read.")
    (progn

      (setq ts (menucmd "M=$(edtime,$(getvar,date),YYYYMODD-HHMMSS)"))
      (setq dname
        (strcat (getvar "DWGPREFIX") (vl-filename-base (getvar "DWGNAME"))
                "-QTYBASE-" ts)
      )
      (setq pick (getfiled "QTYBASE - save the quantity base workbook" dname "xlsx" 1))
      (if (null pick)
        (princ "\nQTYBASE: cancelled - no file written.")
        (QTB:Run ss scope pick ts)
      )
    )
  )
  (princ)
)

(defun c:XRLCFG () (c:XRLCONFIG))
(defun c:XREFRESET () (c:XRESETLAYERS))
(defun c:CWCS () (c:CWORLD))
(defun c:ELA () (c:EXPLAYALL))
(defun c:RELOADLISP () (c:LISPY))

(defun c:EASYWORKFLOW ( / cmds aliases kw n hit)
  (setq cmds '("XRL" "XRLA" "XRLCONFIG" "XRESETLAYERS" "CPLAN" "CWORLD" "BOXVIEW" "VPL" "VPU" "VPLA" "VPUA" "VP2NV" "PSCTB" "EXPLAYALL" "DSTTREE" "D2B" "D2F" "D2BCFG" "IMGD2B" "QTYBASE" "LISPY" "LISPYCFG"))
  (setq aliases '(("XRLCFG" . "XRLCONFIG") ("XREFRESET" . "XRESETLAYERS") ("CWCS" . "CWORLD") ("ELA" . "EXPLAYALL") ("RELOADLISP" . "LISPY")))
  (princ "\n==================================================================")
  (princ "\n EASYWORKFLOW  |  WORKFLOW TOOLS")
  (princ "\n==================================================================")
  (princ "\n XREFS")
  (princ "\n    1  XRL ........... Reload xrefs")
  (princ "\n    2  XRLA .......... Reload all xrefs, no prompt")
  (princ "\n    3  XRLCONFIG ..... Xref reload settings")
  (princ "\n    4  XRESETLAYERS .. Reload xrefs with their own layer settings")
  (princ "\n VIEW AND UCS")
  (princ "\n    5  CPLAN ......... UCS by two points, plan view")
  (princ "\n    6  CWORLD ........ World UCS, plan view")
  (princ "\n    7  BOXVIEW ....... Named view from a rectangle")
  (princ "\n VIEWPORTS AND SHEETS")
  (princ "\n    8  VPL ........... Lock a viewport")
  (princ "\n    9  VPU ........... Unlock a viewport")
  (princ "\n   10  VPLA .......... Lock all viewports")
  (princ "\n   11  VPUA .......... Unlock all viewports")
  (princ "\n   12  VP2NV ......... Viewports to named views")
  (princ "\n   13  PSCTB ......... Assign a plot style to every layout")
  (princ "\n   14  EXPLAYALL ..... Export every layout to its own DWG")
  (princ "\n   15  DSTTREE ....... Sheet set file tree")
  (princ "\n DRAW ORDER")
  (princ "\n   16  D2B ........... Send to back by type")
  (princ "\n   17  D2F ........... Bring to front by type")
  (princ "\n   18  D2BCFG ........ D2B and D2F filter")
  (princ "\n   19  IMGD2B ........ Images and underlays to back")
  (princ "\n QUANTITIES")
  (princ "\n   20  QTYBASE ....... Quantity workbook from the drawing")
  (princ "\n LISP")
  (princ "\n   21  LISPY ......... Reload recently saved .lsp files")
  (princ "\n   22  LISPYCFG ...... LISPY settings")
  (princ "\n------------------------------------------------------------------")
  (setq kw (strcase (vl-string-trim " " (getstring "\nNumber or command name <exit>: "))))
  (cond
    ((= kw "") (setq hit nil))
    ((and (= kw (itoa (setq n (atoi kw)))) (> n 0) (<= n (length cmds)))
     (setq hit (nth (1- n) cmds)))
    ((member kw cmds) (setq hit kw))
    ((assoc kw aliases) (setq hit (cdr (assoc kw aliases))))
    (T (princ (strcat "\n" kw " is not on the EASYWORKFLOW menu.")))
  )
  (if hit
    (progn
      (princ (strcat "\n" hit))
      (eval (list (read (strcat "C:" hit))))
    )
  )
  (princ)
)

(defun c:EASYWF () (c:EASYWORKFLOW))

(princ "\nEASYWORKFLOW loaded. Type EASYWORKFLOW for the menu.")
(princ)
