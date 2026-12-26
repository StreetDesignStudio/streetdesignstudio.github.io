;;; CB.lsp
;;;
;;; Copies a selected block reference under a new block name, so it
;;; can be edited without changing the other inserts.
;;;
;;; Use it: Make one insert of a block different without changing the
;;; others.
;;;
;;; Command: CB
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun EE:blk-pick (verb / e ed lay done)
  (setq done nil e nil)
  (while (not done)
    (setvar "ERRNO" 0)
    (setq e (car (entsel (strcat "\nSelect block reference to " verb ": "))))
    (cond
      ((and (null e) (= (getvar "ERRNO") 7)) (princ "\nNothing there, try again."))
      ((null e) (setq done T))
      ((/= (cdr (assoc 0 (setq ed (entget e)))) "INSERT")
       (princ "\nThat is not a block reference.") (setq e nil))
      ((and (setq lay (tblsearch "LAYER" (cdr (assoc 8 ed))))
            (= 4 (logand 4 (cdr (assoc 70 lay)))))
       (princ "\nThat block is on a locked layer.") (setq e nil))
      (T (setq done T))
    )
  )
  e
)

(defun EE:blk-newname (old / base n def new)
  (setq base (vl-string-left-trim "*" old) n 0)
  (while (tblsearch "BLOCK" (setq def (strcat base "_" (itoa (setq n (1+ n)))))))
  (setq new nil)
  (while (null new)
    (setq new (getstring T (strcat "\nNew block name <" def ">: ")))
    (cond
      ((= new "") (setq new def))
      ((not (snvalid new)) (princ "\nThat name is not valid.") (setq new nil))
      ((tblsearch "BLOCK" new) (princ "\nA block with that name already exists.") (setq new nil))
    )
  )
  new
)

(defun EE:blk-clonedef (doc old new / app ver dbx srcblks tmpblks item)
  (setq app (vlax-get-acad-object))
  (setq ver (atoi (getvar "ACADVER")))
  (setq dbx
    (vl-catch-all-apply 'vla-GetInterfaceObject
      (list app (if (< ver 16) "ObjectDBX.AxDbDocument" (strcat "ObjectDBX.AxDbDocument." (itoa ver))))))
  (if (or (null dbx) (vl-catch-all-error-p dbx))
    (progn (princ "\nCould not open a temporary drawing database.") nil)
    (progn
      (setq srcblks (vla-get-Blocks doc) tmpblks (vla-get-Blocks dbx))
      (setq item
        (vl-catch-all-apply
          (function
            (lambda ( / copied)
              (vlax-invoke doc 'CopyObjects (list (vla-item srcblks old)) tmpblks)
              (setq copied
                (if (wcmatch old "`**")
                  (vla-item tmpblks (1- (vla-get-Count tmpblks)))
                  (vla-item tmpblks old)))
              (vla-put-Name copied new)
              (vlax-invoke dbx 'CopyObjects (list copied) srcblks)
              T
            )
          )
        )
      )
      (vlax-release-object dbx)
      (if (vl-catch-all-error-p item)
        (progn (princ (strcat "\nBlock copy failed: " (vl-catch-all-error-message item))) nil)
        T
      )
    )
  )
)

(defun EE:blk-copyrename (copyp / e obj doc old new dyn vals def)
  (if (setq e (EE:blk-pick (if copyp "copy under a new name" "rename")))
    (progn
      (setq doc (vla-get-ActiveDocument (vlax-get-acad-object))
            obj (vlax-ename->vla-object e))
      (setq old (if (vlax-property-available-p obj 'EffectiveName)
                  (vla-get-EffectiveName obj)
                  (vla-get-Name obj)))
      (setq new (EE:blk-newname old))
      (if (EE:blk-clonedef doc old new)
        (progn
          (if copyp (setq obj (vla-Copy obj)))
          (setq dyn (and (vlax-property-available-p obj 'IsDynamicBlock)
                         (= (vla-get-IsDynamicBlock obj) :vlax-true)))
          (if dyn
            (setq vals (mapcar 'vla-get-Value (vlax-invoke obj 'GetDynamicBlockProperties)))
          )
          (vla-put-Name obj new)
          (if dyn
            (mapcar
              (function
                (lambda (p v)
                  (if (/= (strcase (vla-get-PropertyName p)) "ORIGIN")
                    (vl-catch-all-apply 'vla-put-Value (list p v))
                  )
                )
              )
              (vlax-invoke obj 'GetDynamicBlockProperties)
              vals
            )
          )
          (setq def (vla-item (vla-get-Blocks doc) new))
          (if (= (vla-get-IsXRef def) :vlax-true) (vl-catch-all-apply 'vla-Reload (list def)))
          (if copyp
            (progn
              (sssetfirst nil (ssadd (vlax-vla-object->ename obj)))
              (princ (strcat "\nCopied as block " new ". Move the selected copy into place."))
            )
            (princ (strcat "\nReference now uses block " new "."))
          )
        )
      )
    )
  )
  (princ)
)

(defun c:CB ( / *error*)
  (defun *error* (msg)
    (if (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*"))
      (princ (strcat "\nCB error: " msg)))
    (princ))
  (EE:blk-copyrename T)
)

(princ "\nCB loaded. Type CB to run it.")
(princ)
