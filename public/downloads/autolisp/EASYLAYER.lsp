;;; EASYLAYER.lsp
;;;
;;; Rename, freeze and thaw layers by wildcard or selection, freeze
;;; and thaw in viewports, freeze working layers, and uppercase names.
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
;;;   SETTINGS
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

(defun EL:cfg-text (lst / s)
  (setq s "")
  (foreach p lst (setq s (if (= s "") p (strcat s "," p))))
  (if (= s "") "(none)" s)
)

(defun EL:std-global-freeze-patterns () (EL:cfg-freeze))

(defun EL:cfg-show ()
  (princ "\n---------------- EASYLAYER SETTINGS ----------------")
  (princ (strcat "\n  Freeze      : " (EL:cfg-text (EL:cfg-freeze))))
  (princ (strcat "\n  NoplotOnly  : " (EL:cfg-text (EL:cfg-noplotonly))))
  (princ "\n----------------------------------------------------")
)

(defun EL:cfg-ask (key label / s)
  (setq s (getstring T (strcat "\n  " label " (Enter = keep, . = clear): ")))
  (if (/= s "") (setenv key s))
)

(defun EL:cmd-LAYCFG ( / kw done)
  (setq done nil)
  (while (not done)
    (EL:cfg-show)
    (initget "Freeze Noplotonly Reset Done")
    (setq kw (getkword "\n  [Freeze/Noplotonly/Reset/Done] <Done>: "))
    (cond
      ((or (null kw) (= kw "Done")) (setq done T))
      ((= kw "Freeze")
       (EL:cfg-ask "EasyLayerFreeze" "Layer patterns to freeze and set no-plot, comma separated"))
      ((= kw "Noplotonly")
       (EL:cfg-ask "EasyLayerNoPlotOnly" "Layer patterns to set no-plot but never freeze"))
      ((= kw "Reset")
       (foreach k '("EasyLayerFreeze" "EasyLayerNoPlotOnly") (setenv k ""))
       (princ "\n  Settings reset to defaults.")
      )
    )
  )
  (princ)
)

(defun c:LAYCFG () (EL:guard 'EL:cmd-LAYCFG))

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

(defun c:EASYLAYER ( / cmds aliases kw n hit)
  (setq cmds '("FLAYRENAME" "LCAPS" "FLAYFREEZE" "FLAYTHAW" "VPLAYFRZ" "VPLAYTHW" "VPLAYTHAWALL" "NOPLOTLAYFRZ" "LAYCFG"))
  (setq aliases '(("FLRN" . "FLAYRENAME") ("LAYRN" . "FLAYRENAME") ("LAYCAP" . "LCAPS") ("FLFRZ" . "FLAYFREEZE") ("FLTHW" . "FLAYTHAW") ("VPLAYFREEZE" . "VPLAYFRZ") ("VPLAYTHAW" . "VPLAYTHW") ("VPLTA" . "VPLAYTHAWALL") ("NPLF" . "NOPLOTLAYFRZ")))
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
  (princ "\n SETTINGS")
  (princ "\n    9  LAYCFG ........ Layer pattern settings")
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
