;;; ============================================================
;;; VBUF.LSP  |  v1.0  |  2026-12-19
;;; Place separator and bollard blocks along guidelines
;;;
;;; Commands:
;;;   VBUF     - place from the minimum end clearance at exact spacing
;;;   VBUFMID  - center the complete placement series on each guideline
;;;   VBUFDUMP - print the complete placement plan without changing the drawing
;;;   VBUFCFG  - edit placement, rotation, duplicate, layer and unit settings
;;;
;;; Zicla mode uses 7-foot spacing. K-71 mode uses 24-foot spacing.
;;; Every guideline is planned independently. The complete plan is validated
;;; before one undo-group mutation begins. Existing matching inserts are skipped.
;;;
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.
;;; Native AutoCAD verification is still required before production use.
;;; ============================================================

(vl-load-com)

(if (not (boundp '*VBUF:MODE*)) (setq *VBUF:MODE* "Zicla"))
(if (not (boundp '*VBUF:CUSTOM*)) (setq *VBUF:CUSTOM* 7.0))
(if (not (boundp '*VBUF:ENDCLEAR*)) (setq *VBUF:ENDCLEAR* 2.0))
(if (not (boundp '*VBUF:ROTATION*)) (setq *VBUF:ROTATION* "Tangent"))
(if (not (boundp '*VBUF:TOLERANCE*)) (setq *VBUF:TOLERANCE* 0.01))
(if (not (boundp '*VBUF:UPF*)) (setq *VBUF:UPF* nil))
(if (not (boundp '*VBUF:LAYER*)) (setq *VBUF:LAYER* "SDS-NOPLOT-VBUF"))

(defun vbuf:doc ()
  (vla-get-ActiveDocument (vlax-get-acad-object))
)

(defun vbuf:space (doc)
  ;; CVPORT=1 is paper space. Model tab and MSPACE both target ModelSpace.
  (if (= 1 (getvar "CVPORT"))
    (vla-get-PaperSpace doc)
    (vla-get-ModelSpace doc)
  )
)

(defun vbuf:current-layout ()
  ;; INSERT group 410 is Model while a floating viewport is active.
  (if (= 1 (getvar "CVPORT")) (getvar "CTAB") "Model")
)

(defun vbuf:units-per-foot ( / u)
  (setq u (getvar "INSUNITS"))
  (cond
    ((= u 2) 1.0)
    ((= u 1) 12.0)
    ((and *VBUF:UPF* (> *VBUF:UPF* 0.0)) *VBUF:UPF*)
    (T nil)
  )
)

(defun vbuf:unit-label ( / u)
  (setq u (getvar "INSUNITS"))
  (cond
    ((= u 2) "feet")
    ((= u 1) "inches")
    ((and *VBUF:UPF* (> *VBUF:UPF* 0.0))
     (strcat "custom " (rtos *VBUF:UPF* 2 6) " drawing units/foot"))
    (T "unsupported")
  )
)

(defun vbuf:spacing-feet ()
  (cond
    ((= *VBUF:MODE* "Zicla") 7.0)
    ((= *VBUF:MODE* "K71") 24.0)
    (T *VBUF:CUSTOM*)
  )
)

(defun vbuf:print-settings ( / upf)
  (setq upf (vbuf:units-per-foot))
  (princ "\n==== VBUF SETTINGS ====")
  (princ (strcat "\n  M  Device mode              : " *VBUF:MODE*))
  (princ (strcat "\n  S  Custom spacing           : " (rtos *VBUF:CUSTOM* 2 3) " ft"))
  (princ (strcat "\n  E  Minimum end clearance    : " (rtos *VBUF:ENDCLEAR* 2 3) " ft"))
  (princ (strcat "\n  R  Block rotation           : " *VBUF:ROTATION*))
  (princ (strcat "\n  T  Duplicate tolerance      : " (rtos *VBUF:TOLERANCE* 2 4) " ft"))
  (princ (strcat "\n  U  Units                    : " (vbuf:unit-label)))
  (princ (strcat "\n  L  Successful guideline layer: " *VBUF:LAYER*))
  (if upf
    (princ (strcat "\n     Active spacing           : "
                   (rtos (* upf (vbuf:spacing-feet)) 2 4) " drawing units"))
  )
  (princ "\n  Q  Done")
)

(defun vbuf:settings ( / done kw value text)
  (setq done nil)
  (while (not done)
    (vbuf:print-settings)
    (initget "M S E R T U L Q")
    (setq kw (getkword "\nOption [M/S/E/R/T/U/L/Q] <Q>: "))
    (cond
      ((or (null kw) (= kw "Q")) (setq done T))
      ((= kw "M")
       (initget "Zicla K71 Custom")
       (setq value (getkword (strcat "\nDevice [Zicla/K71/Custom] <" *VBUF:MODE* ">: ")))
       (if value (setq *VBUF:MODE* value))
      )
      ((= kw "S")
       (initget 6)
       (setq value (getreal (strcat "\nCustom spacing in feet <"
                                    (rtos *VBUF:CUSTOM* 2 3) ">: ")))
       (if value (setq *VBUF:CUSTOM* value))
      )
      ((= kw "E")
       (initget 6)
       (setq value (getreal (strcat "\nMinimum end clearance in feet (2 minimum) <"
                                    (rtos *VBUF:ENDCLEAR* 2 3) ">: ")))
       (if value
         (if (< value 2.0)
           (princ "\nEnd clearance cannot be less than 2 feet.")
           (setq *VBUF:ENDCLEAR* value)
         )
       )
      )
      ((= kw "R")
       (initget "Tangent Perpendicular")
       (setq value (getkword (strcat "\nRotation [Tangent/Perpendicular] <"
                                    *VBUF:ROTATION* ">: ")))
       (if value (setq *VBUF:ROTATION* value))
      )
      ((= kw "T")
       (initget 6)
       (setq value (getreal (strcat "\nDuplicate tolerance in feet <"
                                    (rtos *VBUF:TOLERANCE* 2 4) ">: ")))
       (if value (setq *VBUF:TOLERANCE* value))
      )
      ((= kw "U")
       (initget 4)
       (setq value (getreal "\nDrawing units per foot (0 = automatic from INSUNITS): "))
       (if value
         (if (= value 0.0)
           (setq *VBUF:UPF* nil)
           (setq *VBUF:UPF* value)
         )
       )
      )
      ((= kw "L")
       (setq text (getstring T (strcat "\nNon-plot guideline layer <" *VBUF:LAYER* ">: ")))
       (if (/= text "")
         (if (snvalid text)
           (setq *VBUF:LAYER* text)
           (princ "\nThat is not a valid layer name.")
         )
       )
      )
    )
  )
  (princ)
)

(defun c:VBUFCFG ( / *error*)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*")))
      (princ (strcat "\nVBUFCFG error: " msg))
    )
    (princ)
  )
  (vbuf:settings)
  (princ)
)

(defun vbuf:confirm-mode ( / kw value)
  (initget "Zicla K71 Custom Settings")
  (setq kw (getkword (strcat "\nDevice [Zicla/K71/Custom/Settings] <"
                            *VBUF:MODE* ">: ")))
  (if (= kw "Settings")
    (progn
      (vbuf:settings)
      (vbuf:confirm-mode)
    )
    (progn
      (if kw (setq *VBUF:MODE* kw))
      (if (= *VBUF:MODE* "Custom")
        (progn
          (initget 6)
          (setq value (getreal (strcat "\nCustom spacing in feet <"
                                      (rtos *VBUF:CUSTOM* 2 3) ">: ")))
          (if value (setq *VBUF:CUSTOM* value))
        )
      )
      T
    )
  )
)

(defun vbuf:effective-name (obj)
  (if (vlax-property-available-p obj 'EffectiveName)
    (vbuf:must 'vla-get-EffectiveName (list obj) "Effective block name read failed")
    (vbuf:must 'vla-get-Name (list obj) "Block name read failed")
  )
)

(defun vbuf:variant-value (value)
  (if (= (type value) 'VARIANT) (vlax-variant-value value) value)
)

(defun vbuf:must (fn args label / result)
  (setq result (vl-catch-all-apply fn args))
  (if (vl-catch-all-error-p result)
    (error (strcat label ": " (vl-catch-all-error-message result)))
  )
  result
)

(defun vbuf:value-equal (a b / av bv)
  (setq av (vbuf:variant-value a)
        bv (vbuf:variant-value b))
  (cond
    ((and (numberp av) (numberp bv)) (equal (float av) (float bv) 1e-8))
    ((and (= (type av) 'STR) (= (type bv) 'STR)) (= av bv))
    (T (equal av bv))
  )
)

(defun vbuf:dynamic-values (obj / result props prop)
  (setq result '())
  (if (and (vlax-property-available-p obj 'IsDynamicBlock)
           (= (vlax-get obj 'IsDynamicBlock) -1))
    (progn
      (setq props (vlax-invoke obj 'GetDynamicBlockProperties))
      (foreach prop props
        (setq result
          (cons
            (list (strcase (vbuf:must 'vla-get-PropertyName (list prop)
                                     "Dynamic property name read failed"))
                  (vbuf:must 'vla-get-Value (list prop)
                             "Dynamic property value read failed")
                  (= (vbuf:must 'vla-get-ReadOnly (list prop)
                                "Dynamic property read-only flag failed")
                     :vlax-true))
            result
          )
        )
      )
    )
  )
  (reverse result)
)

(defun vbuf:apply-dynamic-values (obj values / props prop row result)
  (setq result T)
  (if values
    (progn
      (setq props (vlax-invoke obj 'GetDynamicBlockProperties))
      (foreach prop props
        (setq row
          (assoc
            (strcase (vbuf:must 'vla-get-PropertyName (list prop)
                                "Inserted dynamic property name read failed"))
            values))
        (if (and row (not (caddr row)))
          (progn
            (if (vl-catch-all-error-p
                  (vl-catch-all-apply 'vla-put-Value (list prop (cadr row))))
              (setq result nil)
            )
            (if (not
                  (vbuf:value-equal
                    (vbuf:must 'vla-get-Value (list prop)
                               "Inserted dynamic property read-back failed")
                    (cadr row)))
              (setq result nil)
            )
          )
        )
      )
    )
  )
  result
)

(defun vbuf:3d-list (value)
  (vlax-safearray->list (vlax-variant-value value))
)

(defun vbuf:sample-info (ent / ed obj doc blocks def name layer sx sy sz dyn)
  (setq ed (entget ent))
  (if (/= (cdr (assoc 0 ed)) "INSERT")
    (error "The sample object is not a block reference.")
  )
  (if (or (> (cond ((cdr (assoc 70 ed))) (1)) 1)
          (> (cond ((cdr (assoc 71 ed))) (1)) 1))
    (error "MINSERT arrays are not supported as the sample block.")
  )
  (setq obj (vlax-ename->vla-object ent))
  (if (and (vlax-property-available-p obj 'HasAttributes)
           (= (vla-get-HasAttributes obj) :vlax-true))
    (error "Attributed block references are not supported in VBUF v1.0.")
  )
  (setq doc (vbuf:doc)
        blocks (vla-get-Blocks doc)
        name (vbuf:effective-name obj)
        def (vl-catch-all-apply 'vla-Item (list blocks name)))
  (if (or (vl-catch-all-error-p def)
          (= (vla-get-IsXRef def) :vlax-true))
    (error "Xrefs and unresolved block definitions cannot be used as the sample.")
  )
  (setq layer (vla-get-Layer obj)
        sx (vla-get-XScaleFactor obj)
        sy (vla-get-YScaleFactor obj)
        sz (vla-get-ZScaleFactor obj)
        dyn (vbuf:dynamic-values obj))
  (list name layer sx sy sz dyn)
)

(defun vbuf:pick-sample ( / pick ent)
  (setq ent nil)
  (while (null ent)
    (setq pick (entsel "\nSelect the separator or bollard block to place <cancel>: "))
    (cond
      ((null pick) (setq ent 'cancel))
      ((/= (cdr (assoc 0 (entget (car pick)))) "INSERT")
       (princ "\nSelect one block reference, not linework or an annotation."))
      (T (setq ent (car pick)))
    )
  )
  (if (= ent 'cancel) nil ent)
)

(defun vbuf:selection ( / implied sample guides i ent kind extra)
  (setq implied (ssget "_I" '((0 . "LINE,LWPOLYLINE,ARC,INSERT")))
        sample nil
        guides (ssadd)
        extra nil)
  (if implied
    (progn
      (setq i 0)
      (while (< i (sslength implied))
        (setq ent (ssname implied i)
              kind (cdr (assoc 0 (entget ent))))
        (if (= kind "INSERT")
          (if sample (setq extra T) (setq sample ent))
          (ssadd ent guides)
        )
        (setq i (1+ i))
      )
      (sssetfirst nil nil)
    )
  )
  (if extra
    (progn
      (princ "\nVBUF: preselect no more than one sample block.")
      nil
    )
    (progn
      (if (null sample) (setq sample (vbuf:pick-sample)))
      (if (and sample (= 0 (sslength guides)))
        (progn
          (princ "\nSelect independent guideline lines, polylines or arcs: ")
          (setq guides (ssget '((0 . "LINE,LWPOLYLINE,ARC"))))
        )
      )
      (if (and sample guides (> (sslength guides) 0))
        (list sample guides)
        nil
      )
    )
  )
)

(defun vbuf:layer-locked-p (name / rec flags)
  (setq rec (tblsearch "LAYER" name)
        flags (if rec (cdr (assoc 70 rec)) 0))
  (= 4 (logand 4 flags))
)

(defun vbuf:straight-two-vertex-p (ent / ed result pair)
  (setq ed (entget ent)
        result (and (= (cdr (assoc 0 ed)) "LWPOLYLINE")
                    (= (cdr (assoc 90 ed)) 2)))
  (if result
    (foreach pair ed
      (if (and (= (car pair) 42) (not (equal (cdr pair) 0.0 1e-12)))
        (setq result nil)
      )
    )
  )
  (or (= (cdr (assoc 0 ed)) "LINE") result)
)

(defun vbuf:start-distances (length spacing endclear / result d eps)
  (setq result '()
        eps 1e-8)
  (if (equal length (* 2.0 endclear) eps)
    (list (/ length 2.0))
    (progn
      (setq d endclear)
      (while (<= d (+ (- length endclear) eps))
        (setq result (cons d result)
              d (+ d spacing))
      )
      (if result (reverse result) (list (/ length 2.0)))
    )
  )
)

(defun vbuf:mid-distances (length spacing endclear / count span pad result i)
  (setq count (1+ (fix (/ (max 0.0 (- length (* 2.0 endclear))) spacing))))
  (if (< count 1) (setq count 1))
  (setq span (* (1- count) spacing)
        pad (/ (- length span) 2.0)
        result '()
        i 0)
  (while (< i count)
    (setq result (cons (+ pad (* i spacing)) result)
          i (1+ i))
  )
  (reverse result)
)

(defun vbuf:curve-length (ent / result)
  (setq result
    (vl-catch-all-apply
      'vlax-curve-getDistAtParam
      (list ent (vlax-curve-getEndParam ent))))
  (if (or (vl-catch-all-error-p result) (not (numberp result)))
    (error "A selected guideline is not a supported planar curve.")
  )
  result
)

(defun vbuf:tangent-angle (ent dist / param deriv angle)
  (setq param (vl-catch-all-apply 'vlax-curve-getParamAtDist (list ent dist)))
  (if (vl-catch-all-error-p param)
    (error "Could not evaluate a guideline distance.")
  )
  (setq deriv (vl-catch-all-apply 'vlax-curve-getFirstDeriv (list ent param)))
  (if (or (vl-catch-all-error-p deriv)
          (equal (distance '(0.0 0.0 0.0) deriv) 0.0 1e-12))
    (error "Could not evaluate the guideline tangent.")
  )
  (setq angle (atan (cadr deriv) (car deriv)))
  (if (= *VBUF:ROTATION* "Perpendicular")
    (setq angle (+ angle (/ pi 2.0)))
  )
  (while (< angle 0.0) (setq angle (+ angle (* 2.0 pi))))
  (while (>= angle (* 2.0 pi)) (setq angle (- angle (* 2.0 pi))))
  angle
)

(defun vbuf:existing-inserts (name / ent ed obj layout result point)
  (setq ent (entnext)
        layout (vbuf:current-layout)
        result '())
  (while ent
    (setq ed (entget ent))
    (if (and (= (cdr (assoc 0 ed)) "INSERT")
             (= (cdr (assoc 410 ed)) layout))
      (progn
        (setq obj
          (vbuf:must 'vlax-ename->vla-object (list ent)
                     "Existing block reference conversion failed"))
        (if (= (strcase (vbuf:effective-name obj)) (strcase name))
          (progn
            (setq point
              (vbuf:3d-list
                (vbuf:must 'vla-get-InsertionPoint (list obj)
                           "Existing insertion point read failed")))
            (setq result (cons (list ent point) result))
          )
        )
      )
    )
    (setq ent (entnext ent))
  )
  result
)

(defun vbuf:duplicate (point existing tolerance / row hit)
  (setq hit nil)
  (foreach row existing
    (if (<= (distance point (cadr row)) tolerance)
      (setq hit (car row))
    )
  )
  hit
)

(defun vbuf:curve-plan (ent centered upf spacing endclear existing tolerance
                         / ed handle layer length feet distances records dist point angle dup auto-center)
  (setq ed (entget ent)
        handle (cdr (assoc 5 ed))
        layer (cdr (assoc 8 ed)))
  (if (vbuf:layer-locked-p layer)
    (error (strcat "Guideline " handle " is on locked layer " layer "."))
  )
  (setq length (vbuf:curve-length ent)
        feet (/ length upf))
  (if (< feet (- 4.0 1e-8))
    (error (strcat "Guideline " handle " is shorter than the 4-foot minimum."))
  )
  (if (< length (* 2.0 endclear))
    (error (strcat "Guideline " handle " cannot hold the required end clearances."))
  )
  (setq auto-center
    (and (not centered)
         (= *VBUF:MODE* "Zicla")
         (vbuf:straight-two-vertex-p ent)
         (> feet 7.0)
         (< feet 9.0)))
  (setq distances
    (if (or centered auto-center)
      (vbuf:mid-distances length spacing endclear)
      (vbuf:start-distances length spacing endclear)))
  (setq records '())
  (foreach dist distances
    (setq point (vl-catch-all-apply 'vlax-curve-getPointAtDist (list ent dist)))
    (if (vl-catch-all-error-p point)
      (error (strcat "Could not compute a point on guideline " handle "."))
    )
    (setq angle (vbuf:tangent-angle ent dist)
          dup (vbuf:duplicate point existing tolerance)
          records (cons (list ent handle length dist point angle dup auto-center) records))
    ;; Reserve accepted points immediately so overlapping selected guidelines
    ;; cannot plan a second insert at the same location.
    (if (null dup)
      (setq existing (cons (list 'planned point) existing))
    )
  )
  (list (reverse records) existing)
)

(defun vbuf:build-plan (sample guides centered / info upf spacing endclear tolerance existing plan i ent bundle records)
  (setq info (vbuf:sample-info sample)
        upf (vbuf:units-per-foot))
  (if (null upf)
    (error "INSUNITS is not feet or inches. Set explicit drawing-units per foot in VBUFCFG."))
  (setq spacing (* upf (vbuf:spacing-feet))
        endclear (* upf *VBUF:ENDCLEAR*)
        tolerance (* upf *VBUF:TOLERANCE*))
  (if (or (<= spacing 0.0) (< *VBUF:ENDCLEAR* 2.0) (<= tolerance 0.0))
    (error "Spacing, end clearance or duplicate tolerance is invalid."))
  (setq existing (vbuf:existing-inserts (car info))
        plan '()
        i 0)
  (while (< i (sslength guides))
    (setq ent (ssname guides i)
          bundle (vbuf:curve-plan ent centered upf spacing endclear existing tolerance)
          records (car bundle)
          existing (cadr bundle)
          plan (append plan records)
          i (1+ i))
  )
  (list info plan upf spacing endclear tolerance existing)
)

(defun vbuf:ensure-layer (doc / layers layer result)
  (setq layers (vla-get-Layers doc)
        layer (vl-catch-all-apply 'vla-Item (list layers *VBUF:LAYER*)))
  (if (vl-catch-all-error-p layer)
    (setq layer (vla-Add layers *VBUF:LAYER*))
  )
  (vla-put-Color layer 1)
  (if (not (vlax-property-available-p layer 'Plottable T))
    (error "This AutoCAD host does not expose the layer Plottable property."))
  (vla-put-Plottable layer :vlax-false)
  (setq result
    (and (= (vla-get-Color layer) 1)
         (= (vla-get-Plottable layer) :vlax-false)))
  (if (not result)
    (error "The red non-plot guideline layer did not verify."))
  layer
)

(defun vbuf:insert-one (space info record / name layer sx sy sz dyn point angle obj readpoint)
  (setq name (nth 0 info)
        layer (nth 1 info)
        sx (nth 2 info)
        sy (nth 3 info)
        sz (nth 4 info)
        dyn (nth 5 info)
        point (nth 4 record)
        angle (nth 5 record))
  (setq obj
    (vl-catch-all-apply
      'vla-InsertBlock
      (list space (vlax-3d-point point) name sx sy sz angle)))
  (if (vl-catch-all-error-p obj)
    (error (strcat "Block insertion failed: " (vl-catch-all-error-message obj))))
  (vbuf:must 'vla-put-Layer (list obj layer) "Inserted block layer write failed")
  (if (not (vbuf:apply-dynamic-values obj dyn))
    (error "A dynamic block property did not read back after insertion."))
  (setq readpoint
    (vbuf:3d-list
      (vbuf:must 'vla-get-InsertionPoint (list obj)
                 "Inserted block point read-back failed")))
  (if (not
        (and (= (strcase (vbuf:effective-name obj)) (strcase name))
             (= (vbuf:must 'vla-get-Layer (list obj)
                           "Inserted block layer read-back failed") layer)
             (equal (vbuf:must 'vla-get-XScaleFactor (list obj)
                               "Inserted X scale read-back failed") sx 1e-9)
             (equal (vbuf:must 'vla-get-YScaleFactor (list obj)
                               "Inserted Y scale read-back failed") sy 1e-9)
             (equal (vbuf:must 'vla-get-ZScaleFactor (list obj)
                               "Inserted Z scale read-back failed") sz 1e-9)
             (equal readpoint point 1e-8)
             (equal (vbuf:must 'vla-get-Rotation (list obj)
                               "Inserted rotation read-back failed") angle 1e-8)))
    (error "Inserted block identity, layer, scale, point or rotation did not read back."))
  obj
)

(defun vbuf:move-guides (guides / i ent obj)
  (setq i 0)
  (while (< i (sslength guides))
    (setq ent (ssname guides i)
          obj (vbuf:must 'vlax-ename->vla-object (list ent)
                         "Guideline object conversion failed"))
    (vbuf:must 'vla-put-Layer (list obj *VBUF:LAYER*)
               "Guideline layer write failed")
    (if (/= (vbuf:must 'vla-get-Layer (list obj)
                       "Guideline layer read-back failed")
            *VBUF:LAYER*)
      (error "A successful guideline layer move did not read back."))
    (setq i (1+ i))
  )
  T
)

(defun vbuf:rollback (undo-open / ended undone)
  (if (not undo-open)
    T
    (progn
      (setq ended (vl-catch-all-apply 'command-s (list "_.UNDO" "_End")))
      (if (vl-catch-all-error-p ended)
        (strcat "could not close the undo group ("
                (vl-catch-all-error-message ended) ")")
        (progn
          ;; Closing a group is not rollback. Also verify AutoCAD accepts the
          ;; UNDO of the grouped edit before reporting that recovery succeeded.
          (setq undone (vl-catch-all-apply 'command-s (list "_.UNDO" "1")))
          (if (vl-catch-all-error-p undone)
            (strcat "the undo group closed, but UNDO 1 failed ("
                    (vl-catch-all-error-message undone) ")")
            T
          )
        )
      )
    )
  )
)

(defun vbuf:commit (built guides / doc space result layer record made duplicates
                                  old-cmdecho undo-open started ended rollback-result failure)
  (setq doc (vbuf:doc)
        space (vbuf:space doc)
        made 0
        duplicates 0
        old-cmdecho (getvar "CMDECHO")
        undo-open nil)
  (setvar "CMDECHO" 0)
  (setq started (vl-catch-all-apply 'command-s (list "_.UNDO" "_Begin")))
  (if (vl-catch-all-error-p started)
    (progn
      (setvar "CMDECHO" old-cmdecho)
      (error (strcat "VBUF could not start its undo group: "
                     (vl-catch-all-error-message started)))
    )
  )
  (setq undo-open T)
  (setq result
    (vl-catch-all-apply
      (function
        (lambda ( / )
          (setq layer (vbuf:ensure-layer doc))
          (foreach record (cadr built)
            (if (nth 6 record)
              (setq duplicates (1+ duplicates))
              (progn
                (vbuf:insert-one space (car built) record)
                (setq made (1+ made))
              )
            )
          )
          (vbuf:move-guides guides)
          T
        )
      )
    )
  )
  (if (vl-catch-all-error-p result)
    (progn
      (setq failure (vl-catch-all-error-message result)
            rollback-result (vbuf:rollback undo-open)
            undo-open nil)
      (setvar "CMDECHO" old-cmdecho)
      (if (eq rollback-result T)
        (error (strcat "VBUF rolled back: " failure))
        (error (strcat "VBUF failed: " failure
                       ". ROLLBACK NOT VERIFIED: " rollback-result
                       ". Stop and inspect the drawing before continuing."))
      )
    )
  )
  (setq ended (vl-catch-all-apply 'command-s (list "_.UNDO" "_End")))
  (if (vl-catch-all-error-p ended)
    (progn
      (setq failure (strcat "the undo group could not close ("
                            (vl-catch-all-error-message ended) ")")
            rollback-result (vbuf:rollback undo-open)
            undo-open nil)
      (setvar "CMDECHO" old-cmdecho)
      (if (eq rollback-result T)
        (error (strcat "VBUF rolled back after " failure))
        (error (strcat "VBUF failed because " failure
                       ". ROLLBACK NOT VERIFIED: " rollback-result
                       ". Stop and inspect the drawing before continuing."))
      )
    )
  )
  (setq undo-open nil)
  (setvar "CMDECHO" old-cmdecho)
  (list made duplicates)
)

(defun vbuf:print-dynamic (values / row)
  (if values
    (progn
      (princ "\n  Dynamic properties:")
      (foreach row values
        (princ (strcat "\n    " (car row) " = "
                       (vl-princ-to-string (vbuf:variant-value (cadr row)))
                       (if (caddr row) " [read-only]" "")))
      )
    )
    (princ "\n  Dynamic properties: none")
  )
)

(defun vbuf:dump-plan (built / info plan upf record point)
  (setq info (car built)
        plan (cadr built)
        upf (nth 2 built))
  (princ "\n================ VBUFDUMP (READ ONLY) ================")
  (princ (strcat "\nBlock: " (car info)
                 "  Layer: " (cadr info)
                 "  Units: " (vbuf:unit-label)
                 "  Mode: " *VBUF:MODE*
                 "  Spacing: " (rtos (/ (nth 3 built) upf) 2 3) " ft"))
  (vbuf:print-dynamic (nth 5 info))
  (foreach record plan
    (setq point (nth 4 record))
    (princ
      (strcat
        "\n  " (cdr (assoc 0 (entget (car record))))
        " handle=" (nth 1 record)
        " length=" (rtos (/ (nth 2 record) upf) 2 3) " ft"
        " distance=" (rtos (/ (nth 3 record) upf) 2 3) " ft"
        " point=(" (rtos (car point) 2 4) "," (rtos (cadr point) 2 4) ","
                    (rtos (caddr point) 2 4) ")"
        " tangent/rotation=" (rtos (* (/ (nth 5 record) pi) 180.0) 2 3) " deg"
        (if (nth 6 record)
          (if (eq (nth 6 record) 'planned)
            "  DUPLICATE planned-position"
            (strcat "  DUPLICATE handle=" (cdr (assoc 5 (entget (nth 6 record)))))
          )
          "  PLACE")
        (if (nth 7 record) "  centered-short-run" "")
      )
    )
  )
  (princ (strcat "\nPlanned positions: " (itoa (length plan)) ". Nothing changed."))
)

(defun vbuf:run (centered dump / selected built result)
  (if (vbuf:confirm-mode)
    (progn
      (setq selected (vbuf:selection))
      (if (null selected)
        (princ "\nVBUF: cancelled; nothing changed.")
        (progn
          (setq built (vbuf:build-plan (car selected) (cadr selected) centered))
          (if dump
            (vbuf:dump-plan built)
            (progn
              (setq result (vbuf:commit built (cadr selected)))
              (princ
                (strcat "\nVBUF complete. " (itoa (car result)) " inserted, "
                        (itoa (cadr result)) " duplicate position(s) skipped, "
                        (itoa (sslength (cadr selected))) " independent guideline(s) moved to "
                        *VBUF:LAYER* "."))
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun c:VBUF ( / *error*)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*")))
      (princ (strcat "\nVBUF error: " msg))
    )
    (princ)
  )
  (vbuf:run nil nil)
  (princ)
)

(defun c:VBUFMID ( / *error*)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*")))
      (princ (strcat "\nVBUFMID error: " msg))
    )
    (princ)
  )
  (vbuf:run T nil)
  (princ)
)

(defun c:VBUFDUMP ( / *error* centered kw)
  (defun *error* (msg)
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*EXIT*")))
      (princ (strcat "\nVBUFDUMP error: " msg))
    )
    (princ)
  )
  (initget "Start Mid")
  (setq kw (getkword "\nPlan alignment [Start/Mid] <Start>: ")
        centered (= kw "Mid"))
  (vbuf:run centered T)
  (princ)
)

(princ "\nVBUF.lsp v1.0 loaded -- Type VBUF, VBUFMID, VBUFDUMP or VBUFCFG.")
(princ)
