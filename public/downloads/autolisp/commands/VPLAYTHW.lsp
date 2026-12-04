;;; VPLAYTHW.lsp
;;;
;;; Thaws layers in every viewport of the current layout.
;;;
;;; Use it: Show those layers again in every viewport of the sheet.
;;;
;;; Command: VPLAYTHW   Aliases: VPLAYTHAW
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

(defun EL:joincsv (lst / s ly)
  (setq s "")
  (foreach ly lst
    (setq s (if (= s "") ly (strcat s "," ly)))
  )
  s
)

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

(defun c:VPLAYTHAW () (c:VPLAYTHW))

(princ "\nVPLAYTHW loaded. Type VPLAYTHW to run it.")
(princ)
