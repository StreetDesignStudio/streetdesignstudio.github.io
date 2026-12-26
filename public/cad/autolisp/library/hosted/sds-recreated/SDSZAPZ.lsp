;;; SDSZAPZ.lsp — Flatten geometry inside block definitions recursively to Z = 0
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:zapz-layer-locked-p (layName / lrec flg)
  (if (and (= (type layName) 'STR)
           (setq lrec (tblsearch "LAYER" layName)))
    (progn
      (setq flg (cdr (assoc 70 lrec)))
      (and (= (type flg) 'INT) (= 4 (logand 4 flg)))
    )
    nil
  )
)

(defun sds:zapz-editable-block-p (bname / brec flg)
  (if (and (= (type bname) 'STR)
           (setq brec (tblsearch "BLOCK" bname)))
    (progn
      (setq flg (cdr (assoc 70 brec)))
      (and (= (type flg) 'INT)
           (= 0 (logand 4 flg))
           (= 0 (logand 16 flg)))
    )
    nil
  )
)

(defun sds:zapz-flatten-ed (ed / pair code val out changed)
  (setq out nil
        changed nil
  )
  (foreach pair ed
    (setq code (car pair)
          val  (cdr pair)
    )
    (cond
      ((and (member code '(10 11 12 13))
            (listp val)
            (= (length val) 3)
            (numberp (car val))
            (numberp (cadr val))
            (numberp (caddr val))
            (not (equal (float (caddr val)) 0.0 1e-12)))
        (setq out (cons (cons code (list (car val) (cadr val) 0.0)) out)
              changed T
        )
      )
      ((and (= code 38)
            (numberp val)
            (not (equal (float val) 0.0 1e-12)))
        (setq out (cons '(38 . 0.0) out)
              changed T
        )
      )
      (T
        (setq out (cons pair out))
      )
    )
  )
  (if changed (reverse out) nil)
)

(defun sds:zapz-process-block (bname state / visited blkCnt entCnt key brec sub sed lay newSed nestName)
  (setq visited (nth 0 state)
        blkCnt  (nth 1 state)
        entCnt  (nth 2 state)
  )
  (if (and (= (type bname) 'STR)
           (not (member (setq key (strcase bname)) visited))
           (sds:zapz-editable-block-p bname))
    (progn
      (setq visited (cons key visited)
            blkCnt  (1+ blkCnt)
            state   (list visited blkCnt entCnt)
            brec    (tblsearch "BLOCK" bname)
            sub     (cdr (assoc -2 brec))
      )
      (while sub
        (setq sed (entget sub)
              lay (cdr (assoc 8 sed))
        )
        (if (not (sds:zapz-layer-locked-p lay))
          (progn
            (setq newSed (sds:zapz-flatten-ed sed))
            (if newSed
              (if (entmod newSed)
                (setq state (list (nth 0 state) (nth 1 state) (1+ (nth 2 state))))
              )
            )
          )
        )
        (if (= "INSERT" (cdr (assoc 0 sed)))
          (progn
            (setq nestName (cdr (assoc 2 sed)))
            (if (= (type nestName) 'STR)
              (setq state (sds:zapz-process-block nestName state))
            )
          )
        )
        (setq sub (entnext sub))
      )
      state
    )
    state
  )
)

(defun C:SDSZAPZ (/ *error* oldCmd undoOpen ss i n ent ed bname key blkNames seenKeys state sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if oldCmd (setvar "CMDECHO" oldCmd))
    (if undoOpen
      (progn
        (setq undoOpen nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSZAPZ error: " msg))
    )
    (princ)
  )

  (setq oldCmd (getvar "CMDECHO")
        undoOpen nil
        blkNames nil
        seenKeys nil
  )
  (setvar "CMDECHO" 0)

  (setq ss (ssget '((0 . "INSERT"))))
  (if (null ss)
    (princ "\nSDSZAPZ: No block INSERTs selected.")
    (progn
      (setq i 0
            n (sslength ss)
      )
      (while (< i n)
        (setq ent   (ssname ss i)
              ed    (entget ent)
              bname (cdr (assoc 2 ed))
        )
        (if (and (= (type bname) 'STR)
                 (sds:zapz-editable-block-p bname)
                 (not (member (setq key (strcase bname)) seenKeys)))
          (setq seenKeys (cons key seenKeys)
                blkNames (cons bname blkNames)
          )
        )
        (setq i (1+ i))
      )
      (setq blkNames (reverse blkNames))
      (if (null blkNames)
        (princ "\nSDSZAPZ: No non-Xref block definitions found in selection.")
        (progn
          (setq undoOpen T
                state (list nil 0 0)
          )
          (vla-StartUndoMark sds-undo-doc)
          (foreach bname blkNames
            (setq state (sds:zapz-process-block bname state))
          )
          (setq i 0)
          (while (< i n)
            (entupd (ssname ss i))
            (setq i (1+ i))
          )
          (setq undoOpen nil)
          (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
          (princ
            (strcat
              "\nSDSZAPZ: Flattened "
              (itoa (nth 1 state))
              " block definition(s) and modified "
              (itoa (nth 2 state))
              " internal entity(s) to Z = 0."
            )
          )
        )
      )
    )
  )

  (if oldCmd (setvar "CMDECHO" oldCmd))
  (princ)
)

(princ)
