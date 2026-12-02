;;; FLAYRENAME.lsp
;;;
;;; Renames layers by find and replace. Scope is the layers of a pre-
;;; selection, or layers you pick in a dialog. Shows a preview before
;;; renaming.
;;;
;;; Use it: Move a drawing to a new layer standard, for example
;;; swapping a prefix on every layer. RENAME can use wildcards too,
;;; but shows no preview.
;;;
;;; Command: FLAYRENAME   Aliases: FLRN, LAYRN
;;; From the EASYLAYER suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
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

(defun EL:boundstar (p)
  (if (vl-string-search "*" p) p (strcat "*" p "*"))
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

(princ "\nFLAYRENAME loaded. Type FLAYRENAME to run it.")
(princ)
