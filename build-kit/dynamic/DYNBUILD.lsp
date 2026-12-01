;;; DYNBUILD.LSP | v7.0 | 2026-12-01
;;; Dynamic-family build kit, plan revision 2; READY FOR AUTOCAD ACCEPTANCE.
;;; CHANGELOG v7: typed property readback; transactional swaps; quoted CSV;
;;; bounded cleanup; source/session protection. This is not a completed library.
;;; COMMANDS: DYNTEST, DYNBUILD, DYNONE, DYNSWAP.
;;; REQUIRES: Windows AutoCAD 2018+; live AutoCAD acceptance remains required.
;;;
;;; Unzip DYNBUILD.zip into one folder, open DYNAMIC-SOURCE.dwg, APPLOAD this file, then run:
;;;   DYNTEST    builds four samples (continental crosswalk, lane word, loop detector, signal standard)
;;;   DYNBUILD   builds every family listed in the drawing
;;;   DYNONE     builds one family by name
;;; Each run appends DYNBUILD.log beside the drawing, one final PASS or FAIL line per family.
;;; Save the drawing as DYNAMIC-LIBRARY.dwg and send it back with the log.
;;;
;;;   DYNSWAP    in any plan drawing: replaces the static blocks listed in DYNAMIC-FAMILY-MAP.csv with
;;;              the dynamic block, at the same point, rotation, scale and layer, in the right state.
;;;              It asks once for DYNAMIC-LIBRARY.dwg. Appends DYNSWAP.log beside the drawing.
;;;              Existing dynamic settings, attributes and unmapped dimensions are retained.
;;;              Originals are erased only after replacement state and transform readback.
;;;
;;; What each family gets (all about the base point at 0,0):
;;;   - Families from the LA plan drawings keep their master block as drawn (states, flips, stretches,
;;;     setbacks). The other members are added as new visibility states.
;;;   - Other families: one visibility state per member, a rotation grip at the base point.
;;;   - Crosswalks and the green bike crossing: a length grip repeats the bars or dashes, a width grip
;;;     sets the crosswalk or lane width. Continental (2 ft bar, 3 ft gap) is the default crosswalk.
;;;   - Markings carry their condition by layer, so they have no condition states.
;;;   - The block description names the standard (Properties, Insert dialog).

(vl-load-com)
(if (not (boundp '*sss-log*)) (setq *sss-log* nil))
(if (not (boundp '*sss-library*)) (setq *sss-library* nil))

;; ---------------------------------------------------------------- utilities
(defun sss:log (msg / result)
  (princ (strcat "\nDYN: " msg))
  (if *sss-log*
    (progn
      (setq result (vl-catch-all-apply 'write-line (list msg *sss-log*)))
      (if (vl-catch-all-error-p result) (princ "\nDYN: log write failed; console output retained."))))
  msg)

(defun sss:finish (/ n)
  ;; answer any prompt a release adds (grip counts, action locations) with its default
  (setq n 0)
  (while (and (> (getvar "CMDACTIVE") 0) (< n 12))
    (command "")
    (setq n (1+ n)))
  n)

(defun sss:cmd (args / r n)
  (setq r (vl-catch-all-apply 'vl-cmdf (sss:command-points args)))
  (setq n (sss:finish))
  (cond ((vl-catch-all-error-p r)
         (setq *sss-build-failed* t)
         (sss:log (strcat "    error in " (vl-princ-to-string (car args)) ": " (vl-catch-all-error-message r)))
         nil)
        ((or (not r) (> (getvar "CMDACTIVE") 0)) (setq *sss-build-failed* t) (sss:log (strcat "    " (vl-princ-to-string (car args)) " was refused")) nil)
        (t (if (> n 0) (sss:log (strcat "    " (car args) ": " (itoa n) " extra prompt(s) took the default")))
           t)))

(defun sss:layer (name)
  (if (not (tblsearch "LAYER" name))
    (entmake (list '(0 . "LAYER") '(100 . "AcDbSymbolTableRecord") '(100 . "AcDbLayerTableRecord")
                   (cons 2 name) '(70 . 0) '(62 . 7) '(6 . "Continuous"))))
  name)

(defun sss:wild (s)
  ;; escape wildcard characters for a selection filter
  (vl-list->string
    (apply 'append (mapcar '(lambda (c) (if (member c '(35 64 46 42 63 126 91 93 96 44)) (list 96 c) (list c)))
                           (vl-string->list s)))))

(defun sss:sel (flt / ss)
  ;; objects in the current space (the Block Editor included) matching a filter
  (cond ((setq ss (ssget "_A" flt)) ss)
        ((setq ss (ssget "_X" flt)) ss)
        (t nil)))

(defun sss:ss+ (a b / i)
  (cond ((null a) b) ((null b) a)
        (t (setq i 0) (repeat (sslength b) (ssadd (ssname b i) a) (setq i (1+ i))) a)))

;; the parameter a BPARAMETER call just made: the new Block Editor object whose type names a parameter.
;; Block Editor objects live inside the block, so the search uses the editor's own space ("_A"), not "_X".
(defun sss:ents (/ ss i out)
  (setq out '())
  (if (setq ss (ssget "_A"))
    (progn (setq i 0) (repeat (sslength ss) (setq out (cons (ssname ss i) out) i (1+ i)))))
  out)

(defun sss:param (before / found e)
  (foreach e (sss:ents)
    (if (and (not (member e before)) (wcmatch (strcase (cdr (assoc 0 (entget e)))) "*PARAMETER*"))
      (setq found e)))
  (if (null found) (sss:log "    WARN parameter not found after BPARAMETER"))
  found)

(defun sss:make-param (args / before)
  (setq before (sss:ents))
  (sss:cmd args)
  (sss:param before))

;; one build step: an error is logged and the build goes on, so the block is always saved
(defun sss:step (label fn / r)
  (setq r (vl-catch-all-apply fn nil))
  (if (vl-catch-all-error-p r)
    (progn (setq *sss-build-failed* t) (sss:log (strcat "    STEP " label " stopped: " (vl-catch-all-error-message r))) (sss:finish) nil)
    r))

(defun sss:unwrap (value)
  (cond ((= (type value) 'VARIANT) (sss:unwrap (vlax-variant-value value)))
        ((= (type value) 'SAFEARRAY)
         (if (< (vlax-safearray-get-u-bound value 1) (vlax-safearray-get-l-bound value 1)) nil
           (mapcar 'sss:unwrap (vlax-safearray->list value))))
        (t value)))

(defun sss:value-equal (left right)
  (cond ((and (numberp left) (numberp right)) (equal left right 1e-8))
        ((and (listp left) (listp right)) (equal left right 1e-8))
        (t (equal left right))))

(defun sss:restore-vars (saved / pair result)
  (foreach pair saved
    (setq result (vl-catch-all-apply 'setvar (list (car pair) (cdr pair))))
    (if (vl-catch-all-error-p result) (princ (strcat "\nDYN: could not restore " (car pair)))))
  nil)

(defun sss:close-log ()
  (if *sss-log* (vl-catch-all-apply 'close (list *sss-log*)))
  (setq *sss-log* nil))

(defun sss:undo-end (doc undoopen / result)
  (if undoopen
    (progn
      (setq result (vl-catch-all-apply 'vla-EndUndoMark (list doc)))
      (if (vl-catch-all-error-p result) (princ "\nDYN: could not close the undo group; review UNDO state."))))
  nil)

(defun sss:command-points (args / out value)
  ;; Suppress running snaps for explicit points without changing OSMODE.
  (foreach value args
    (if (or (equal value "0,0")
            (and (listp value) (= (length value) 3)
                 (numberp (car value)) (numberp (cadr value)) (numberp (caddr value))))
      (setq out (cons value (cons "_non" out)))
      (setq out (cons value out))))
  (reverse out))

(defun sss:matching-props (obj pattern / matches property)
  (foreach property (vlax-invoke obj 'GetDynamicBlockProperties)
    (if (wcmatch (strcase (vla-get-PropertyName property)) pattern)
      (setq matches (cons property matches))))
  (reverse matches))

(defun sss:prop-readback (obj pattern expected optional / matches)
  (setq matches (sss:matching-props obj pattern))
  (cond ((null matches) optional)
        ((= (length matches) 1) (sss:value-equal expected (sss:unwrap (vla-get-Value (car matches)))))
        (t nil)))

(defun sss:set-flip (obj value / matches)
  (setq matches (sss:matching-props obj "FLIP*"))
  (if (null matches) (= value 0)
    (and (= (length matches) 1) (sss:set-prop obj "FLIP*" value))))

(defun sss:swap-cleanup (original replacement / present result)
  ;; Never remove the candidate if the original is erased or cannot be read.
  (if replacement
    (progn
      (setq present (vl-catch-all-apply 'vlax-erased-p (list original)))
      (if (and (not (vl-catch-all-error-p present)) (not present))
        (progn
          (setq result (vl-catch-all-apply 'vla-Delete (list replacement)))
          (if (vl-catch-all-error-p result)
            (sss:log "  REVIEW: original retained; temporary replacement could not be removed.")))
        (sss:log "  REVIEW: replacement retained because original erasure cannot be reversed safely.")))))

(defun sss:swap-one (doc original row / dyn state scale flip result verified property wanted data)
  (setq dyn (nth 1 row) state (nth 2 row) scale (atof (nth 4 row)) flip (atoi (nth 3 row))
        *sss-swap-original* original *sss-swap-new* nil
        data (entget (vlax-vla-object->ename original)))
  (cond
    ((= (vlax-get original 'IsDynamicBlock) -1)
     (sss:log (strcat "  KEEP " (car row) ": existing dynamic settings are not fully represented by the map.")))
    ((= (vla-get-HasAttributes original) :vlax-true)
     (sss:log (strcat "  KEEP " (car row) ": attributed reference needs an explicit attribute transfer.")))
    ((or (assoc 420 data) (assoc 430 data) (assoc 440 data))
     (sss:log (strcat "  KEEP " (car row) ": explicit true-color or transparency override needs a verified transfer.")))
    ((= state "")
     (sss:log (strcat "  KEEP " (car row) ": dimensions/parameters are not specified by this map row.")))
    ((not (sss:value-equal (sss:unwrap (vla-get-Normal original)) '(0.0 0.0 1.0)))
     (sss:log (strcat "  KEEP " (car row) ": non-planar reference.")))
    ((not (sss:copy-block *sss-library* dyn)) nil)
    (t
      (setq *sss-swap-new* (vla-InsertBlock
        (vla-ObjectIDToObject doc (vla-get-OwnerID original))
        (vla-get-InsertionPoint original) dyn 1.0 1.0 1.0 (vla-get-Rotation original)))
      (vla-put-XScaleFactor *sss-swap-new* (/ (vla-get-XScaleFactor original) scale))
      (vla-put-YScaleFactor *sss-swap-new* (/ (vla-get-YScaleFactor original) scale))
      (vla-put-ZScaleFactor *sss-swap-new* (/ (vla-get-ZScaleFactor original) scale))
      (foreach property '(Layer Color Linetype LinetypeScale Lineweight Visible Material PlotStyleName)
        (setq wanted (vlax-get-property original property))
        (vlax-put-property *sss-swap-new* property wanted)
        (if (not (sss:value-equal wanted (vlax-get-property *sss-swap-new* property)))
          (setq verified 'failed)))
      (setq verified
        (and (not (eq verified 'failed))
             (= (vlax-get *sss-swap-new* 'IsDynamicBlock) -1)
             (= (strcase (vla-get-EffectiveName *sss-swap-new*)) (strcase dyn))
             (sss:set-prop *sss-swap-new* "VISIBILITY*" state)
             (sss:set-flip *sss-swap-new* flip)
             ;; Check both again after both writes; one change can affect another property.
             (sss:prop-readback *sss-swap-new* "VISIBILITY*" state nil)
             (sss:prop-readback *sss-swap-new* "FLIP*" flip (= flip 0))
             (sss:value-equal (sss:unwrap (vla-get-InsertionPoint original)) (sss:unwrap (vla-get-InsertionPoint *sss-swap-new*)))
             (sss:value-equal (vla-get-Rotation original) (vla-get-Rotation *sss-swap-new*))
             (sss:value-equal (/ (vla-get-XScaleFactor original) scale) (vla-get-XScaleFactor *sss-swap-new*))
             (sss:value-equal (/ (vla-get-YScaleFactor original) scale) (vla-get-YScaleFactor *sss-swap-new*))
             (sss:value-equal (/ (vla-get-ZScaleFactor original) scale) (vla-get-ZScaleFactor *sss-swap-new*))
             (= (vla-get-OwnerID original) (vla-get-OwnerID *sss-swap-new*))))
      (if verified
        (progn
          (setq result (vl-catch-all-apply 'vla-Delete (list original)))
          (setq verified (and (not (vl-catch-all-error-p result)) (vlax-erased-p original)))))
      (if (not verified)
        (progn (sss:swap-cleanup original *sss-swap-new*)
               (sss:log (strcat "  KEEP/REVIEW " (car row) ": replacement did not pass readback."))))))
  (setq *sss-swap-new* nil *sss-swap-original* nil)
  verified)

;; ---------------------------------------------------------------- family list
(defun sss:dict ()
  (cdr (assoc -1 (dictsearch (namedobjdict) "DYN_FAMILIES"))))

(defun sss:read (d key / x out st g)
  ;; one family XRECORD -> assoc list; states as (name block lines spacing scale)
  (if (setq x (dictsearch d key))
    (progn
      (foreach g x
        (cond ((= (car g) 300) (if st (setq out (cons (cons 'state (reverse st)) out))) (setq st (list (cdr g))))
              ((and st (member (car g) '(3 4 42 43))) (setq st (cons (cdr g) st)))
              ((member (car g) '(1 2 70 40 71 10 11 41 72 12 73 13 301 302 303)) (setq out (cons g out)))))
      (if st (setq out (cons (cons 'state (reverse st)) out)))
      (reverse out))))

(defun sss:families (/ d i key out f)
  (if (null (setq d (sss:dict))) (progn (sss:log "No DYN_FAMILIES list: open DYNAMIC-SOURCE.dwg first.") nil)
    (progn
      (setq i 0)
      (while (setq f (sss:read d (setq key (strcat "F" (substr (itoa (+ 1000 i)) 2)))))
        (setq out (cons f out) i (1+ i)))
      (reverse out))))

(defun sss:get (f k) (cdr (assoc k f)))
(defun sss:states (f / out g) (foreach g f (if (eq (car g) 'state) (setq out (cons (cdr g) out)))) (reverse out))

;; ---------------------------------------------------------------- build one family
(defun sss:place (blk tag / e)
  (sss:place-at blk tag 1.0))

(defun sss:place-at (blk tag k)
  (entmake (list '(0 . "INSERT") (cons 2 blk) (cons 8 tag) '(10 0.0 0.0 0.0) (cons 41 k) (cons 42 k) (cons 43 k) '(50 . 0.0)))
  (entlast))

(defun sss:explode-into (blk tag / e objs out o)
  ;; full-length lines are exploded once so the stretch action can move their far ends
  (setq e (sss:place blk tag) out (ssadd))
  (setq objs (vl-catch-all-apply 'vlax-invoke (list (vlax-ename->vla-object e) 'Explode)))
  (entdel e)
  (if (not (vl-catch-all-error-p objs))
    (foreach o objs (vla-put-Layer o tag) (ssadd (vlax-vla-object->ename o) out)))
  out)

(defun sss:build-new (f / name states n r fx sp len axis made i tag st e ss all lin wid w rot flp vis
                    spacings ok slot scale obj props names allowed nvis want p *sss-build-failed*)
  (setq name (sss:get f 1) states (sss:states f) n (length states)
        r (sss:get f 40) len (sss:get f 12) axis (sss:get f 73) slot (sss:get f 11) scale (sss:get f 41))
  (sss:bclose-discard)                     ; never start a family inside the Block Editor
  (sss:log (strcat "family " name " (" (itoa n) " states)"))
  (setvar "INSUNITS" (sss:get f 70))
  ;; 1. place every state at the base point, each on its own temporary layer
  (setq made (ssadd) i 0)
  (foreach st states            ; st = (name block lines spacing)
    (setq i (1+ i) tag (sss:layer (strcat "DYN$STATE$" (itoa i))))
    (sss:layer (strcat tag "$L"))
    (sss:layer (strcat tag "$U"))
    (if (/= (cadr st) "")
      (if (= (sss:get f 72) 1)
        (sss:ss+ made (sss:explode-into (cadr st) (strcat tag "$U")))   ; array units: plain geometry
        (ssadd (sss:place-at (cadr st) tag (if (nth 4 st) (nth 4 st) 1.0)) made)))
    (if (/= (caddr st) "") (sss:ss+ made (sss:explode-into (caddr st) (strcat tag "$L")))))
  (if (= (sslength made) 0) (progn (sss:log "  FAIL nothing to place") (exit)))
  ;; 2. the block itself
  (if (tblsearch "BLOCK" name)
    (sss:cmd (list "_.-BLOCK" name "_Y" "0,0" made ""))
    (sss:cmd (list "_.-BLOCK" name "0,0" made "")))
  (if (not (tblsearch "BLOCK" name)) (progn (sss:log "  FAIL block was not created") (exit)))
  ;; 3. parameters and actions in the Block Editor
  (sss:cmd (list "_.-BEDIT" name))
  (if (/= (getvar "BLOCKEDITOR") 1) (progn (sss:log "  FAIL the Block Editor did not open") (exit)))
  (setq all (sss:sel '((-4 . "<OR") (8 . "DYN$STATE$*") (-4 . "OR>"))))
  ;; length grip and arrays (crosswalks, bike crossings)
  (if (= (sss:get f 72) 1)
    (sss:step "length" '(lambda ()
      (setq lin (sss:make-param (list "_.BPARAMETER" "_Linear" '(0.0 0.0 0.0) len
                     (if (= axis 0) (list (/ (car len) 2.0) (- (* 2.0 r)) 0.0) (list (- (* 2.0 r)) (/ (cadr len) 2.0) 0.0))
                     "1")))
      (setq sp 0.0)
      (foreach st states (if (> (cadddr st) 0) (setq sp (cadddr st))))
      (if (and lin (> sp 0) (setq ss (sss:sel '((8 . "DYN$STATE$*$U")))))
        (sss:cmd (list "_.BACTIONTOOL" "_Array" lin ss "" (rtos sp 2 4))))
      (if (and lin (setq ss (sss:sel '((8 . "DYN$STATE$*$L")))))
        (sss:cmd (list "_.BACTIONTOOL" "_Stretch" lin ""
                       (if (= axis 0) (list (- (car len) 0.5) -2.0 0.0) (list -2.0 (- (cadr len) 0.5) 0.0))
                       (if (= axis 0) (list (+ (car len) 0.5) 14.0 0.0) (list 14.0 (+ (cadr len) 0.5) 0.0))
                       ss "")))
      ;; width grip: across the array. Green bike crossing (array along y): stretches the dash and moves the
      ;; far edge line. Crosswalks (array along x): stretches the bars and moves the far line.
      (if (> (car (sss:get f 13)) 0)
        (progn
          (setq w (car (sss:get f 13)))
          (if (= axis 0)
            (progn
              (setq wid (sss:make-param (list "_.BPARAMETER" "_Linear" '(0.0 0.0 0.0) (list 0.0 w 0.0) (list (- (* 1.5 r)) (/ w 2.0) 0.0) "1")))
              (if (and wid (setq ss (sss:sel '((8 . "DYN$STATE$*")))))
                (sss:cmd (list "_.BACTIONTOOL" "_Stretch" wid "" (list -1.0 (- w 1.25) 0.0) (list (+ (car len) 1.0) (+ w 0.5) 0.0) ss ""))))
            (progn
              (setq wid (sss:make-param (list "_.BPARAMETER" "_Linear" '(0.0 0.0 0.0) (list w 0.0 0.0) (list (/ w 2.0) (- (* 1.5 r)) 0.0) "1")))
              (if (and wid (setq ss (sss:sel '((8 . "DYN$STATE$*$U")))))
                (sss:cmd (list "_.BACTIONTOOL" "_Stretch" wid "" (list (- w 0.5) -1.0 0.0) (list (+ w 0.5) 3.0 0.0) ss "")))))))
      t)))
  ;; flip about the lane center (lane arrows)
  (if (= (sss:get f 71) 1)
    (sss:step "flip" '(lambda ()
      (setq fx (car (sss:get f 10)))
      (setq flp (sss:make-param (list "_.BPARAMETER" "_Flip" (list fx 0.0 0.0) (list fx (* 2.0 r) 0.0) (list (+ fx r) (* 2.5 r) 0.0))))
      (if flp (sss:cmd (list "_.BACTIONTOOL" "_Flip" flp all "")))
      t)))
  ;; rotation about the base point: geometry plus the length and flip grips
  (sss:step "rotation" '(lambda ()
    (setq rot (sss:make-param (list "_.BPARAMETER" "_Rotation" '(0.0 0.0 0.0) (list r 0.0 0.0) "0" (list (* 1.4 r) (* 1.4 r) 0.0))))
    (setq ss (sss:ss+ (ssadd) all))
    (if lin (ssadd lin ss))
    (if wid (ssadd wid ss))
    (if flp (ssadd flp ss))
    (if rot (sss:cmd (list "_.BACTIONTOOL" "_Rotate" rot ss "")))
    t))
  ;; visibility last, so every grip shows in every state
  (if (> n 1)
    (sss:step "visibility" '(lambda ()
      (sss:cmd (list "_.BPARAMETER" "_Visibility" (list 0.0 (- (* 1.5 r)) 0.0) "1"))
      (setq i 0)
      (foreach st states
        (setq i (1+ i) tag (strcat "DYN$STATE$" (itoa i)))
        (sss:cmd (list "_.-BVSTATE" "_New" (car st) "_Hide"))
        (setq ss (sss:state-set tag))
        (foreach p (list lin wid flp rot) (if p (setq ss (if ss (ssadd p ss) (ssadd p)))))
        (if ss (sss:cmd (list "_.BVSHOW" ss "" "_Current"))
          (sss:log (strcat "  WARN state " (car st) " has no objects"))))
      (sss:cmd (list "_.-BVSTATE" "_Set" (car (car states))))
      (sss:cmd (list "_.-BVSTATE" "_Delete" "VisibilityState0"))
      t)))
  ;; temporary layers back to 0
  (if (setq ss (sss:sel '((8 . "DYN$STATE$*")))) (sss:cmd (list "_.CHPROP" ss "" "_LA" "0" "")))
  (sss:cmd (list "_.BSAVE"))
  (sss:cmd (list "_.BCLOSE"))
  (if (= (getvar "BLOCKEDITOR") 1) (progn (sss:bclose-discard) (sss:log "  FAIL the Block Editor would not close") (exit)))
  (vl-catch-all-apply 'vla-put-Comments
    (list (vla-item (vla-get-Blocks (vla-get-ActiveDocument (vlax-get-acad-object))) name) (sss:get f 301)))
  ;; 4. self-check on an inserted copy at the review slot
  (setq obj (vl-catch-all-apply 'vla-InsertBlock
              (list (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object)))
                    (vlax-3d-point slot) name scale scale scale 0.0)))
  (if (vl-catch-all-error-p obj)
    (sss:log (strcat "  FAIL could not insert " name))
    (progn
      (setq props (vlax-invoke obj 'GetDynamicBlockProperties) names '() nvis 0)
      (foreach p props
        (setq names (cons (vla-get-PropertyName p) names))
        (if (wcmatch (strcase (vla-get-PropertyName p)) "VISIBILITY*")
          (setq allowed (vlax-get p 'AllowedValues) nvis (length allowed))))
      (setq want (list (if (> n 1) (= nvis n) t)
                       (vl-some '(lambda (s) (wcmatch (strcase s) "ANGLE*")) names)
                       (if (= (sss:get f 72) 1) (vl-some '(lambda (s) (wcmatch (strcase s) "DISTANCE*")) names) t)
                       (if (> (car (sss:get f 13)) 0)
                         (> (length (vl-remove-if-not '(lambda (s) (wcmatch (strcase s) "DISTANCE*")) names)) 1) t)
                       (if (= (sss:get f 71) 1) (vl-some '(lambda (s) (wcmatch (strcase s) "FLIP*")) names) t)))
      (setq ok (and (vl-every 'eval want) (not *sss-build-failed*)))
      (sss:log (strcat "  CHECK " name
                       "  visibility " (itoa nvis) "/" (itoa (if (> n 1) n 0))
                       "  properties: " (sss:join (reverse names) ", ")))))
  (sss:cmd (list "_.-PURGE" "_LA" "DYN$STATE$*" "_N"))
  (if (and ok (not *sss-build-failed*)) name nil))

;; ---------------------------------------------------------------- dispatch
(defun sss:build (f)
  (if (/= "" (sss:get f 302)) (sss:extend f) (sss:build-new f)))

;; ---------------------------------------------------------------- masters from the LA plan drawings
;; A master is copied from its own DWG (masters folder beside this drawing) through ObjectDBX, which keeps
;; its dynamic data exactly as drawn.
(defun sss:dbx (/ v)
  (setq v (substr (getvar "ACADVER") 1 2))
  (vla-GetInterfaceObject (vlax-get-acad-object) (strcat "ObjectDBX.AxDbDocument." v)))

(defun sss:copy-block (path blk / dbx result)
  (if (tblsearch "BLOCK" blk) t
    (progn
      (setq result (vl-catch-all-apply
        '(lambda (/ src)
          (setq dbx (sss:dbx))
          (vla-Open dbx path)
          (setq src (vla-Item (vla-get-Blocks dbx) blk))
          (vla-CopyObjects dbx
            (vlax-safearray-fill (vlax-make-safearray vlax-vbObject '(0 . 0)) (list src))
            (vla-get-Blocks (vla-get-ActiveDocument (vlax-get-acad-object))))) nil))
      (if dbx (vl-catch-all-apply 'vlax-release-object (list dbx)))
      (if (vl-catch-all-error-p result)
        (progn (sss:log (strcat "  could not copy " blk ": " (vl-catch-all-error-message result))) nil)
        (if (tblsearch "BLOCK" blk) t nil)))))

(defun sss:geometry ()
  ;; drawing objects in the Block Editor: everything but parameters, grips and actions
  (sss:sel '((-4 . "<NOT") (0 . "*PARAMETER*,*GRIP*,*ACTION*") (-4 . "NOT>"))))

(defun sss:vis-states (blk / obj result cleanup)
  ;; Failed reads still remove the probe insert.
  (setq result (vl-catch-all-apply
    '(lambda (/ out property)
      (setq obj (vla-InsertBlock (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object)))
                 (vlax-3d-point '(0.0 0.0 0.0)) blk 1.0 1.0 1.0 0.0))
      (foreach property (vlax-invoke obj 'GetDynamicBlockProperties)
        (if (wcmatch (strcase (vla-get-PropertyName property)) "VISIBILITY*")
          (setq out (sss:unwrap (vla-get-AllowedValues property)))))
      out) nil))
  (if obj (setq cleanup (vl-catch-all-apply 'vla-Delete (list obj))))
  (if (or (vl-catch-all-error-p result) (vl-catch-all-error-p cleanup))
    (progn (setq *sss-build-failed* t) (sss:log "  FAIL visibility probe read/cleanup; inspect the working drawing.") nil)
    result))

(defun sss:extend (f / name master path states old new i tag made ss obj props names nvis rot st v ok *sss-build-failed*)
  ;; keep the master as drawn; add each other member as a new visibility state; rename to the plain name
  (setq name (sss:get f 1) master (sss:get f 302) states (sss:states f))
  (sss:log (strcat "family " name " (master " master " + " (itoa (length states)) " states)"))
  (setq path (strcat (getvar "DWGPREFIX") "masters\\" (sss:get f 303)))
  (if (not (sss:copy-block path master)) (progn (sss:log "  FAIL master not loaded") (exit)))
  (setvar "INSUNITS" (sss:get f 70))
  (setq old (sss:vis-states master))
  (sss:cmd (list "_.-BEDIT" master))
  (if (/= (getvar "BLOCKEDITOR") 1) (progn (sss:log "  FAIL the Block Editor did not open") (exit)))
  (setq made (sss:geometry))
  ;; a master with no visibility list: its own drawing becomes the first state
  (if (null old)
    (sss:step "visibility" '(lambda ()
      (sss:cmd (list "_.BPARAMETER" "_Visibility" (list 0.0 (- (* 1.5 (sss:get f 40))) 0.0) "1"))
      (sss:cmd (list "_.-BVSTATE" "_Rename" "VisibilityState0" "As drawn"))
      (setq old '("As drawn"))
      t)))
  (setq i 0 new (ssadd))
  (foreach st states
    (setq i (1+ i) tag (sss:layer (strcat "DYN$STATE$" (itoa i))))
    (ssadd (sss:place-at (cadr st) tag (if (nth 4 st) (nth 4 st) 1.0)) new))
  ;; master states hide the new members; each new state shows only its member
  (sss:step "states" '(lambda ()
    (foreach v old
      (sss:cmd (list "_.-BVSTATE" "_Set" v))
      (sss:cmd (list "_.BVHIDE" new "" "_Current")))
    (setq i 0)
    (foreach st states
      (setq i (1+ i))
      (sss:cmd (list "_.-BVSTATE" "_New" (car st) "_Hide"))
      (if (setq ss (sss:sel (list (cons 8 (strcat "DYN$STATE$" (itoa i))))))
        (sss:cmd (list "_.BVSHOW" ss "" "_Current"))))
    (sss:cmd (list "_.-BVSTATE" "_Set" (car old)))
    t))
  ;; a master with no rotation grip gets one over everything
  (if (not (member "ROTATION" (sss:params master)))
    (sss:step "rotation" '(lambda ()
      (setq rot (sss:make-param (list "_.BPARAMETER" "_Rotation" '(0.0 0.0 0.0) (list (sss:get f 40) 0.0 0.0) "0"
                                      (list (* 1.4 (sss:get f 40)) (* 1.4 (sss:get f 40)) 0.0))))
      (if rot (sss:cmd (list "_.BACTIONTOOL" "_Rotate" rot (sss:geometry) "")))
      t))
    (sss:log "  NOTE the master's own grips act on its own states; the added states turn with the block"))
  (if (setq ss (sss:sel '((8 . "DYN$STATE$*")))) (sss:cmd (list "_.CHPROP" ss "" "_LA" "0" "")))
  (sss:cmd (list "_.BSAVE"))
  (sss:cmd (list "_.BCLOSE"))
  (if (= (getvar "BLOCKEDITOR") 1) (progn (sss:bclose-discard) (sss:log "  FAIL the Block Editor would not close") (exit)))
  (if (not (tblsearch "BLOCK" name)) (sss:cmd (list "_.-RENAME" "_Block" master name)))
  (vl-catch-all-apply 'vla-put-Comments
    (list (vla-item (vla-get-Blocks (vla-get-ActiveDocument (vlax-get-acad-object))) name) (sss:get f 301)))
  (setq nvis (length (sss:vis-states name)) ok (= nvis (+ (length old) (length states))))
  (sss:log (strcat "  CHECK " name
                   "  visibility " (itoa nvis) "/" (itoa (+ (length old) (length states)))))
  (sss:cmd (list "_.-PURGE" "_LA" "DYN$STATE$*" "_N"))
  (if (and ok (not *sss-build-failed*)) name nil))

(defun sss:params (blk / obj result cleanup)
  (setq result (vl-catch-all-apply
    '(lambda (/ out property)
      (setq obj (vla-InsertBlock (vla-get-ModelSpace (vla-get-ActiveDocument (vlax-get-acad-object)))
                 (vlax-3d-point '(0.0 0.0 0.0)) blk 1.0 1.0 1.0 0.0))
      (foreach property (vlax-invoke obj 'GetDynamicBlockProperties)
        (setq out (cons (strcase (vla-get-PropertyName property)) out)))
      (if (vl-some '(lambda (name) (wcmatch name "ANGLE*")) out) (cons "ROTATION" out) out)) nil))
  (if obj (setq cleanup (vl-catch-all-apply 'vla-Delete (list obj))))
  (if (or (vl-catch-all-error-p result) (vl-catch-all-error-p cleanup))
    (progn (setq *sss-build-failed* t) (sss:log "  FAIL property probe read/cleanup; inspect the working drawing.") nil)
    result))

;; ---------------------------------------------------------------- swap static blocks for dynamic ones
(defun sss:csv-split (line / out cur ch i quoted)
  ;; Quoted fields retain commas; doubled quotes become one quote.
  (setq out nil cur "" i 1 quoted nil)
  (while (<= i (strlen line))
    (setq ch (substr line i 1))
    (cond
      ((= ch "\"")
       (if (and quoted (< i (strlen line)) (= (substr line (1+ i) 1) "\""))
         (setq cur (strcat cur "\"") i (1+ i))
         (setq quoted (not quoted))))
      ((and (= ch ",") (not quoted)) (setq out (cons cur out) cur ""))
      (t (setq cur (strcat cur ch))))
    (setq i (1+ i)))
  (if quoted nil (reverse (cons cur out))))

(defun sss:read-map (path / *error* fh line rows bad result)
  (defun *error* (msg)
    (if fh (vl-catch-all-apply 'close (list fh)))
    (princ (strcat "\nDYNSWAP map read stopped: " msg)) (princ))
  (if path
    (progn
      (setq result (vl-catch-all-apply 'open (list path "r")))
      (if (and result (not (vl-catch-all-error-p result)))
        (progn
          (setq fh result line (read-line fh))
          (if (or (null line) (not (equal (sss:csv-split line) '("block" "dynamic_block" "state" "flip" "scale"))))
            (setq bad t))
          (while (setq line (read-line fh))
            (if (/= line "")
              (progn
                (setq line (sss:csv-split line))
                (if (or (/= (length line) 5) (= (car line) "") (= (cadr line) "")
                        (not (member (nth 3 line) '("0" "1"))) (<= (atof (nth 4 line)) 0))
                  (setq bad t)
                  (if (not (wcmatch (cadr line) "line type*"))
                    (if (assoc (strcase (car line)) rows) (setq bad t)
                      (setq rows (cons (cons (strcase (car line)) (cdr line)) rows))))))))
          (close fh) (setq fh nil)))))
  (if bad (progn (sss:log "Invalid or duplicate map row; no replacements were attempted.") nil) rows))

(defun sss:set-prop (obj pattern value / matches property result)
  (setq matches (sss:matching-props obj pattern))
  ;; COM Value can silently reject a value. An ambiguous name is never guessed.
  (if (= (length matches) 1)
    (progn
      (setq property (car matches))
      (if (= (vla-get-ReadOnly property) :vlax-false)
        (progn
          (setq result (vl-catch-all-apply 'vla-put-Value
            (list property (vlax-make-variant value (vlax-variant-type (vla-get-Value property))))))
          (and (not (vl-catch-all-error-p result))
               (sss:prop-readback obj pattern value nil)))))))

(defun sss:get-prop (obj pattern / out property)
  (if (= (vlax-get obj 'IsDynamicBlock) -1)
    (foreach property (vlax-invoke obj 'GetDynamicBlockProperties)
      (if (and (null out) (wcmatch (strcase (vla-get-PropertyName property)) pattern))
        (setq out (vl-princ-to-string (sss:unwrap (vla-get-Value property)))))))
  (if out out ""))

(defun c:DYNSWAP (/ *error* map path lib doc undoopen ss i original row result n kept
                    *sss-log* *sss-swap-new* *sss-swap-original*)
  (defun *error* (msg)
    (sss:swap-cleanup *sss-swap-original* *sss-swap-new*)
    (setq *sss-swap-new* nil undoopen (sss:undo-end doc undoopen))
    (sss:log (strcat "DYNSWAP stopped: " msg ". Review the log; completed swaps remain one undo group."))
    (sss:close-log) (princ))
  (cond
    ((or (= (getvar "BLOCKEDITOR") 1) (> (getvar "CMDACTIVE") 0))
     (princ "\nFinish the current command and close the Block Editor before DYNSWAP."))
    ((or (/= 1 (logand 1 (getvar "UNDOCTL"))) (/= 0 (logand 8 (getvar "UNDOCTL"))))
     (princ "\nDYNSWAP needs UNDO enabled with no existing undo group."))
    (t
      (setq path (cond ((findfile "DYNAMIC-FAMILY-MAP.csv"))
                      ((findfile (strcat (getvar "DWGPREFIX") "DYNAMIC-FAMILY-MAP.csv")))
                      (t (getfiled "Family map" "DYNAMIC-FAMILY-MAP" "csv" 0))))
      (setq map (sss:read-map path))
      (if map
        (progn
          (setq lib (cond ((and *sss-library* (findfile *sss-library*)) *sss-library*)
                          ((findfile "DYNAMIC-LIBRARY.dwg"))
                          (t (getfiled "Dynamic block library" "DYNAMIC-LIBRARY" "dwg" 0))))
          (if lib
            (progn
              (setq *sss-library* lib doc (vla-get-ActiveDocument (vlax-get-acad-object)) n 0 kept 0)
              (setq result (vl-catch-all-apply 'open (list (strcat (getvar "DWGPREFIX") "DYNSWAP.log") "a")))
              (if (or (null result) (vl-catch-all-error-p result))
                (princ "\nCannot open DYNSWAP.log; no replacements attempted.")
                (progn
                  (setq *sss-log* result)
                  (sss:log (strcat "---- DYNSWAP v7 " (getvar "DWGNAME") " library " lib))
                  (vla-StartUndoMark doc) (setq undoopen t)
                  (if (setq ss (ssget "_X" '((0 . "INSERT"))))
                    (progn
                      (setq i 0)
                      (repeat (sslength ss)
                        (setq original (vlax-ename->vla-object (ssname ss i)) i (1+ i))
                        (if (setq row (assoc (strcase (vla-get-EffectiveName original)) map))
                          (progn
                            (setq result (vl-catch-all-apply 'sss:swap-one (list doc original row)))
                            (cond
                              ((vl-catch-all-error-p result)
                               (sss:swap-cleanup *sss-swap-original* *sss-swap-new*)
                               (setq *sss-swap-new* nil *sss-swap-original* nil kept (1+ kept))
                               (sss:log (strcat "  KEEP/REVIEW " (car row) ": " (vl-catch-all-error-message result))))
                              (result (setq n (1+ n)))
                              (t (setq kept (1+ kept)))))))))
                  (setq undoopen (sss:undo-end doc undoopen))
                  (sss:log (strcat (itoa n) " verified replacements; " (itoa kept) " retained/review items. Frozen layers are not selected. UNDO reverses completed swaps."))
                  (sss:close-log)))))))))
  (princ))

(defun sss:state-set (tag)
  (sss:ss+ (sss:ss+ (sss:sel (list (cons 8 tag))) (sss:sel (list (cons 8 (strcat tag "$L")))))
           (sss:sel (list (cons 8 (strcat tag "$U"))))))

(defun sss:bclose-discard (/ result)
  ;; Entry guards ensure this editor belongs to this run; no unbounded prompt loop.
  (if (= (getvar "BLOCKEDITOR") 1)
    (setq result (vl-catch-all-apply 'command-s '("_.BCLOSE" "_Discard"))))
  (= (getvar "BLOCKEDITOR") 0))

(defun sss:join (lst sep / out s)
  (setq out "")
  (foreach s lst (setq out (if (= out "") s (strcat out sep s))))
  out)

;; ---------------------------------------------------------------- run
(defun sss:run (pick / *error* fams saved doc undoopen done failed result pair f blocked started *sss-log*)
  (defun *error* (msg)
    (if started (sss:bclose-discard))
    (sss:restore-vars saved)
    (setq undoopen (sss:undo-end doc undoopen))
    (sss:log (strcat "DYNBUILD stopped: " msg ". No library file was saved automatically."))
    (sss:close-log) (princ))
  (cond
    ((or (= (getvar "BLOCKEDITOR") 1) (> (getvar "CMDACTIVE") 0))
     (princ "\nFinish the current command and close the Block Editor before building; existing edits were left untouched."))
    ((/= (getvar "WORLDUCS") 1)
     (princ "\nDYNBUILD needs the source drawing's World UCS. The current UCS was left untouched."))
    ((or (/= 1 (logand 1 (getvar "UNDOCTL"))) (/= 0 (logand 8 (getvar "UNDOCTL"))))
     (princ "\nDYNBUILD needs UNDO enabled with no existing undo group."))
    (t
      (setq result (vl-catch-all-apply 'open (list (strcat (getvar "DWGPREFIX") "DYNBUILD.log") "a")))
      (if (or (null result) (vl-catch-all-error-p result))
        (princ "\nCannot open DYNBUILD.log; no families were changed.")
        (progn
          (setq *sss-log* result doc (vla-get-ActiveDocument (vlax-get-acad-object)))
          (sss:log (strcat "---- DYNBUILD v7 AutoCAD " (getvar "ACADVER") " CDATE " (rtos (getvar "CDATE") 2 6)))
          (setq fams (sss:families) done 0 failed nil)
          (if fams
            (progn
              (vla-StartUndoMark doc) (setq undoopen t started t)
              (foreach pair '(("CMDECHO" . 0) ("FILEDIA" . 0) ("CMDDIA" . 0) ("EXPERT" . 5)
                              ("ATTREQ" . 0) ("PICKFIRST" . 0) ("BACTIONBARMODE" . 1)
                              ("INSUNITSDEFSOURCE" . 0) ("INSUNITSDEFTARGET" . 0) ("CLAYER" . "0"))
                (setq saved (cons (cons (car pair) (getvar (car pair))) saved))
                (setvar (car pair) (cdr pair)))
              (setq saved (cons (cons "INSUNITS" (getvar "INSUNITS")) saved))
              (foreach f fams
                (if (or (null pick) (member (sss:get f 1) pick))
                  (progn
                    (setq result (if blocked nil (vl-catch-all-apply 'sss:build (list f))))
                    (if (or (vl-catch-all-error-p result) (null result))
                      (progn
                        (setq failed (cons (sss:get f 1) failed))
                        (sss:log (strcat "  FAIL " (sss:get f 1)
                          (if (vl-catch-all-error-p result) (strcat ": " (vl-catch-all-error-message result)) ": verification incomplete")))
                        (if (not (sss:bclose-discard)) (setq blocked t)))
                      (progn (setq done (1+ done)) (sss:log (strcat "  PASS " (sss:get f 1))))))))
              (sss:restore-vars saved) (setq saved nil undoopen (sss:undo-end doc undoopen))))
          (sss:log (strcat (itoa done) " verified families; " (itoa (length failed)) " failed. "
            (if failed "Do not publish this drawing as a completed library." "Inspect grips and states in real AutoCAD before saving a new DYNAMIC-LIBRARY drawing.")))
          (sss:close-log)))))
  (princ))

(defun c:DYNTEST () (sss:run '("CROSSWALK CONTINENTAL" "LANE WORD" "LOOP DETECTOR SINGLE" "SIGNAL STANDARD")))
(defun c:DYNBUILD () (sss:run nil))
(defun c:DYNONE (/ n) (if (/= "" (setq n (getstring T "\nBlock name (for example LANE WORD or CROSSWALK LADDER): "))) (sss:run (list (strcase n)))))

(princ "\nDYNBUILD v7 loaded. DYNTEST builds four samples; DYNBUILD builds them all; DYNSWAP swaps a plan drawing.")
(princ)
