;; layer-manager.lsp - Batch Layer Management
;; Compatible with: GSTARCAD, AutoCAD, ZWCAD, BricsCAD
;; Commands: LFREEZE, LTHAW, LLOCK, LUNLOCK
;; Tutorials: https://www.gstarcad.net/tutorials/

(defun c:LFREEZE (/ layer)
  (setq layer (getstring "\nEnter layer name to freeze (or * for all): "))
  (command "_-LAYER" "F" layer "" "")
  (princ (strcat "\nLayer " layer " frozen."))
  (princ)
)

(defun c:LTHAW (/ layer)
  (setq layer (getstring "\nEnter layer name to thaw (or * for all): "))
  (command "_-LAYER" "T" layer "" "")
  (princ (strcat "\nLayer " layer " thawed."))
  (princ)
)

(defun c:LLOCK (/ layer)
  (setq layer (getstring "\nEnter layer name to lock: "))
  (command "_-LAYER" "LO" layer "" "")
  (princ (strcat "\nLayer " layer " locked."))
  (princ)
)

(princ "\nLayer Manager loaded. Commands: LFREEZE, LTHAW, LLOCK, LUNLOCK")
(princ)
