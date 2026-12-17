;;; LAYCB.lsp
;;;
;;; Selects everything on chosen layers and copies it to the clipboard
;;; with base point 0,0, ready to paste into another drawing.
;;;
;;; Use it: Copy a set of layers into another drawing at the same
;;; coordinates with PASTEORIG.
;;;
;;; Command: LAYCB
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun ES:layer-is-xref-p (lname)
  (if (vl-string-search "|" lname) T nil)
)

(defun ES:layer-pickdialog (lyrs title / dclfile dclid dcl_id result
                                       sellist idxstr idxlist i n picked nm)

  (if (not lyrs)
    (progn (princ "\nNO LAYERS AVAILABLE.") nil)

    (progn
      (setq dclfile (strcat (getvar "TEMPPREFIX") "es_lqsel_pick.dcl"))
      (setq dclid (open dclfile "w"))
      (write-line "es_lqsel_pick : dialog {" dclid)
      (write-line (strcat "  label = \"" title "\";") dclid)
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
      (if (not (new_dialog "es_lqsel_pick" dcl_id))
        (progn
          (unload_dialog dcl_id)
          (vl-file-delete dclfile)
          (princ "\nDIALOG FAILED TO LOAD.")
          nil
        )
        (progn
          (start_list "lyrlist")
          (foreach nm lyrs (add_list nm))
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
                (setq sellist (cons (nth n lyrs) sellist))
              )
              sellist
            )
          )
        )
      )
    )
  )
)

(defun LCB:joincsv (lst / s first x)
  (setq s "")
  (setq first T)
  (foreach x lst
    (setq s (strcat s (if first "" ", ") x))
    (setq first nil)
  )
  s
)

(defun ES:laycb-all-layers ( / lyrs ltab lname)
  (setq lyrs nil)
  (setq ltab (tblnext "LAYER" T))
  (while ltab
    (setq lname (cdr (assoc 2 ltab)))
    (if (not (ES:layer-is-xref-p lname))
      (setq lyrs (cons lname lyrs))
    )
    (setq ltab (tblnext "LAYER"))
  )
  (vl-sort lyrs '<)
)

(defun ES:laycb-run (srcLyrs / ss flt lyr)
  (setq flt (list (cons -4 "<OR")))
  (foreach lyr srcLyrs
    (setq flt (append flt (list (cons 8 lyr))))
  )
  (setq flt (append flt (list (cons -4 "OR>"))))

  (setq ss (ssget "_X" flt))
  (if (not ss)
    (princ (strcat "\nLAYCB: No objects found on layer(s): " (LCB:joincsv srcLyrs) ". Aborting."))
    (progn
      (princ (strcat "\n>> " (itoa (sslength ss)) " OBJECT(S) FOUND ON " (itoa (length srcLyrs)) " LAYER(S): " (LCB:joincsv srcLyrs) " <<"))
      (command "_.COPYBASE" (list 0.0 0.0 0.0) ss "")
      (princ (strcat "\n>> " (itoa (sslength ss)) " OBJECT(S) FROM " (itoa (length srcLyrs)) " LAYER(S) COPIED TO CLIPBOARD, BASE 0,0 <<"))
    )
  )
)

(defun c:LAYCB (/ *error* old-cmdecho ss n i ent lyr lyrs)
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*BREAK*")))
      (princ (strcat "\nLAYCB error: " msg)))
    (princ))
  (setq old-cmdecho (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)
  (setq ss (ssget "_I"))
  (cond
    ((and ss (> (sslength ss) 0))
      (sssetfirst nil nil)
      (setq lyrs nil)
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (setq lyr (cdr (assoc 8 (entget ent))))
        (if (not (member lyr lyrs)) (setq lyrs (cons lyr lyrs)))
        (setq i (1+ i))
      )
      (ES:laycb-run lyrs)
    )
    (T
      (setq lyrs (ES:layer-pickdialog (ES:laycb-all-layers) "LAYCB - Select Layer(s) (incl. frozen/off)"))
      (if lyrs
        (ES:laycb-run lyrs)
        (princ "\nLAYCB: No layers selected. Aborting.")
      )
    )
  )
  (setvar "CMDECHO" old-cmdecho)
  (princ)
)

(princ "\nLAYCB loaded. Type LAYCB to run it.")
(princ)
