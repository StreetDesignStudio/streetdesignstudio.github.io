;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSDBLKCNT — Count dynamic blocks grouped by EffectiveName and Visibility state
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:dblkc-to-list (val / unwrapped)
  (cond
    ((null val) nil)
    ((= (type val) 'LIST) val)
    ((= (type val) 'VARIANT)
     (setq unwrapped (vl-catch-all-apply 'vlax-variant-value (list val)))
     (if (vl-catch-all-error-p unwrapped)
       nil
       (sds:dblkc-to-list unwrapped)
     )
    )
    ((= (type val) 'SAFEARRAY)
     (if (>= (vlax-safearray-get-u-bound val 1) (vlax-safearray-get-l-bound val 1))
       (vlax-safearray->list val)
       nil
     )
    )
    (T nil)
  )
)

(defun sds:dblkc-val->str (val / unwrapped)
  (if (= (type val) 'VARIANT)
    (progn
      (setq unwrapped (vl-catch-all-apply 'vlax-variant-value (list val)))
      (if (vl-catch-all-error-p unwrapped)
        ""
        (sds:dblkc-val->str unwrapped)
      )
    )
    (cond
      ((= (type val) 'STR)  val)
      ((= (type val) 'INT)  (itoa val))
      ((= (type val) 'REAL) (rtos val 2 4))
      (T "")
    )
  )
)

(defun sds:dblkc-eff-name (en obj / res ed)
  (setq res (vl-catch-all-apply 'vlax-get (list obj 'EffectiveName)))
  (if (and (not (vl-catch-all-error-p res)) (= (type res) 'STR) (/= res ""))
    res
    (progn
      (setq ed (entget en))
      (if ed (cdr (assoc 2 ed)) "")
    )
  )
)

(defun sds:dblkc-vis-state (obj / rawProps propList found prop pName pVal sVal)
  (setq rawProps (vl-catch-all-apply 'vlax-invoke (list obj 'GetDynamicBlockProperties))
        found    nil
  )
  (if (not (vl-catch-all-error-p rawProps))
    (progn
      (setq propList (sds:dblkc-to-list rawProps))
      (foreach prop propList
        (if (null found)
          (progn
            (setq pName (vl-catch-all-apply 'vlax-get (list prop 'PropertyName)))
            (if (and (not (vl-catch-all-error-p pName))
                     (= (type pName) 'STR)
                     (wcmatch (strcase pName) "*VISIBILITY*")
                )
              (progn
                (setq pVal (vl-catch-all-apply 'vlax-get (list prop 'Value)))
                (if (not (vl-catch-all-error-p pVal))
                  (progn
                    (setq sVal (sds:dblkc-val->str pVal))
                    (if (/= sVal "")
                      (setq found sVal)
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
  (if found found "Standard")
)

(defun C:SDSDBLKCNT ( / *error* old-ce ss idx cnt en obj effName visState
                        key hit tally sorted entry total)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*"))
        )
      (princ (strcat "\nSDSDBLKCNT error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO"))
  (setvar "CMDECHO" 0)

  (princ "\nSelect blocks to count: ")
  (setq ss (ssget '((0 . "INSERT"))))
  (if (null ss)
    (princ "\nSDSDBLKCNT: No blocks selected.")
    (progn
      (setq idx   0
            cnt   (sslength ss)
            tally nil
            total 0
      )
      (while (< idx cnt)
        (setq en  (ssname ss idx)
              obj (vl-catch-all-apply 'vlax-ename->vla-object (list en))
        )
        (if (and (not (vl-catch-all-error-p obj)) obj)
          (progn
            (setq effName  (sds:dblkc-eff-name en obj)
                  visState (sds:dblkc-vis-state obj)
                  key      (strcat effName " [" visState "]")
                  hit      (assoc key tally)
            )
            (if hit
              (setq tally (subst (cons key (1+ (cdr hit))) hit tally))
              (setq tally (cons (cons key 1) tally))
            )
            (setq total (1+ total))
          )
        )
        (setq idx (1+ idx))
      )
      (setq sorted
        (vl-sort
          tally
          (function
            (lambda (a b)
              (< (strcase (car a)) (strcase (car b)))
            )
          )
        )
      )
      (princ "\n--- Dynamic Block Count ---")
      (foreach entry sorted
        (princ (strcat "\n  " (car entry) " : " (itoa (cdr entry))))
      )
      (princ (strcat "\nTotal blocks counted: " (itoa total)))
    )
  )

  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
