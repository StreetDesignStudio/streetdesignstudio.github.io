;;; EASYLAYER.lsp
;;;
;;; Rename, freeze and thaw layers by wildcard or selection, freeze
;;; and thaw in viewports, isolate layers, uppercase names, and clean
;;; up duplicate and working layers.
;;;
;;; COMMANDS (aliases in brackets)
;;;   RENAME
;;;     FLAYRENAME [FLRN, LAYRN] - Rename layers by find and replace
;;;     LCAPS [LAYCAP] - Uppercase every layer name
;;;   FREEZE AND THAW
;;;     FLAYFREEZE [FLFRZ] - Freeze layers
;;;     FLAYTHAW [FLTHW] - Thaw layers
;;;     VPLAYFRZ [VPLAYFREEZE] - Freeze in all viewports
;;;     VPLAYTHW [VPLAYTHAW] - Thaw in all viewports
;;;     VPLAYTHAWALL [VPLTA] - Thaw every layer in all viewports
;;;     NOPLOTLAYFRZ [NPLF] - Freeze and no-plot working layers
;;;   ISOLATE
;;;     ISOSEL - Isolate layers of selected objects
;;;     UNISOSEL - Undo the last isolate
;;;   CLEAN UP
;;;     LAYCLN [LAYCLEAN] - Consolidate layers
;;;     LAYCFG - Layer pattern settings
;;;
;;; Type EASYLAYER (or EASYLYR) for a numbered menu of every command.
;;; Load with APPLOAD, or add this file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun EL:alllayers (inc-xref / tbl nm lst)
  (setq lst nil)
  (setq tbl (tblnext "LAYER" T))
  (while tbl
    (setq nm (cdr (assoc 2 tbl)))
    (if (or inc-xref (not (vl-string-search "|" nm)))
      (setq lst (cons nm lst))
    )
    (setq tbl (tblnext "LAYER"))
  )
  (vl-sort lst '(lambda (a b) (< (strcase a) (strcase b))))
)

(defun EL:pickdialog (label inc-xref / dclfile dclid alllayers dcl_id result
                               sellist idxstr idxlist i n picked nm)

  (setq alllayers (EL:alllayers inc-xref))

  (if (not alllayers)
    (progn (princ "\nNO LAYERS FOUND.") nil)

    (progn
      (setq dclfile (strcat (getvar "TEMPPREFIX") "el_pick.dcl"))
      (setq dclid (open dclfile "w"))
      (write-line "el_pick : dialog {" dclid)
      (write-line (strcat "  label = \"" label "\";") dclid)
      (write-line "  : list_box {" dclid)
      (write-line "    key = \"lyrlist\";" dclid)
      (write-line "    label = \"Layers (multi-select):\";" dclid)
      (write-line "    multiple_select = true;" dclid)
      (write-line "    width = 50;" dclid)
      (write-line "    height = 18;" dclid)
      (write-line "    fixed_width = true;" dclid)
      (write-line "    fixed_height = true;" dclid)
      (write-line "  }" dclid)
      (write-line "  spacer;" dclid)
      (write-line "  ok_cancel;" dclid)
      (write-line "}" dclid)
      (close dclid)

      (setq dcl_id (load_dialog dclfile))
      (if (not (new_dialog "el_pick" dcl_id))
        (progn
          (unload_dialog dcl_id)
          (vl-file-delete dclfile)
          (princ "\nDIALOG FAILED TO LOAD.")
          nil
        )
        (progn
          (start_list "lyrlist")
          (foreach nm alllayers (add_list nm))
          (end_list)

          (setq picked nil)
          (action_tile "accept"
            "(progn (setq picked (get_tile \"lyrlist\")) (done_dialog 1))"
          )
          (action_tile "cancel" "(done_dialog 0)")

          (setq result (start_dialog))
          (unload_dialog dcl_id)
          (vl-file-delete dclfile)

          (if (or (= result 0) (not picked) (= picked ""))
            nil
            (progn
              (setq idxlist nil)
              (setq idxstr picked)
              (while (> (strlen idxstr) 0)
                (setq i (vl-string-search " " idxstr))
                (if i
                  (progn
                    (setq idxlist (cons (atoi (substr idxstr 1 i)) idxlist))
                    (setq idxstr (substr idxstr (+ i 2)))
                  )
                  (progn
                    (setq idxlist (cons (atoi idxstr) idxlist))
                    (setq idxstr "")
                  )
                )
              )
              (setq sellist nil)
              (foreach n idxlist
                (setq sellist (cons (nth n alllayers) sellist))
              )
              sellist
            )
          )
        )
      )
    )
  )
)

(defun EL:getlayers (label inc-xref / mode)
  (initget "Wildcard Select")
  (setq mode (getkword (strcat "\n" label " BY [Wildcard/Select] <Wildcard>: ")))
  (if (not mode) (setq mode "Wildcard"))
  (if (= mode "Wildcard")
    (EL:wildcardpick inc-xref)
    (EL:pickdialog
      (strcat label " - Select Layers" (if inc-xref " (incl. xref)" ""))
      inc-xref
    )
  )
)

(defun EL:wildcardpick (inc-xref / raw parts boundedparts p all matched ly)
  (setq raw (getstring T "\nENTER LAYER WILDCARD PATTERN(S), COMMA-SEPARATED: "))
  (if (= raw "")
    nil
    (progn
      (setq parts (EL:splitcsv raw))
      (setq boundedparts nil)
      (foreach p parts
        (setq p (EL:trim p))
        (if (/= p "")
          (setq boundedparts (cons (EL:boundstar p) boundedparts))
        )
      )
      (if (not boundedparts)
        (progn (princ "\nNO PATTERN ENTERED.") nil)
        (progn
          (setq all (EL:alllayers inc-xref))
          (setq matched nil)
          (foreach ly all
            (if (EL:matchesany ly boundedparts)
              (setq matched (cons ly matched))
            )
          )
          (if (not matched)
            (progn (princ (strcat "\nNO LAYERS MATCH \"" raw "\".")) nil)
            matched
          )
        )
      )
    )
  )
)

(defun EL:boundstar (p)
  (if (vl-string-search "*" p) p (strcat "*" p "*"))
)

(defun EL:matchesany (ly patterns / p found)
  (setq found nil)
  (foreach p patterns
    (if (and (not found) (wcmatch (strcase ly) (strcase p)))
      (setq found T)
    )
  )
  found
)

(defun EL:splitcsv (s / lst part i ch)
  (setq lst nil)
  (setq part "")
  (setq i 1)
  (while (<= i (strlen s))
    (setq ch (substr s i 1))
    (if (= ch ",")
      (progn
        (setq lst (cons part lst))
        (setq part "")
      )
      (setq part (strcat part ch))
    )
    (setq i (1+ i))
  )
  (setq lst (cons part lst))
  (reverse lst)
)

(defun EL:trim (s / i j)
  (setq i 1)
  (while (and (<= i (strlen s)) (= (substr s i 1) " "))
    (setq i (1+ i))
  )
  (setq j (strlen s))
  (while (and (>= j i) (= (substr s j 1) " "))
    (setq j (1- j))
  )
  (if (> i j) "" (substr s i (1+ (- j i))))
)

(defun EL:frozenp (ly / tbl)
  (setq tbl (tblsearch "LAYER" ly))
  (if tbl (= 1 (logand 1 (cdr (assoc 70 tbl)))) nil)
)

(defun EL:joincsv (lst / s ly)
  (setq s "")
  (foreach ly lst
    (setq s (if (= s "") ly (strcat s "," ly)))
  )
  s
)

(defun EL:pad (s n / d)
  (setq d (- n (strlen s)))
  (if (< d 1) (setq d 1))
  (strcat s (EL:spaces d))
)

(defun EL:spaces (n / s)
  (setq s "")
  (repeat n (setq s (strcat s " ")))
  s
)

(defun EL:cmd-FLAYRENAME ( / mode match_raw match_scan repl lst pairs n old new cnt
                         ss scopelst i ent edata elyr item)

  (princ "\n[FLAYRENAME -- LAYER RENAME]")

  (setq ss (ssget "_I"))
  (sssetfirst nil nil)

  (if ss
    (progn
      (setq scopelst nil)
      (setq i 0)
      (repeat (sslength ss)
        (setq ent (ssname ss i))
        (setq edata (entget ent))
        (setq elyr (cdr (assoc 8 edata)))
        (if (not (member elyr scopelst))
          (setq scopelst (cons elyr scopelst))
        )
        (setq i (1+ i))
      )
      (setq scopelst (vl-sort scopelst '(lambda (a b) (< (strcase a) (strcase b)))))
    )
    (progn
      (setq scopelst (EL:pickdialog "FLAYRENAME - Select Layers" nil))
      (if (not scopelst)
        (progn (princ "\nNO LAYERS SELECTED.") (exit))
      )
    )
  )

  (princ (strcat "\n\n" (itoa (length scopelst)) " LAYER(S) SELECTED:"))
  (foreach item scopelst (princ (strcat "\n  " item)))

  (initget "Find Remove")
  (setq mode (getkword "\n\nMODE - [Find/Remove] <Find>: "))
  (if (not mode) (setq mode "Find"))

  (setq match_raw (getstring T "\nFIND: "))
  (if (= match_raw "") (progn (princ "\nNO TEXT ENTERED.") (exit)))
  (setq match_scan (EL:boundstar match_raw))

  (if (= mode "Remove")
    (setq repl "")
    (setq repl (getstring T "\nREPLACE WITH: "))
  )

  (setq lst nil)
  (foreach old scopelst
    (if (wcmatch (strcase old) (strcase match_scan))
      (setq lst (cons old lst))
    )
  )
  (setq lst (vl-sort lst '(lambda (a b) (< (strcase a) (strcase b)))))

  (if (not lst)
    (progn (princ (strcat "\nNO SELECTED LAYERS MATCH \"" match_scan "\".")) (exit))
  )

  (setq pairs nil)
  (foreach old lst
    (setq pairs (cons (cons old (FLRN:wildrepl old match_raw repl)) pairs))
  )
  (setq pairs (vl-sort pairs '(lambda (a b) (< (strcase (car a)) (strcase (car b))))))

  (princ (strcat "\n\nFIND:    " match_raw
    (if (= (strcase match_raw) (strcase match_scan))
      ""
      (strcat "  (matched as " match_scan ")")
    )
  ))
  (princ (strcat "\nREPLACE: " (if (= repl "") "(none -- remove)" repl)))
  (princ (strcat "\n\n" (itoa (length pairs)) " LAYER(S) TO RENAME:\n"))
  (princ "\n  CURRENT NAME                    ->  NEW NAME")
  (princ   "\n  -------------------------------------------------------------")

  (foreach p pairs
    (setq old (car p))
    (setq new (cdr p))
    (cond
      ((not new)
        (princ (strcat "\n  " (EL:pad old 32) "->  [SKIP: PATTERN MISMATCH]"))
      )
      ((= new "")
        (princ (strcat "\n  " (EL:pad old 32) "->  [SKIP: RESULT IS EMPTY NAME]"))
      )
      ((= new old)
        (princ (strcat "\n  " (EL:pad old 32) "->  [SKIP: NO CHANGE]"))
      )
      ((tblsearch "LAYER" new)
        (princ (strcat "\n  " (EL:pad old 32) "->  " new "  [SKIP: TARGET EXISTS]"))
      )
      (T
        (princ (strcat "\n  " (EL:pad old 32) "->  " new))
      )
    )
  )

  (initget "Yes No")
  (setq n (getkword "\n\nRENAME LISTED LAYERS? [Yes/No] <Yes>: "))
  (if (= n "No") (progn (princ "\nCANCELLED.") (exit)))

  (setq cnt 0)
  (foreach p pairs
    (setq old (car p))
    (setq new (cdr p))
    (cond
      ((not new))
      ((= new ""))
      ((= new old))
      ((tblsearch "LAYER" new))
      (T
        (command "._-RENAME" "_LA" old new)
        (setq cnt (1+ cnt))
      )
    )
  )

  (princ (strcat "\n" (itoa cnt) " LAYER(S) RENAMED, " (itoa (- (length pairs) cnt)) " SKIPPED."))
  (princ)
)

(defun c:FLAYRENAME () (EL:guard 'EL:cmd-FLAYRENAME))

(defun FLRN:literal-replace-all (name pattern repl / plen out remaining uppat upname pos)
  (setq plen (strlen pattern))
  (if (= plen 0)
    name
    (progn
      (setq out "")
      (setq remaining name)
      (setq uppat (strcase pattern))
      (setq upname (strcase remaining))
      (setq pos (vl-string-search uppat upname))
      (while pos
        (setq out (strcat out (substr remaining 1 pos) repl))
        (setq remaining (substr remaining (+ pos plen 1)))
        (setq upname (strcase remaining))
        (setq pos (vl-string-search uppat upname))
      )
      (strcat out remaining)
    )
  )
)

(defun FLRN:wildrepl (name pattern repl / pre suf star_i p1 p2 mid rstar)

  (if (not (vl-string-search "*" pattern))
    (FLRN:literal-replace-all name pattern repl)

    (progn
      (setq star_i (vl-string-search "*" pattern))

      (cond

        ((= star_i 0)
          (setq suf (substr pattern 2))
          (setq p1 (- (strlen name) (strlen suf) -1))
          (if (and (>= (strlen name) (strlen suf))
                   (= (strcase (substr name p1)) (strcase suf))
              )
            (strcat (substr name 1 (1- p1)) repl)
            nil
          )
        )

        ((= star_i (1- (strlen pattern)))
          (setq pre (substr pattern 1 star_i))
          (if (and (>= (strlen name) (strlen pre))
                   (= (strcase (substr name 1 (strlen pre))) (strcase pre))
              )
            (strcat repl (substr name (1+ (strlen pre))))
            nil
          )
        )

        (T
          (setq pre (substr pattern 1 star_i))
          (setq suf (substr pattern (+ star_i 2)))
          (setq p1 (1+ (strlen pre)))
          (setq p2 (- (strlen name) (strlen suf)))
          (if (and (>= p2 p1)
                   (= (strcase (substr name 1 (1- p1))) (strcase pre))
                   (= (strcase (substr name (1+ p2))) (strcase suf))
              )
            (progn
              (setq mid (substr name p1 (- p2 p1 -1)))
              (setq rstar (vl-string-search "*" repl))
              (if rstar
                (strcat (substr repl 1 rstar) mid (substr repl (+ rstar 2)))
                (strcat repl mid)
              )
            )
            nil
          )
        )
      )
    )
  )
)

(defun EL:cmd-FLAYFREEZE ( / lst clyr freezelist skiplist ly)

  (princ "\n[FLAYFREEZE -- FREEZE LAYERS]")

  (setq lst (EL:getlayers "FREEZE LAYERS" T))
  (if (not lst)
    (progn (princ "\nNO LAYERS SELECTED.") (exit))
  )
  (setq lst (vl-sort lst '(lambda (a b) (< (strcase a) (strcase b)))))

  (setq clyr (getvar "CLAYER"))
  (setq freezelist nil)
  (setq skiplist nil)
  (foreach ly lst
    (cond
      ((= (strcase ly) (strcase clyr))
        (setq skiplist (cons (cons ly "CURRENT LAYER") skiplist))
      )
      ((EL:frozenp ly)
        (setq skiplist (cons (cons ly "ALREADY FROZEN") skiplist))
      )
      (T
        (setq freezelist (cons ly freezelist))
      )
    )
  )
  (setq freezelist (reverse freezelist))
  (setq skiplist (reverse skiplist))

  (if (not freezelist)
    (progn (princ "\n\nNO LAYERS TO FREEZE.") (exit))
  )

  (command "._-LAYER" "_F" (EL:joincsv freezelist) "")

  (princ (strcat "\n\n" (itoa (length freezelist)) " LAYER(S) FROZEN:"))
  (foreach ly freezelist (princ (strcat "\n  " ly)))
  (if skiplist
    (progn
      (princ (strcat "\n\n" (itoa (length skiplist)) " LAYER(S) SKIPPED:"))
      (foreach p skiplist
        (princ (strcat "\n  " (EL:pad (car p) 32) "[" (cdr p) "]"))
      )
    )
  )
  (princ)
)

(defun c:FLAYFREEZE () (EL:guard 'EL:cmd-FLAYFREEZE))

(defun EL:cmd-FLAYTHAW ( / lst thawlist skiplist ly)

  (princ "\n[FLAYTHAW -- THAW LAYERS]")

  (setq lst (EL:getlayers "THAW LAYERS" T))
  (if (not lst)
    (progn (princ "\nNO LAYERS SELECTED.") (exit))
  )
  (setq lst (vl-sort lst '(lambda (a b) (< (strcase a) (strcase b)))))

  (setq thawlist nil)
  (setq skiplist nil)
  (foreach ly lst
    (if (EL:frozenp ly)
      (setq thawlist (cons ly thawlist))
      (setq skiplist (cons (cons ly "NOT FROZEN") skiplist))
    )
  )
  (setq thawlist (reverse thawlist))
  (setq skiplist (reverse skiplist))

  (if (not thawlist)
    (progn (princ "\n\nNO LAYERS TO THAW.") (exit))
  )

  (command "._-LAYER" "_T" (EL:joincsv thawlist) "")

  (princ (strcat "\n\n" (itoa (length thawlist)) " LAYER(S) THAWED:"))
  (foreach ly thawlist (princ (strcat "\n  " ly)))
  (if skiplist
    (progn
      (princ (strcat "\n\n" (itoa (length skiplist)) " LAYER(S) SKIPPED:"))
      (foreach p skiplist
        (princ (strcat "\n  " (EL:pad (car p) 32) "[" (cdr p) "]"))
      )
    )
  )
  (princ)
)

(defun c:FLAYTHAW () (EL:guard 'EL:cmd-FLAYTHAW))

(defun EL:cmd-VPLAYFRZ ( / lst clyr freezelist skiplist ly)

  (princ "\n[VPLAYFRZ -- FREEZE LAYERS IN ALL VIEWPORTS]")

  (if (= (getvar "TILEMODE") 1)
    (progn
      (princ "\nNOT IN A LAYOUT -- VPLAYFRZ REQUIRES AN ACTIVE LAYOUT TAB.")
      (exit)
    )
  )

  (setq lst (EL:getlayers "FREEZE LAYERS (ALL VIEWPORTS)" T))
  (if (not lst)
    (progn (princ "\nNO LAYERS SELECTED.") (exit))
  )
  (setq lst (vl-sort lst '(lambda (a b) (< (strcase a) (strcase b)))))

  (setq clyr (getvar "CLAYER"))
  (setq freezelist nil)
  (setq skiplist nil)
  (foreach ly lst
    (if (= (strcase ly) (strcase clyr))
      (setq skiplist (cons (cons ly "CURRENT LAYER") skiplist))
      (setq freezelist (cons ly freezelist))
    )
  )
  (setq freezelist (reverse freezelist))
  (setq skiplist (reverse skiplist))

  (if (not freezelist)
    (progn (princ "\n\nNO LAYERS TO FREEZE.") (exit))
  )

  (command "._-VPLAYER" "_F" (EL:joincsv freezelist) "_A" "")

  (princ (strcat "\n\n" (itoa (length freezelist)) " LAYER(S) FROZEN IN ALL VIEWPORTS (CURRENT LAYOUT):"))
  (foreach ly freezelist (princ (strcat "\n  " ly)))
  (if skiplist
    (progn
      (princ (strcat "\n\n" (itoa (length skiplist)) " LAYER(S) SKIPPED:"))
      (foreach p skiplist
        (princ (strcat "\n  " (EL:pad (car p) 32) "[" (cdr p) "]"))
      )
    )
  )
  (princ)
)

(defun c:VPLAYFRZ () (EL:guard 'EL:cmd-VPLAYFRZ))

(defun EL:cmd-VPLAYTHW ( / lst ly)

  (princ "\n[VPLAYTHW -- THAW LAYERS IN ALL VIEWPORTS]")

  (if (= (getvar "TILEMODE") 1)
    (progn
      (princ "\nNOT IN A LAYOUT -- VPLAYTHW REQUIRES AN ACTIVE LAYOUT TAB.")
      (exit)
    )
  )

  (setq lst (EL:getlayers "THAW LAYERS (ALL VIEWPORTS)" T))
  (if (not lst)
    (progn (princ "\nNO LAYERS SELECTED.") (exit))
  )
  (setq lst (vl-sort lst '(lambda (a b) (< (strcase a) (strcase b)))))

  (command "._-VPLAYER" "_T" (EL:joincsv lst) "_A" "")

  (princ (strcat "\n\n" (itoa (length lst)) " LAYER(S) THAWED IN ALL VIEWPORTS (CURRENT LAYOUT):"))
  (foreach ly lst (princ (strcat "\n  " ly)))
  (princ)
)

(defun c:VPLAYTHW () (EL:guard 'EL:cmd-VPLAYTHW))

(defun EL:cmd-VPLAYTHAWALL ()

  (princ "\n[VPLAYTHAWALL -- THAW EVERY LAYER IN ALL VIEWPORTS]")

  (if (= (getvar "TILEMODE") 1)
    (progn
      (princ "\nNOT IN A LAYOUT -- VPLAYTHAWALL REQUIRES AN ACTIVE LAYOUT TAB.")
      (exit)
    )
  )

  (command "._-VPLAYER" "_T" "*" "_A" "")

  (princ "\nEVERY LAYER THAWED IN ALL VIEWPORTS (CURRENT LAYOUT).")
  (princ)
)

(defun c:VPLAYTHAWALL () (EL:guard 'EL:cmd-VPLAYTHAWALL))

(defun NPLF:getnoplot (doc lname / lyr res val)
  (setq val nil)
  (setq res
    (vl-catch-all-apply
      '(lambda ()
         (setq lyr (vla-Item (vla-get-Layers doc) lname))
         (setq val (= (vla-get-Plottable lyr) :vlax-false))
       )
    )
  )
  (if (vl-catch-all-error-p res) nil val)
)

(defun NPLF:setnoplot (doc lname / lyr res)
  (setq res
    (vl-catch-all-apply
      '(lambda ()
         (setq lyr (vla-Item (vla-get-Layers doc) lname))
         (vla-put-Plottable lyr :vlax-false)
       )
    )
  )
  (if (vl-catch-all-error-p res)
    (princ (strcat "\n  ERROR setting NOPLOT on layer: " lname))
  )
)

(defun EL:cmd-NOPLOTLAYFRZ ( / doc all clyr freezepatterns freezelist noplotonlylist
                           skiplist noplotlist newlynoplot ly)

  (princ (strcat "\n[NOPLOTLAYFRZ -- FREEZE+NOPLOT: " (EL:cfg-text (EL:cfg-freeze)) "  |  NOPLOT ONLY: " (EL:cfg-text (EL:cfg-noplotonly)) "]"))

  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq all (EL:alllayers T))
  (setq clyr (getvar "CLAYER"))
  (setq freezepatterns (EL:std-global-freeze-patterns))

  (setq freezelist nil)
  (setq noplotonlylist nil)
  (setq skiplist nil)

  (foreach ly all
    (cond
      ((EL:matchesany ly (EL:cfg-noplotonly))
        (setq noplotonlylist (cons (cons ly "NOPLOT ONLY") noplotonlylist))
      )
      ((EL:matchesany ly freezepatterns)
        (cond
          ((= (strcase ly) (strcase clyr))
            (setq skiplist (cons (cons ly "CURRENT LAYER") skiplist))
          )
          ((EL:frozenp ly)
            (setq skiplist (cons (cons ly "ALREADY FROZEN") skiplist))
          )
          (T
            (setq freezelist (cons ly freezelist))
          )
        )
      )
    )
  )
  (setq freezelist (vl-sort freezelist '(lambda (a b) (< (strcase a) (strcase b)))))
  (setq noplotonlylist (vl-sort noplotonlylist '(lambda (a b) (< (strcase (car a)) (strcase (car b))))))
  (setq skiplist (reverse skiplist))

  (if (and (not freezelist) (not noplotonlylist) (not skiplist))
    (progn (princ "\n\nNO MATCHING LAYERS FOUND.") (exit))
  )

  (if freezelist
    (command "._-LAYER" "_F" (EL:joincsv freezelist) "")
  )

  (setq noplotlist (append freezelist (mapcar 'car skiplist) (mapcar 'car noplotonlylist)))
  (setq newlynoplot nil)
  (foreach ly noplotlist
    (if (not (NPLF:getnoplot doc ly))
      (progn
        (NPLF:setnoplot doc ly)
        (setq newlynoplot (cons ly newlynoplot))
      )
    )
  )
  (setq newlynoplot (reverse newlynoplot))

  (princ (strcat "\n\n" (itoa (length freezelist)) " LAYER(S) FROZEN + NOPLOT:"))
  (foreach ly freezelist (princ (strcat "\n  " ly)))
  (if skiplist
    (progn
      (princ (strcat "\n\n" (itoa (length skiplist)) " LAYER(S) NOPLOT ONLY (FREEZE SKIPPED):"))
      (foreach p skiplist
        (princ (strcat "\n  " (EL:pad (car p) 32) "[" (cdr p) "]"))
      )
    )
  )
  (if noplotonlylist
    (progn
      (princ (strcat "\n\n" (itoa (length noplotonlylist)) " LAYER(S) NOPLOT ONLY, NEVER FROZEN:"))
      (foreach p noplotonlylist
        (princ (strcat "\n  " (EL:pad (car p) 32) "[" (cdr p) "]"))
      )
    )
  )
  (if newlynoplot
    (princ (strcat "\n\n" (itoa (length newlynoplot)) " LAYER(S) NEWLY SET TO NOPLOT."))
    (princ "\n\nNO LAYERS NEWLY SET TO NOPLOT (ALL ALREADY NOPLOT).")
  )
  (if (> (length noplotlist) (length newlynoplot))
    (princ (strcat "  (" (itoa (- (length noplotlist) (length newlynoplot))) " already NOPLOT, unchanged.)"))
  )
  (princ)
)

(defun c:NOPLOTLAYFRZ () (EL:guard 'EL:cmd-NOPLOTLAYFRZ))

(defun EL:globalfreeze (matchlist / clyr freezelist ly)
  (setq clyr (getvar "CLAYER"))
  (setq freezelist nil)
  (foreach ly matchlist
    (if (and (/= (strcase ly) (strcase clyr))
             (not (EL:frozenp ly)))
      (setq freezelist (cons ly freezelist))
    )
  )
  (setq freezelist (reverse freezelist))
  (if freezelist
    (command "._-LAYER" "_F" (EL:joincsv freezelist) "")
  )
  freezelist
)

(defun EL:vpfreeze-alllayouts (matchlist / clyr ss i ent ed newd xd lo lyrobjs
                                 nm vpcount added)
  (setq clyr (getvar "CLAYER"))
  (setq matchlist
    (vl-remove-if '(lambda (n) (= (strcase n) (strcase clyr))) matchlist)
  )

  (setq lyrobjs nil)
  (foreach nm matchlist
    (if (tblobjname "LAYER" nm)
      (setq lyrobjs (cons (tblobjname "LAYER" nm) lyrobjs))
    )
  )

  (setq vpcount 0)
  (setq added 0)

  (if (and lyrobjs (setq ss (ssget "_X" '((0 . "VIEWPORT")))))
    (progn
      (setq i 0)
      (repeat (sslength ss)
        (setq ent (ssname ss i))
        (setq ed (entget ent))

        (if (/= 1 (cdr (assoc 69 ed)))
          (progn
            (setq xd (assoc -3 ed))
            (setq newd (vl-remove-if '(lambda (x) (= -3 (car x))) ed))
            (foreach lo lyrobjs
              (if (not (member (cons 331 lo) newd))
                (progn
                  (setq newd (append newd (list (cons 331 lo))))
                  (setq added (1+ added))
                )
              )
            )
            (if xd (setq newd (append newd (list xd))))
            (if (not (equal newd ed))
              (if (not (vl-catch-all-error-p
                         (vl-catch-all-apply 'entmod (list newd))))
                (setq vpcount (1+ vpcount))
              )
            )
          )
        )
        (setq i (1+ i))
      )
    )
  )
  (if (> vpcount 0) (command "_.REGENALL"))
  (list vpcount added)
)

(defun EL:freeze-noplot (doc / all clyr globalfreezepatterns stdpatterns
                              freezelist candidatelist ly newlynoplot)
  (setq all (EL:alllayers T))
  (setq clyr (getvar "CLAYER"))
  (setq globalfreezepatterns (EL:std-global-freeze-patterns))
  (setq stdpatterns (EL:std-vp-patterns))

  (setq freezelist nil)
  (foreach ly all
    (if (and (EL:matchesany ly globalfreezepatterns)
             (not (EL:matchesany ly (EL:cfg-noplotonly)))
             (/= (strcase ly) (strcase clyr))
             (not (EL:frozenp ly)))
      (setq freezelist (cons ly freezelist))
    )
  )
  (setq freezelist (reverse freezelist))

  (setq candidatelist nil)
  (foreach ly all
    (if (EL:matchesany ly stdpatterns)
      (setq candidatelist (cons ly candidatelist))
    )
  )
  (setq candidatelist (reverse candidatelist))

  (if freezelist
    (command "._-LAYER" "_F" (EL:joincsv freezelist) "")
  )

  (setq newlynoplot nil)
  (foreach ly candidatelist
    (if (not (NPLF:getnoplot doc ly))
      (progn
        (NPLF:setnoplot doc ly)
        (setq newlynoplot (cons ly newlynoplot))
      )
    )
  )
  (list freezelist (reverse newlynoplot) candidatelist)
)

(defun EL:cmd-LCAPS ( / doc layerName allLayers lyrNames cnt)

  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq allLayers (vla-get-Layers doc))
  (setq lyrNames '())

  (vlax-for lyr allLayers
    (setq layerName (vla-get-Name lyr))
    (if (not (vl-string-search "|" layerName))
      (setq lyrNames (cons layerName lyrNames))
    )
  )

  (if (null lyrNames)
    (princ "\nNo non-xref layers found.")
    (progn
      (setq cnt 0)
      (foreach lname lyrNames
        (LCAPS:RenameLayerUpper doc lname)
        (setq cnt (1+ cnt))
      )
      (princ (strcat "\n" (itoa cnt) " non-xref layer(s) processed."))
    )
  )
  (princ)
)

(defun c:LCAPS () (EL:guard 'EL:cmd-LCAPS))

(defun LCAPS:RenameLayerUpper (doc lname / lyr upperName res)
  (setq res
    (vl-catch-all-apply
      '(lambda ()
         (setq lyr (vla-Item (vla-get-Layers doc) lname))
         (setq upperName (strcase lname))
         (if (/= lname upperName)
           (progn
             (if (vl-catch-all-error-p
                   (vl-catch-all-apply 'vla-put-Name (list lyr upperName)))
               (princ (strcat "\n  SKIP (name conflict or locked): " lname))
               (princ (strcat "\n  " lname " -> " upperName))
             )
           )
           (princ (strcat "\n  SKIP (already uppercase): " lname))
         )
       )
    )
  )
  (if (vl-catch-all-error-p res)
    (princ (strcat "\n  ERROR on layer: " lname))
  )
)

(defun EL:capslayers (doc / allLayers lyrNames layerName lname
                        renamed conflicts alreadyupper upperName lyr res)
  (setq allLayers (vla-get-Layers doc))
  (setq lyrNames nil)
  (vlax-for lyr allLayers
    (setq layerName (vla-get-Name lyr))
    (if (not (vl-string-search "|" layerName))
      (setq lyrNames (cons layerName lyrNames))
    )
  )
  (setq renamed nil conflicts nil alreadyupper 0)
  (foreach lname lyrNames
    (setq upperName (strcase lname))
    (if (= lname upperName)
      (setq alreadyupper (1+ alreadyupper))
      (progn
        (setq res
          (vl-catch-all-apply
            '(lambda ()
               (setq lyr (vla-Item (vla-get-Layers doc) lname))
               (vla-put-Name lyr upperName)
             )
          )
        )
        (if (vl-catch-all-error-p res)
          (setq conflicts (cons lname conflicts))
          (setq renamed (cons (cons lname upperName) renamed))
        )
      )
    )
  )
  (list (reverse renamed) (reverse conflicts) alreadyupper)
)

(defun LAYCLN:candidates ( / all out ly doc)
  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq all (EL:alllayers nil))
  (setq out nil)
  (foreach ly all
    (if (and (/= (EL:cfg-work) "") (wcmatch (strcase ly) (strcase (EL:cfg-work)))
             (NPLF:getnoplot doc ly))
      (setq out (cons ly out))
    )
  )
  (reverse out)
)

(defun LAYCLN:movelayer (fromlayer tolayer / e ed cnt)
  (setq cnt 0)
  (setq e (entnext))
  (while e
    (setq ed (entget e))
    (if (and ed (assoc 8 ed) (= (strcase (cdr (assoc 8 ed))) (strcase fromlayer)))
      (progn
        (entmod (subst (cons 8 tolayer) (assoc 8 ed) ed))
        (setq cnt (1+ cnt))
      )
    )
    (setq e (entnext e))
  )
  cnt
)

(defun LAYCLN:mergegroup (grouplist / sorted keeper redundant ly total moved preferred)
  (if (< (length grouplist) 2)
    nil
    (progn
      (setq sorted (vl-sort grouplist '(lambda (a b) (< (strcase a) (strcase b)))))
      (setq preferred
        (car (vl-remove-if-not '(lambda (n) (and (/= (EL:cfg-keeper) "") (= (strcase n) (strcase (EL:cfg-keeper))))) sorted))
      )
      (setq keeper (if preferred preferred (EL:choose-keeper sorted)))
      (setq redundant (vl-remove keeper sorted))
      (setq total 0)
      (foreach ly redundant
        (setq moved (LAYCLN:movelayer ly keeper))
        (setq total (+ total moved))
        (princ (strcat "\n  " ly "  ->  " keeper "  (" (itoa moved) " entit"
                       (if (= moved 1) "y" "ies") ")"))
      )
      (list keeper (length redundant) total)
    )
  )
)

(defun LAYCLN:merge-all (doc / cand frozengrp thawedgrp ly frozenresult
                               thawedresult totalgroups totalemptied totalmoved)
  (setq cand (LAYCLN:candidates))
  (setq totalgroups 0 totalemptied 0 totalmoved 0)
  (if cand
    (progn
      (setq frozengrp nil thawedgrp nil)
      (foreach ly cand
        (if (EL:frozenp ly)
          (setq frozengrp (cons ly frozengrp))
          (setq thawedgrp (cons ly thawedgrp))
        )
      )
      (setq frozenresult (LAYCLN:mergegroup frozengrp))
      (if frozenresult
        (progn
          (setq totalgroups (1+ totalgroups))
          (setq totalemptied (+ totalemptied (nth 1 frozenresult)))
          (setq totalmoved (+ totalmoved (nth 2 frozenresult)))
        )
      )
      (setq thawedresult (LAYCLN:mergegroup thawedgrp))
      (if thawedresult
        (progn
          (setq totalgroups (1+ totalgroups))
          (setq totalemptied (+ totalemptied (nth 1 thawedresult)))
          (setq totalmoved (+ totalmoved (nth 2 thawedresult)))
        )
      )
    )
  )
  (list totalgroups totalemptied totalmoved cand frozengrp thawedgrp frozenresult thawedresult)
)

(defun EL:prefix-corename (ly / n remainder pfx)
  (setq n (EL:leading-underscore-count ly))
  (setq remainder (substr ly (1+ n)))
  (setq pfx (strcase (EL:cfg-prefix)))
  (if (and (/= pfx "")
           (> (strlen remainder) (1+ (strlen pfx)))
           (= (strcase (substr remainder 1 (1+ (strlen pfx)))) (strcat pfx "-")))
    (cons (substr remainder (+ (strlen pfx) 2)) T)
    (cons remainder nil)
  )
)

(defun EL:prefix-candidates ( / all prefixmap nonprefixmap ly info core
                                isprefix pairs entry core2 lname match)
  (setq all (EL:alllayers nil))
  (setq prefixmap nil nonprefixmap nil)
  (foreach ly all
    (setq info (EL:prefix-corename ly))
    (setq core (strcase (car info)) isprefix (cdr info))
    (if isprefix
      (setq prefixmap (cons (cons core ly) prefixmap))
      (setq nonprefixmap (cons (cons core ly) nonprefixmap))
    )
  )
  (setq pairs nil)
  (foreach entry nonprefixmap
    (setq core2 (car entry) lname (cdr entry))
    (setq match (cdr (assoc core2 prefixmap)))
    (if match
      (setq pairs (cons (cons lname match) pairs))
    )
  )
  (reverse pairs)
)

(defun EL:prefix-claimed ( / pairs out p)
  (setq pairs (EL:prefix-candidates))
  (setq out nil)
  (foreach p pairs
    (setq out (cons (car p) (cons (cdr p) out)))
  )
  out
)

(defun EL:prefix-merge-all (doc / pairs p src keeper moved totalpairs totalmoved)
  (setq pairs (EL:prefix-candidates))
  (setq totalpairs 0 totalmoved 0)
  (foreach p pairs
    (setq src (car p) keeper (cdr p))
    (if (and (equal (EL:frozenp src) (EL:frozenp keeper))
             (equal (NPLF:getnoplot doc src) (NPLF:getnoplot doc keeper)))
      (progn
        (setq moved (LAYCLN:movelayer src keeper))
        (setq totalpairs (1+ totalpairs))
        (setq totalmoved (+ totalmoved moved))
        (princ (strcat "\n  " src "  ->  " keeper "  (" (itoa moved) " entit"
                       (if (= moved 1) "y" "ies") ")"))
      )
    )
  )
  (list totalpairs totalmoved)
)

(defun EL:MIN-LETTERKEY-LEN () 3)

(defun EL:letterkey (name / i n ch code out)
  (setq out "" i 1 n (strlen name))
  (while (<= i n)
    (setq ch (substr name i 1))
    (setq code (ascii ch))
    (if (or (and (>= code 65) (<= code 90)) (and (>= code 97) (<= code 122)))
      (setq out (strcat out (strcase ch)))
    )
    (setq i (1+ i))
  )
  out
)

(defun EL:strip-lead-zeros (s)
  (while (and (> (strlen s) 1) (= (substr s 1 1) "0"))
    (setq s (substr s 2))
  )
  s
)

(defun EL:numseg-sig (name / i n ch code seg alld out)
  (setq out "" seg "" alld T i 1 n (strlen name))
  (while (<= i (1+ n))
    (setq ch (if (<= i n) (substr name i 1) "-"))
    (setq code (ascii ch))
    (cond
      ((and (>= code 48) (<= code 57))
        (setq seg (strcat seg ch))
      )
      ((or (and (>= code 65) (<= code 90)) (and (>= code 97) (<= code 122)))
        (setq seg (strcat seg ch) alld nil)
      )
      (T
        (if (and (> (strlen seg) 0) alld)
          (setq out (strcat out "-" (EL:strip-lead-zeros seg)))
        )
        (setq seg "" alld T)
      )
    )
    (setq i (1+ i))
  )
  out
)

(defun EL:numbered-key (ly key / sig)
  (setq sig (if (EL:matchesany ly (EL:std-global-freeze-patterns)) "" (EL:numseg-sig ly)))
  (if (= sig "") key (strcat key "|" sig))
)

(defun EL:letterkey-candidates ( / all out ly key wkcand prefixclaimed minlen)
  (setq wkcand (LAYCLN:candidates))
  (setq prefixclaimed (EL:prefix-claimed))
  (setq all (EL:alllayers nil))
  (setq minlen (EL:MIN-LETTERKEY-LEN))
  (setq out nil)
  (foreach ly all
    (if (and (not (member ly wkcand))
             (not (member ly prefixclaimed))
             (/= (strcase ly) "0")
             (/= (strcase ly) "DEFPOINTS"))
      (progn
        (setq key (EL:letterkey ly))
        (if (>= (strlen key) minlen)
          (setq out (cons (cons ly (EL:numbered-key ly key)) out))
        )
      )
    )
  )
  (reverse out)
)

(defun EL:group-by-letterkey (pairs / buckets p idx)
  (setq buckets nil)
  (foreach p pairs
    (setq idx (assoc (cdr p) buckets))
    (if idx
      (setq buckets (subst (cons (cdr p) (cons (car p) (cdr idx))) idx buckets))
      (setq buckets (cons (cons (cdr p) (list (car p))) buckets))
    )
  )
  (vl-remove-if '(lambda (b) (< (length (cdr b)) 2)) buckets)
)

(defun EL:MANY-ENTITIES-THRESHOLD () 10)

(defun EL:SIMILAR-RATIO-THRESHOLD () 0.5)

(defun EL:onp (doc ly / lyr val)
  (setq val T)
  (vl-catch-all-apply
    '(lambda ()
       (setq lyr (vla-Item (vla-get-Layers doc) ly))
       (setq val (= (vla-get-LayerOn lyr) :vlax-true))
     )
  )
  val
)

(defun EL:state-sig (doc ly)
  (list (EL:frozenp ly) (EL:onp doc ly) (NPLF:getnoplot doc ly))
)

(defun EL:state-label (sig / frz onn nop)
  (setq frz (nth 0 sig) onn (nth 1 sig) nop (nth 2 sig))
  (strcat (if frz "FROZEN" "THAWED") ", " (if onn "ON" "OFF") ", " (if nop "NOPLOT" "PLOT"))
)

(defun EL:group-by-statesig (doc names / buckets ly sig idx)
  (setq buckets nil)
  (foreach ly names
    (setq sig (EL:state-sig doc ly))
    (setq idx (assoc sig buckets))
    (if idx
      (setq buckets (subst (cons sig (cons ly (cdr idx))) idx buckets))
      (setq buckets (cons (cons sig (list ly)) buckets))
    )
  )
  (vl-remove-if '(lambda (b) (< (length (cdr b)) 2)) buckets)
)

(defun EL:count-entities-on-layer (ly / e ed cnt)
  (setq cnt 0)
  (setq e (entnext))
  (while e
    (setq ed (entget e))
    (if (and ed (assoc 8 ed) (= (strcase (cdr (assoc 8 ed))) (strcase ly)))
      (setq cnt (1+ cnt))
    )
    (setq e (entnext e))
  )
  cnt
)

(defun EL:leading-underscore-count (name / i n)
  (setq i 1 n 0)
  (while (and (<= i (strlen name)) (= (substr name i 1) "_"))
    (setq n (1+ n) i (1+ i))
  )
  n
)

(defun EL:pick-cleanest (names / scored)
  (setq scored
    (mapcar
      '(lambda (n)
         (list n
               (EL:leading-underscore-count n)
               (- (strlen n) (strlen (EL:letterkey n)))
               (strlen n)
         )
       )
      names
    )
  )
  (setq scored
    (vl-sort scored
      '(lambda (a b)
         (cond
           ((/= (nth 1 a) (nth 1 b)) (< (nth 1 a) (nth 1 b)))
           ((/= (nth 2 a) (nth 2 b)) (< (nth 2 a) (nth 2 b)))
           ((/= (nth 3 a) (nth 3 b)) (< (nth 3 a) (nth 3 b)))
           (T (< (strcase (nth 0 a)) (strcase (nth 0 b))))
         )
       )
    )
  )
  (nth 0 (car scored))
)

(defun EL:choose-keeper (names / underscored)
  (setq underscored (vl-remove-if-not '(lambda (n) (= (substr n 1 1) "_")) names))
  (if underscored
    (EL:pick-cleanest underscored)
    (EL:pick-cleanest names)
  )
)

(defun EL:parse-exclude-list (s / lst part i ch out tok)
  (setq lst nil part "" i 1)
  (while (<= i (strlen s))
    (setq ch (substr s i 1))
    (if (= ch ",")
      (progn (setq lst (cons part lst)) (setq part ""))
      (setq part (strcat part ch))
    )
    (setq i (1+ i))
  )
  (setq lst (reverse (cons part lst)))
  (setq out nil)
  (foreach tok lst
    (while (and (> (strlen tok) 0) (= (substr tok 1 1) " ")) (setq tok (substr tok 2)))
    (while (and (> (strlen tok) 0) (= (substr tok (strlen tok) 1) " "))
      (setq tok (substr tok 1 (1- (strlen tok))))
    )
    (if (/= tok "") (setq out (cons (atoi tok) out)))
  )
  out
)

(defun EL:build-mergeplan (doc / cands buckets b names subgroups sg keeper
                              redundant kcount rcount flagged glabel ly plan)
  (setq cands (EL:letterkey-candidates))
  (setq buckets (EL:group-by-letterkey cands))
  (setq plan nil)
  (foreach b buckets
    (setq names (cdr b))
    (setq subgroups (EL:group-by-statesig doc names))
    (foreach sg subgroups
      (setq keeper (EL:choose-keeper (cdr sg)))
      (setq redundant (vl-remove keeper (cdr sg)))
      (setq kcount (EL:count-entities-on-layer keeper))
      (setq glabel (strcat "letters \"" (car b) "\", " (EL:state-label (car sg))))
      (foreach ly redundant
        (setq rcount (EL:count-entities-on-layer ly))
        (setq flagged
          (and (>= rcount (EL:MANY-ENTITIES-THRESHOLD))
               (>= (/ (float (min kcount rcount)) (float (max kcount rcount 1)))
                   (EL:SIMILAR-RATIO-THRESHOLD))
          )
        )
        (setq plan (cons (list keeper ly kcount rcount flagged glabel) plan))
      )
    )
  )
  (reverse plan)
)

(defun EL:letterkey-condense (doc / plan idx flaggedentries fe entry excludestr
                                    excludelist keeper ly flg glabel moved
                                    totalgroups totalemptied totalmoved groupkeys gk)
  (setq plan (EL:build-mergeplan doc))
  (setq totalgroups 0 totalemptied 0 totalmoved 0)

  (if (not plan)
    (princ "\n  No duplicate-by-letters layer groups found.")
    (progn
      (setq flaggedentries nil idx 0)
      (foreach entry plan
        (setq idx (1+ idx))
        (if (nth 4 entry) (setq flaggedentries (cons (cons idx entry) flaggedentries)))
      )
      (setq flaggedentries (reverse flaggedentries))

      (setq excludelist nil)
      (if flaggedentries
        (progn
          (princ "\n  FLAGGED MERGES (redundant layer has >= 10 entities and is")
          (princ "\n  within 2x the keeper's own count -- may be two distinct real")
          (princ "\n  layers, not a duplicate). ALL proceed by default -- enter")
          (princ "\n  number(s) to EXCLUDE, comma-separated, or press Enter to")
          (princ "\n  merge every one of them:")
          (foreach fe flaggedentries
            (setq idx (car fe) entry (cdr fe))
            (princ (strcat "\n   [" (itoa idx) "]  " (nth 1 entry) " (" (itoa (nth 3 entry))
                           ")  ->  " (nth 0 entry) " (" (itoa (nth 2 entry)) ")   -- "
                           (nth 5 entry)))
          )
          (setq excludestr (getstring T "\n  Exclude (blank = merge all): "))
          (if (/= excludestr "")
            (setq excludelist (EL:parse-exclude-list excludestr))
          )
        )
      )

      (setq groupkeys nil)
      (setq idx 0)
      (foreach entry plan
        (setq idx (1+ idx))
        (setq keeper (nth 0 entry) ly (nth 1 entry) flg (nth 4 entry) glabel (nth 5 entry))
        (if (not (and flg (member idx excludelist)))
          (progn
            (setq moved (LAYCLN:movelayer ly keeper))
            (setq totalmoved (+ totalmoved moved))
            (setq totalemptied (1+ totalemptied))
            (setq gk (cons keeper glabel))
            (if (not (member gk groupkeys)) (setq groupkeys (cons gk groupkeys)))
            (princ (strcat "\n  " ly "  ->  " keeper "  (" (itoa moved) " entit"
                           (if (= moved 1) "y" "ies") ")" (if flg "  [flagged, included]" "")))
          )
          (princ (strcat "\n  " ly "  ->  SKIPPED (excluded): " glabel))
        )
      )
      (setq totalgroups (length groupkeys))
    )
  )
  (list totalgroups totalemptied totalmoved)
)

(defun EL:cmd-LAYCLN ( / doc mergeallresult cand frozengrp thawedgrp ly frozenresult thawedresult
                    usresult prefixresult
                    capsresult capsrenamed capsconflicts capsalready p
                    gblpatterns gblmatches gblfrozen
                    vppatterns vpmatches vpresult vpcount vpadded
                    oldexpert oldcmdecho layersbefore layersafter purged disp
                    preLayersBefore preLayersAfter prePurged preDisp)
  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (princ "\n[LAYCLN -- LAYER CLEANUP]")

  (setq oldexpert (getvar "EXPERT"))
  (setq oldcmdecho (getvar "CMDECHO"))
  (setq preLayersBefore (EL:alllayers T))
  (setvar "EXPERT" 0)
  (setvar "CMDECHO" 0)
  (command "._-PURGE" "_LA" "*" "_N")
  (setvar "CMDECHO" oldcmdecho)
  (setvar "EXPERT" oldexpert)
  (setq preLayersAfter (EL:alllayers T))
  (setq prePurged
    (vl-remove-if '(lambda (n) (member n preLayersAfter)) preLayersBefore)
  )
  (setq preDisp (vl-remove-if '(lambda (n) (vl-string-search "$" n)) prePurged))

  (princ "\n\n-- INITIAL PURGE (unused layers, before merge) --")
  (if prePurged
    (progn
      (princ (strcat "\n  " (itoa (length prePurged)) " layer(s) purged."))
      (if preDisp
        (foreach ly preDisp (princ (strcat "\n    " ly)))
      )
    )
    (princ "\n  No layers purged (none were unused).")
  )

  (setq mergeallresult (LAYCLN:merge-all doc))
  (setq cand (nth 3 mergeallresult) frozengrp (nth 4 mergeallresult) thawedgrp (nth 5 mergeallresult))
  (setq frozenresult (nth 6 mergeallresult) thawedresult (nth 7 mergeallresult))
  (if (not cand)
    (princ "\n\nWORKING-LAYER MERGE: NO NOPLOT LAYERS MATCH THE WORKING PATTERN (LAYCFG) -- SKIPPED.")
    (progn
      (princ (strcat "\n\n" (itoa (length cand)) " candidate layer(s): "
                     (itoa (length frozengrp)) " frozen, " (itoa (length thawedgrp)) " unfrozen."))

      (princ "\n\n-- FROZEN GROUP --")
      (if frozenresult
        (princ (strcat "\n  Keeper (frozen): " (car frozenresult)
                       "  --  " (itoa (nth 1 frozenresult)) " layer(s) emptied, "
                       (itoa (nth 2 frozenresult)) " entit"
                       (if (= (nth 2 frozenresult) 1) "y" "ies") " moved."))
        (princ (strcat "\n  Nothing to merge (" (itoa (length frozengrp)) " layer(s))."))
      )

      (princ "\n\n-- UNFROZEN GROUP --")
      (if thawedresult
        (princ (strcat "\n  Keeper (unfrozen): " (car thawedresult)
                       "  --  " (itoa (nth 1 thawedresult)) " layer(s) emptied, "
                       (itoa (nth 2 thawedresult)) " entit"
                       (if (= (nth 2 thawedresult) 1) "y" "ies") " moved."))
        (princ (strcat "\n  Nothing to merge (" (itoa (length thawedgrp)) " layer(s))."))
      )

      (if (or frozenresult thawedresult)
        (princ "\n\nEmptied layers will be removed by the PURGE step below.")
      )
    )
  )

  (princ "\n\n-- STANDARD PREFIX MERGE (LAYCFG) --")
  (setq prefixresult (EL:prefix-merge-all doc))
  (if (> (nth 0 prefixresult) 0)
    (princ (strcat "\n  " (itoa (nth 0 prefixresult)) " pair(s) merged -- "
                   (itoa (nth 1 prefixresult)) " entit"
                   (if (= (nth 1 prefixresult) 1) "y" "ies") " moved."))
    (princ "\n  Nothing to merge.")
  )

  (princ "\n\n-- LETTER-KEY CONDENSE (duplicate layer names, differ only by non-letter chars) --")
  (setq usresult (EL:letterkey-condense doc))
  (if (> (nth 0 usresult) 0)
    (princ (strcat "\n\n  " (itoa (nth 0 usresult)) " group(s) condensed -- "
                   (itoa (nth 1 usresult)) " layer(s) emptied, "
                   (itoa (nth 2 usresult)) " entit"
                   (if (= (nth 2 usresult) 1) "y" "ies") " moved."
                   " Emptied layers will be removed by the PURGE step below."))
  )

  (setq capsresult (EL:capslayers doc))
  (setq capsrenamed (nth 0 capsresult))
  (setq capsconflicts (nth 1 capsresult))
  (setq capsalready (nth 2 capsresult))

  (princ "\n\n-- LAYER NAME CAPS (LCAPS) --")
  (if capsrenamed
    (progn
      (princ (strcat "\n  " (itoa (length capsrenamed)) " layer(s) uppercased:"))
      (foreach p capsrenamed
        (princ (strcat "\n    " (car p) "  ->  " (cdr p)))
      )
    )
    (princ "\n  No layers needed uppercasing.")
  )
  (if capsconflicts
    (progn
      (princ (strcat "\n  " (itoa (length capsconflicts)) " layer(s) SKIPPED (name conflict or locked):"))
      (foreach ly capsconflicts (princ (strcat "\n    " ly)))
    )
  )

  (setq gblpatterns (EL:std-global-freeze-patterns))
  (setq gblmatches nil)
  (foreach ly (EL:alllayers T)
    (if (EL:matchesany ly gblpatterns)
      (setq gblmatches (cons ly gblmatches))
    )
  )
  (setq gblmatches (reverse gblmatches))

  (princ "\n\n-- STANDARD GLOBAL FREEZE (LAYCFG PATTERNS) --")
  (if gblmatches
    (progn
      (setq gblfrozen (EL:globalfreeze gblmatches))
      (if gblfrozen
        (progn
          (princ (strcat "\n  " (itoa (length gblfrozen)) " of "
                         (itoa (length gblmatches))
                         " matching layer(s) newly frozen globally:"))
          (foreach ly gblfrozen (princ (strcat "\n    " ly)))
        )
        (princ (strcat "\n  " (itoa (length gblmatches))
                       " matching layer(s); none newly frozen (all already frozen or CLAYER)."))
      )
    )
    (princ "\n  No matching layers found.")
  )

  (setq vppatterns (EL:std-vp-patterns))
  (setq vpmatches nil)
  (foreach ly (EL:alllayers T)
    (if (EL:matchesany ly vppatterns)
      (setq vpmatches (cons ly vpmatches))
    )
  )
  (setq vpmatches (reverse vpmatches))

  (princ "\n\n-- STANDARD VIEWPORT FREEZE (LAYCFG PATTERNS) --")
  (if vpmatches
    (progn
      (setq vpresult (EL:vpfreeze-alllayouts vpmatches))
      (setq vpcount (nth 0 vpresult))
      (setq vpadded (nth 1 vpresult))
      (princ (strcat "\n  " (itoa (length vpmatches)) " matching layer(s); "
                     (itoa vpadded) " freeze entr"
                     (if (= vpadded 1) "y" "ies") " added across "
                     (itoa vpcount) " viewport(s)."))
      (if (= vpadded 0)
        (princ "\n  (All matching layers were already frozen in every viewport.)")
      )
    )
    (princ "\n  No matching layers found.")
  )

  (setq oldexpert (getvar "EXPERT"))
  (setq oldcmdecho (getvar "CMDECHO"))
  (setq layersbefore (EL:alllayers T))
  (setvar "EXPERT" 0)
  (setvar "CMDECHO" 0)
  (command "._-PURGE" "_LA" "*" "_N")
  (setvar "CMDECHO" oldcmdecho)
  (setvar "EXPERT" oldexpert)
  (setq layersafter (EL:alllayers T))

  (setq purged nil)
  (foreach ly layersbefore
    (if (not (member ly layersafter))
      (setq purged (cons ly purged))
    )
  )
  (setq purged (reverse purged))
  (setq disp (vl-remove-if '(lambda (n) (vl-string-search "$" n)) purged))

  (princ "\n\n-- PURGE LAYERS --")
  (if purged
    (progn
      (princ (strcat "\n  " (itoa (length purged)) " layer(s) purged."))
      (if disp
        (foreach ly disp (princ (strcat "\n    " ly)))
      )
    )
    (princ "\n  No layers purged (none were unused).")
  )

  (princ)
)

(defun c:LAYCLN () (EL:guard 'EL:cmd-LAYCLN))

(defun EL:cfg-get (key default / v)
  (setq v (getenv key))
  (cond
    ((null v) default)
    ((= v "") default)
    ((= v ".") "")
    (T v)
  )
)

(defun EL:cfg-split (s / out cur i ch)
  (setq out nil cur "" i 1)
  (while (<= i (strlen s))
    (setq ch (substr s i 1))
    (if (= ch ",")
      (progn
        (setq cur (vl-string-trim " " cur))
        (if (/= cur "") (setq out (cons cur out)))
        (setq cur "")
      )
      (setq cur (strcat cur ch))
    )
    (setq i (1+ i))
  )
  (setq cur (vl-string-trim " " cur))
  (if (/= cur "") (setq out (cons cur out)))
  (reverse out)
)

(defun EL:cfg-freeze ()
  (EL:cfg-split (EL:cfg-get "EasyLayerFreeze" "*NOPLOT*,*NPLT*,*NOPLT*,*WORKING*,*FRZ*"))
)

(defun EL:cfg-noplotonly ()
  (EL:cfg-split (EL:cfg-get "EasyLayerNoPlotOnly" "*LAYOUT*"))
)

(defun EL:cfg-work ()   (EL:cfg-get "EasyLayerWorkPattern" ""))

(defun EL:cfg-keeper () (EL:cfg-get "EasyLayerWorkKeeper" ""))

(defun EL:cfg-prefix () (EL:cfg-get "EasyLayerPrefix" ""))

(defun EL:cfg-text (lst / s)
  (setq s "")
  (foreach p lst (setq s (if (= s "") p (strcat s "," p))))
  (if (= s "") "(none)" s)
)

(defun EL:std-global-freeze-patterns () (EL:cfg-freeze))

(defun EL:std-vp-patterns () (append (EL:cfg-noplotonly) (EL:cfg-freeze)))

(defun EL:cfg-show ()
  (princ "\n---------------- EASYLAYER SETTINGS ----------------")
  (princ (strcat "\n  Freeze      : " (EL:cfg-text (EL:cfg-freeze))))
  (princ (strcat "\n  NoplotOnly  : " (EL:cfg-text (EL:cfg-noplotonly))))
  (princ (strcat "\n  Work layers : " (if (= (EL:cfg-work) "") "(off)" (EL:cfg-work))))
  (princ (strcat "\n  Keeper      : " (if (= (EL:cfg-keeper) "") "(none)" (EL:cfg-keeper))))
  (princ (strcat "\n  Prefix      : " (if (= (EL:cfg-prefix) "") "(off)" (EL:cfg-prefix))))
  (princ "\n----------------------------------------------------")
)

(defun EL:cfg-ask (key label / s)
  (setq s (getstring T (strcat "\n  " label " (Enter = keep, . = clear): ")))
  (cond
    ((= s "") nil)
    (T (setenv key s))
  )
)

(defun EL:cmd-LAYCFG ( / kw done)
  (setq done nil)
  (while (not done)
    (EL:cfg-show)
    (initget "Freeze Noplotonly Work Keeper Prefix Reset Done")
    (setq kw (getkword "\n  [Freeze/Noplotonly/Work/Keeper/Prefix/Reset/Done] <Done>: "))
    (cond
      ((or (null kw) (= kw "Done")) (setq done T))
      ((= kw "Freeze")
       (EL:cfg-ask "EasyLayerFreeze" "Layer patterns to freeze and set no-plot, comma separated"))
      ((= kw "Noplotonly")
       (EL:cfg-ask "EasyLayerNoPlotOnly" "Layer patterns to set no-plot but never freeze"))
      ((= kw "Work")
       (EL:cfg-ask "EasyLayerWorkPattern" "Working-layer pattern merged by LAYCLN, for example *_WORK-*"))
      ((= kw "Keeper")
       (EL:cfg-ask "EasyLayerWorkKeeper" "Preferred working layer to merge into"))
      ((= kw "Prefix")
       (EL:cfg-ask "EasyLayerPrefix" "Standard prefix: merges NAME into PREFIX-NAME"))
      ((= kw "Reset")
       (foreach k '("EasyLayerFreeze" "EasyLayerNoPlotOnly" "EasyLayerWorkPattern"
                    "EasyLayerWorkKeeper" "EasyLayerPrefix")
         (setenv k "")
       )
       (princ "\n  Settings reset to defaults.")
      )
    )
  )
  (princ)
)

(defun c:LAYCFG () (EL:guard 'EL:cmd-LAYCFG))

(defun isosel:keep-layers-from-ss (ss / keeplyr ss_ct i ent edata lname)
  (setq keeplyr '())
  (setq ss_ct (sslength ss))
  (setq i 0)
  (while (< i ss_ct)
    (setq ent (ssname ss i))
    (setq edata (entget ent))
    (setq lname (cdr (assoc 8 edata)))
    (if (not (member lname keeplyr))
      (setq keeplyr (cons lname keeplyr))
    )
    (setq i (1+ i))
  )
  (setq lname (getvar "CLAYER"))
  (if (not (member lname keeplyr))
    (setq keeplyr (cons lname keeplyr))
  )
  (if (not (member "0" keeplyr))
    (setq keeplyr (cons "0" keeplyr))
  )
  keeplyr
)

(defun isosel:build-target-list (keeplyr / layertbl lname targetlist keepcount)
  (setq targetlist '())
  (setq keepcount 0)
  (setq layertbl (tblnext "LAYER" T))
  (while layertbl
    (setq lname (cdr (assoc 2 layertbl)))
    (if (member lname keeplyr)
      (setq keepcount (1+ keepcount))
      (setq targetlist (cons lname targetlist))
    )
    (setq layertbl (tblnext "LAYER"))
  )
  (cons targetlist keepcount)
)

(defun isosel:join-names (namelist / s)
  (setq s (car namelist))
  (foreach ln (cdr namelist)
    (setq s (strcat s "," ln))
  )
  s
)

(defun isosel:do-freeze ( / ss keeplyr result targetlist keepcount freezestr)
  (setq ss (ssget))
  (if (not ss)
    (princ "\nNo selection made. FREEZE cancelled.")
    (progn
      (setq keeplyr (isosel:keep-layers-from-ss ss))
      (setq result (isosel:build-target-list keeplyr))
      (setq targetlist (car result))
      (setq keepcount (cdr result))
      (if targetlist
        (progn
          (setq freezestr (isosel:join-names targetlist))
          (command "_.LAYER" "_F" freezestr "")
          (command "_.LAYER" "")
        )
      )
      (setq *isosel:frozen* targetlist)
      (princ (strcat "\nIsolated " (itoa keepcount) " layer(s), froze "
                      (itoa (length targetlist)) "."))
    )
  )
  (princ)
)

(defun isosel:do-unfreeze ( / freezestr)
  (cond
    ((not *isosel:frozen*)
      (princ "\nNo FREEZE record found, or last FREEZE froze 0 layers. Nothing to thaw.")
    )
    (T
      (setq freezestr (isosel:join-names *isosel:frozen*))
      (command "_.LAYER" "_T" freezestr "")
      (command "_.LAYER" "")
      (princ (strcat "\nThawed " (itoa (length *isosel:frozen*)) " layer(s)."))
      (setq *isosel:frozen* nil)
    )
  )
  (princ)
)

(defun isosel:do-lock ( / ss keeplyr result targetlist keepcount lockstr)
  (setq ss (ssget))
  (if (not ss)
    (princ "\nNo selection made. LOCK cancelled.")
    (progn
      (setq keeplyr (isosel:keep-layers-from-ss ss))
      (setq result (isosel:build-target-list keeplyr))
      (setq targetlist (car result))
      (setq keepcount (cdr result))
      (if targetlist
        (progn
          (setq lockstr (isosel:join-names targetlist))
          (command "_.LAYER" "_LOCK" lockstr "")
          (command "_.LAYER" "")
        )
      )
      (setq *isosel:locked* targetlist)
      (princ (strcat "\nIsolated " (itoa keepcount) " layer(s), locked "
                      (itoa (length targetlist)) "."))
    )
  )
  (princ)
)

(defun isosel:do-unlock ( / lockstr)
  (cond
    ((not *isosel:locked*)
      (princ "\nNo LOCK record found, or last LOCK locked 0 layers. Nothing to unlock.")
    )
    (T
      (setq lockstr (isosel:join-names *isosel:locked*))
      (command "_.LAYER" "_UNLOCK" lockstr "")
      (command "_.LAYER" "")
      (princ (strcat "\nUnlocked " (itoa (length *isosel:locked*)) " layer(s)."))
      (setq *isosel:locked* nil)
    )
  )
  (princ)
)

(defun EL:cmd-ISOSEL ( / kw)

  (if (not *isosel:lastmode*) (setq *isosel:lastmode* "Freeze"))

  (initget "Freeze Unfreeze Lock Unlock")
  (setq kw (getkword
    (strcat "\nIsolate layers by [Freeze/Unfreeze/Lock/Unlock] <"
            *isosel:lastmode* ">: ")))

  (if (not kw) (setq kw *isosel:lastmode*))
  (setq *isosel:lastmode* kw)

  (cond
    ((= kw "Freeze")   (isosel:do-freeze))
    ((= kw "Unfreeze") (isosel:do-unfreeze))
    ((= kw "Lock")     (isosel:do-lock))
    ((= kw "Unlock")   (isosel:do-unlock))
  )
  (princ)
)

(defun c:ISOSEL () (EL:guard 'EL:cmd-ISOSEL))

(defun EL:cmd-UNISOSEL () (isosel:do-unfreeze) (princ))

(defun c:UNISOSEL () (EL:guard 'EL:cmd-UNISOSEL))

(defun EL:guard (fn / *error* saved)
  (setq saved (mapcar (function (lambda (v) (cons v (getvar v)))) '("CMDECHO" "EXPERT" "OSMODE")))
  (defun *error* (msg)
    (foreach p saved (setvar (car p) (cdr p)))
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )
  (apply fn nil)
  (foreach p saved (setvar (car p) (cdr p)))
  (princ)
)

(defun c:FLRN () (c:FLAYRENAME))
(defun c:LAYRN () (c:FLAYRENAME))
(defun c:LAYCAP () (c:LCAPS))
(defun c:FLFRZ () (c:FLAYFREEZE))
(defun c:FLTHW () (c:FLAYTHAW))
(defun c:VPLAYFREEZE () (c:VPLAYFRZ))
(defun c:VPLAYTHAW () (c:VPLAYTHW))
(defun c:VPLTA () (c:VPLAYTHAWALL))
(defun c:NPLF () (c:NOPLOTLAYFRZ))
(defun c:LAYCLEAN () (c:LAYCLN))

(defun c:EASYLAYER ( / cmds aliases kw n hit)
  (setq cmds '("FLAYRENAME" "LCAPS" "FLAYFREEZE" "FLAYTHAW" "VPLAYFRZ" "VPLAYTHW" "VPLAYTHAWALL" "NOPLOTLAYFRZ" "ISOSEL" "UNISOSEL" "LAYCLN" "LAYCFG"))
  (setq aliases '(("FLRN" . "FLAYRENAME") ("LAYRN" . "FLAYRENAME") ("LAYCAP" . "LCAPS") ("FLFRZ" . "FLAYFREEZE") ("FLTHW" . "FLAYTHAW") ("VPLAYFREEZE" . "VPLAYFRZ") ("VPLAYTHAW" . "VPLAYTHW") ("VPLTA" . "VPLAYTHAWALL") ("NPLF" . "NOPLOTLAYFRZ") ("LAYCLEAN" . "LAYCLN")))
  (princ "\n==================================================================")
  (princ "\n EASYLAYER  |  LAYER TOOLS")
  (princ "\n==================================================================")
  (princ "\n RENAME")
  (princ "\n    1  FLAYRENAME .... Rename layers by find and replace")
  (princ "\n    2  LCAPS ......... Uppercase every layer name")
  (princ "\n FREEZE AND THAW")
  (princ "\n    3  FLAYFREEZE .... Freeze layers")
  (princ "\n    4  FLAYTHAW ...... Thaw layers")
  (princ "\n    5  VPLAYFRZ ...... Freeze in all viewports")
  (princ "\n    6  VPLAYTHW ...... Thaw in all viewports")
  (princ "\n    7  VPLAYTHAWALL .. Thaw every layer in all viewports")
  (princ "\n    8  NOPLOTLAYFRZ .. Freeze and no-plot working layers")
  (princ "\n ISOLATE")
  (princ "\n    9  ISOSEL ........ Isolate layers of selected objects")
  (princ "\n   10  UNISOSEL ...... Undo the last isolate")
  (princ "\n CLEAN UP")
  (princ "\n   11  LAYCLN ........ Consolidate layers")
  (princ "\n   12  LAYCFG ........ Layer pattern settings")
  (princ "\n------------------------------------------------------------------")
  (setq kw (strcase (vl-string-trim " " (getstring "\nNumber or command name <exit>: "))))
  (cond
    ((= kw "") (setq hit nil))
    ((and (= kw (itoa (setq n (atoi kw)))) (> n 0) (<= n (length cmds)))
     (setq hit (nth (1- n) cmds)))
    ((member kw cmds) (setq hit kw))
    ((assoc kw aliases) (setq hit (cdr (assoc kw aliases))))
    (T (princ (strcat "\n" kw " is not on the EASYLAYER menu.")))
  )
  (if hit
    (progn
      (princ (strcat "\n" hit))
      (eval (list (read (strcat "C:" hit))))
    )
  )
  (princ)
)

(defun c:EASYLYR () (c:EASYLAYER))

(princ "\nEASYLAYER loaded. Type EASYLAYER for the menu.")
(princ)
