;;; LQSEL.lsp
;;;
;;; Selects everything on the layers of the objects you pick. With
;;; nothing pre-selected, a layer list opens instead. Afterward, Z
;;; zooms to the selection.
;;;
;;; Use it: Select everything on the layer of a picked object to move,
;;; freeze or delete it in one pass.
;;;
;;; Command: LQSEL   Aliases: SELECTBYLAYER, LAYSEL
;;; From the EASYSELECT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun ES:layer-visible-p (lname / ltab lrec)

  (setq ltab (tblobjname "LAYER" lname))
  (if ltab
    (progn
      (setq lrec (entget ltab))
      (and
        (= (logand (cdr (assoc 70 lrec)) 1) 0)
        (>= (cdr (assoc 62 lrec)) 0)
      )
    )
    T
  )
)

(defun ES:layer-is-xref-p (lname)
  (if (vl-string-search "|" lname) T nil)
)

(defun ES:layer-selectable-p (lname)
  (and (ES:layer-visible-p lname) (not (ES:layer-is-xref-p lname)))
)

(defun ES:lqsel-wcpattern (lyrs / s first ln)
  (setq s "" first T)
  (foreach ln lyrs
    (setq s (strcat s (if first "" ",") ln))
    (setq first nil)
  )
  s
)

(defun ES:lqsel-joincsv (lst / s first x)
  (setq s "" first T)
  (foreach x lst
    (setq s (strcat s (if first "" ", ") x))
    (setq first nil)
  )
  s
)

(defun ES:lqsel-all-layers ( / lyrs ltab lname)
  (setq lyrs nil)
  (setq ltab (tblnext "LAYER" T))
  (while ltab
    (setq lname (cdr (assoc 2 ltab)))
    (if (ES:layer-selectable-p lname)
      (setq lyrs (cons lname lyrs))
    )
    (setq ltab (tblnext "LAYER"))
  )
  (vl-sort lyrs '<)
)

(defun ES:lqsel-menu-fallback ( / lyrs)
  (setq lyrs (ES:lqsel-all-layers))
  (ES:layer-pickdialog lyrs "LQSEL - Select Layer(s)")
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

(defun ES:zoom-gate (ss / kw)
  (initget "Z")
  (setq kw (getpoint "\n[Z=Zoom to selection/<Enter>]: "))
  (if (= kw "Z")
    (progn
      (command "_.ZOOM" "_Object" ss "")
      (sssetfirst nil ss)
    )
  )
)

(defun c:LQSEL ( / ss n i ent edata lname lyrs ssout total)
  (setq ss (ssget "_I"))
  (cond

    ((not ss)
      (setq lyrs (ES:lqsel-menu-fallback))
      (if lyrs
        (progn
          (setq ssout (ssget "_X" (list (cons 8 (ES:lqsel-wcpattern lyrs)))))
          (if (and ssout (> (sslength ssout) 0))
            (progn
              (sssetfirst nil ssout)
              (princ (strcat "\n" (itoa (sslength ssout)) " entity(ies) selected on " (itoa (length lyrs))
                             " layer(s): " (ES:lqsel-joincsv lyrs)))
              (ES:zoom-gate ssout)
            )
            (princ (strcat "\nNo entities found on the selected layer(s)."))
          )
        )
      )
    )
    (T
      (sssetfirst nil nil)
      (setq lyrs '())
      (setq n (sslength ss) i 0)
      (while (< i n)
        (setq ent (ssname ss i))
        (setq edata (entget ent))
        (setq lname (cdr (assoc 8 edata)))
        (if (not (member lname lyrs)) (setq lyrs (cons lname lyrs)))
        (setq i (1+ i))
      )
      (setq ssout (ssget "_X" (list (cons 8 (ES:lqsel-wcpattern lyrs)))))
      (if (and ssout (> (sslength ssout) 0))
        (progn
          (setq total (sslength ssout))
          (sssetfirst nil ssout)
          (princ (strcat "\n" (itoa total) " entity(ies) selected on " (itoa (length lyrs))
                         " layer(s): " (ES:lqsel-joincsv lyrs)))
          (ES:zoom-gate ssout)
        )
        (princ "\nNo entities found on the picked layer(s).")
      )
    )
  )
  (princ)
)

(defun c:SELECTBYLAYER () (c:LQSEL))

(defun c:LAYSEL () (c:LQSEL))

(princ "\nLQSEL loaded. Type LQSEL to run it.")
(princ)
