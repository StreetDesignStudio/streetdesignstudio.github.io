; Street Design Studio — Original AutoLISP Utility
; Spec ID : SDS-R054
; Command : SDSCPYLAY (C:SDSCPYLAY)
; Title   : Copy selected objects to another layout
; Usage   : Run SDSCPYLAY, select objects, and enter the name of the target layout.

(vl-load-com)

(defun sds:cpylay-find-layout (layouts target-name / res cnt i lay found)
  (setq res (vl-catch-all-apply 'vla-Item (list layouts target-name)))
  (if (and res (not (vl-catch-all-error-p res)))
    res
    (progn
      (setq found nil
            cnt   (vl-catch-all-apply 'vla-get-Count (list layouts))
      )
      (if (and (numberp cnt) (> cnt 0))
        (progn
          (setq i 0)
          (while (and (< i cnt) (not found))
            (setq lay (vl-catch-all-apply 'vla-Item (list layouts i)))
            (if (and lay
                     (not (vl-catch-all-error-p lay))
                     (= (strcase (vla-get-Name lay)) (strcase target-name)))
              (setq found lay)
            )
            (setq i (1+ i))
          )
        )
      )
      found
    )
  )
)

(defun C:SDSCPYLAY ( / *error* old-cmdecho undo-flag ss target-name doc layouts
                       target-lay target-blk i ent vla-objs sa copy-res sds-undo-doc)
  (setq sds-undo-doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if undo-flag
      (progn
        (setq undo-flag nil)
        (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
      )
    )
    (if (and (= (type msg) 'STR)
             (not (member (strcase msg) '("FUNCTION CANCELLED" "QUIT / EXIT ABORT" "CONSOLE BREAK"))))
      (princ (strcat "\nError: " msg))
    )
    (princ)
  )

  (vl-load-com)
  (setq old-cmdecho (getvar "CMDECHO")
        undo-flag   nil
  )
  (if old-cmdecho (setvar "CMDECHO" 0))

  (princ "\nSelect objects to copy to another layout: ")
  (setq ss (ssget))
  (cond
    ((or (not ss) (= (sslength ss) 0))
      (princ "\nNo objects selected.")
    )
    (T
      (setq target-name (getstring T "\nEnter target layout name: "))
      (cond
        ((or (not (= (type target-name) 'STR)) (= target-name ""))
          (princ "\nNo target layout name entered.")
        )
        (T
          (setq doc        (vla-get-ActiveDocument (vlax-get-acad-object))
                layouts    (vla-get-Layouts doc)
                target-lay (sds:cpylay-find-layout layouts target-name)
          )
          (if (not target-lay)
            (princ (strcat "\nLayout \"" target-name "\" not found."))
            (progn
              (setq vla-objs nil
                    i        0
              )
              (while (< i (sslength ss))
                (setq ent      (ssname ss i)
                      vla-objs (cons (vlax-ename->vla-object ent) vla-objs)
                      i        (1+ i)
                )
              )
              (setq vla-objs   (reverse vla-objs)
                    sa         (vlax-make-safearray vlax-vbObject (cons 0 (1- (length vla-objs))))
                    target-blk (vla-get-Block target-lay)
              )
              (vlax-safearray-fill sa vla-objs)

              (vla-StartUndoMark sds-undo-doc)
              (setq undo-flag T)
              (setq copy-res (vl-catch-all-apply 'vla-CopyObjects (list doc sa target-blk)))
              (vl-catch-all-apply 'vla-EndUndoMark (list sds-undo-doc))
              (setq undo-flag nil)

              (if (vl-catch-all-error-p copy-res)
                (princ (strcat "\nFailed to copy objects: " (vl-catch-all-error-message copy-res)))
                (princ
                  (strcat
                    "\nCopied " (itoa (length vla-objs))
                    " object(s) to layout \"" (vla-get-Name target-lay) "\"."
                  )
                )
              )
            )
          )
        )
      )
    )
  )

  (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
  (princ)
)

(princ)
