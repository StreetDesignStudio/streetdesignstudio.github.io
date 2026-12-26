;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSAUTOLBL — Auto-number a block attribute tag sequentially in left-to-right order
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:autolb-locked-p (layName / rec flg)
  (setq rec (tblsearch "LAYER" layName))
  (if rec
    (progn
      (setq flg (cdr (assoc 70 rec)))
      (and (= (type flg) 'INT) (/= (logand flg 4) 0))
    )
    nil
  )
)

(defun sds:autolb-fmt-num (n)
  (if (and (>= n 0) (< n 10))
    (strcat "0" (itoa n))
    (itoa n)
  )
)

(defun sds:autolb-has-tag-p (insEn tagUp / sub sed found)
  (setq sub   (entnext insEn)
        found nil
  )
  (while (and (null found) sub (setq sed (entget sub)) (/= (cdr (assoc 0 sed)) "SEQEND"))
    (if (and (= (cdr (assoc 0 sed)) "ATTRIB")
             (= (strcase (cdr (assoc 2 sed))) tagUp)
             (not (sds:autolb-locked-p (cdr (assoc 8 sed))))
        )
      (setq found T)
    )
    (setq sub (entnext sub))
  )
  found
)

(defun sds:autolb-collect (ss tagUp / idx cnt en ed pt hdl items)
  (setq idx   0
        cnt   (sslength ss)
        items nil
  )
  (while (< idx cnt)
    (setq en (ssname ss idx)
          ed (entget en)
    )
    (if (and ed
             (= (cdr (assoc 0 ed)) "INSERT")
             (= (cdr (assoc 66 ed)) 1)
             (not (sds:autolb-locked-p (cdr (assoc 8 ed))))
             (sds:autolb-has-tag-p en tagUp)
        )
      (progn
        (setq pt    (cdr (assoc 10 ed))
              hdl   (cdr (assoc 5 ed))
              items (cons (list en (car pt) (cadr pt) hdl) items)
        )
      )
    )
    (setq idx (1+ idx))
  )
  (vl-sort
    items
    (function
      (lambda (a b)
        (cond
          ((> (abs (- (cadr a) (cadr b))) 1e-6)
           (< (cadr a) (cadr b))
          )
          ((> (abs (- (caddr a) (caddr b))) 1e-6)
           (> (caddr a) (caddr b))
          )
          (T
           (< (cadddr a) (cadddr b))
          )
        )
      )
    )
  )
)

(defun sds:autolb-apply (insEn tagUp labelStr / sub sed hit)
  (setq sub (entnext insEn)
        hit nil
  )
  (while (and sub (setq sed (entget sub)) (/= (cdr (assoc 0 sed)) "SEQEND"))
    (if (and (= (cdr (assoc 0 sed)) "ATTRIB")
             (= (strcase (cdr (assoc 2 sed))) tagUp)
             (not (sds:autolb-locked-p (cdr (assoc 8 sed))))
        )
      (progn
        (entmod (subst (cons 1 labelStr) (assoc 1 sed) sed))
        (setq hit T)
      )
    )
    (setq sub (entnext sub))
  )
  (if hit (entupd insEn))
  hit
)

(defun C:SDSAUTOLBL ( / *error* old-ce sds-undo-doc undo-on ss rawTag tagUp
                        rawPref prefix startNum step sorted curNum labeled
                        item lbl)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and undo-on sds-undo-doc)
      (progn
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
        (setq undo-on nil)
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*"))
        )
      (princ (strcat "\nSDSAUTOLBL error: " msg))
    )
    (princ)
  )

  (setq old-ce       (getvar "CMDECHO")
        sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object))
        undo-on      nil
  )
  (setvar "CMDECHO" 0)

  (princ "\nSelect attributed blocks to number: ")
  (setq ss (ssget '((0 . "INSERT") (66 . 1))))
  (cond
    ((null ss)
     (princ "\nSDSAUTOLBL: No attributed blocks selected.")
    )
    (T
     (setq rawTag (getstring T "\nEnter attribute tag name <ID>: "))
     (if (null rawTag)
       (princ "\nSDSAUTOLBL: Cancelled.")
       (progn
         (setq tagUp (strcase
                       (if (= (vl-string-trim " \t" rawTag) "")
                         "ID"
                         (vl-string-trim " \t" rawTag)
                       )
                     )
               rawPref (getstring T "\nEnter label prefix <S->: ")
         )
         (if (null rawPref)
           (princ "\nSDSAUTOLBL: Cancelled.")
           (progn
             (setq prefix   (if (= rawPref "") "S-" rawPref)
                   startNum (getint "\nEnter starting number <1>: ")
             )
             (if (null startNum) (setq startNum 1))
             (setq step (getint "\nEnter increment step <1>: "))
             (if (null step) (setq step 1))
             (setq sorted (sds:autolb-collect ss tagUp))
             (if (null sorted)
               (princ (strcat "\nSDSAUTOLBL: No unlocked blocks with tag '" tagUp "' found."))
               (progn
                 (vla-StartUndoMark sds-undo-doc)
                 (setq undo-on T
                       curNum  startNum
                       labeled 0
                 )
                 (foreach item sorted
                   (setq lbl (strcat prefix (sds:autolb-fmt-num curNum)))
                   (if (sds:autolb-apply (car item) tagUp lbl)
                     (setq curNum  (+ curNum step)
                           labeled (1+ labeled)
                     )
                   )
                 )
                 (princ
                   (strcat
                     "\nSDSAUTOLBL: Numbered "
                     (itoa labeled)
                     " block(s) on tag '"
                     tagUp
                     "'."
                   )
                 )
               )
             )
           )
         )
       )
     )
    )
  )

  (if old-ce (setvar "CMDECHO" old-ce))
  (if (and undo-on sds-undo-doc)
    (progn
      (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      (setq undo-on nil)
    )
  )
  (princ)
)

(princ)
