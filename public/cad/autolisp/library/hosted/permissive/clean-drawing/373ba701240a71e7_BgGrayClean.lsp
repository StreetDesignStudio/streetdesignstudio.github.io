;;; BaseWash | SPDX-License-Identifier: MIT
;;; Copyright (c) 2026 BaseWash contributors
;;;
;;; Permission is hereby granted, free of charge, to any person obtaining a copy
;;; of this software and associated documentation files (the "Software"), to deal
;;; in the Software without restriction, including without limitation the rights
;;; to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
;;; copies of the Software, and to permit persons to whom the Software is
;;; furnished to do so, subject to the following conditions:
;;;
;;; The above copyright notice and this permission notice shall be included in
;;; all copies or substantial portions of the Software.
;;;
;;; THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
;;; IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
;;; FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
;;; AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
;;; LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
;;; OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
;;; THE SOFTWARE.

(defun bw:defaults ()
  '(253 "Freeze" "*FURN*,*HATCH*,*PATT*,*PLUMB*,*FIXT*,*EQUIP*,*ANNO*,*DIM*,*TEXT*"
    "*WALL*,*COL*,*GRID*,*ROAD*,*CURB*,*STR*,*CORE*,*STAIR*,*ELEV*" "Yes" "Yes"))

(defun bw:dxf (code data)
  (cdr (assoc code data)))

(defun bw:value (value default)
  (if value value default))

(defun bw:flag (mask value)
  (and value (/= 0 (logand mask value))))

(defun bw:table (name / row rows)
  (setq row (tblnext name T))
  (while row
    (setq rows (cons row rows)
          row (tblnext name)))
  (reverse rows))

(defun bw:xref-block (row)
  ;; Bit 8 also covers overlays when a host exposes that bit alone.
  (or (bw:flag 60 (bw:dxf 70 row))
      (wcmatch (bw:value (bw:dxf 2 row) "") "*|*")))

(defun bw:xref-layer (row)
  (or (bw:flag 16 (bw:dxf 70 row))
      (wcmatch (bw:dxf 2 row) "*|*")))

(defun bw:space (name)
  (wcmatch (strcase name) "`*MODEL_SPACE,`*PAPER_SPACE*"))

(defun bw:block-z-safe (row / name header record)
  (setq name (bw:dxf 2 row))
  (and (not (wcmatch name "`**"))
       (setq header (entget (tblobjname "BLOCK" name)))
       (setq record (if (= "BLOCK_RECORD" (bw:dxf 0 header))
                      header
                      (if (bw:dxf 330 header)
                        (entget (bw:dxf 330 header)))))
       (not (bw:dxf 360 record))))

(defun bw:junk (name recipe)
  (and (not (member (strcase name) '("0" "DEFPOINTS")))
       (wcmatch (strcase name) (strcase (nth 2 recipe)))
       (not (wcmatch (strcase name) (strcase (nth 3 recipe))))))

(defun bw:sequence-kind (data / kind)
  (setq kind (bw:dxf 0 data))
  (cond
    ((= kind "POLYLINE") "VERTEX")
    ((and (= kind "INSERT") (equal 1 (bw:dxf 66 data))) "ATTRIB")))

(defun bw:visit-main (data layout safe visitor / child-kind next child)
  (setq child-kind (bw:sequence-kind data))
  (apply visitor (list data layout safe nil))
  (if child-kind
    (progn
      (setq next (entnext (bw:dxf -1 data)))
      (while (and next (setq child (entget next)) (= child-kind (bw:dxf 0 child)))
        (apply visitor (list child layout safe data))
        (setq next (entnext next)))
      (if (and next (equal "SEQEND" (bw:dxf 0 child)))
        (setq next (entnext next)))
      next)
    (entnext (bw:dxf -1 data))))

(defun bw:visit (visitor / selection index data layout row entity safe)
  ;; A real index also works for selection sets larger than 32,767 entities.
  (if (setq selection (ssget "_X"))
    (progn
      (setq index 0.0)
      (repeat (sslength selection)
        (setq data (entget (ssname selection index))
              layout (bw:dxf 410 data)
              index (1+ index))
        (if (and data (not (member (bw:dxf 0 data) '("ATTRIB" "VERTEX" "SEQEND"))))
          (bw:visit-main data (strcase (bw:value layout "")) T visitor)))
      (setq selection nil)))
  ;; Walk only local, non-layout definitions. ENDBLK terminates this chain.
  (foreach row (bw:table "BLOCK")
    (if (and (not (bw:space (bw:dxf 2 row))) (not (bw:xref-block row)))
      (progn
        (setq entity (bw:dxf -2 row) safe (bw:block-z-safe row))
        (while (and entity (setq data (entget entity))
                    (not (member (bw:dxf 0 data) '("ENDBLK" "BLOCK" "BLOCK_RECORD"))))
          (setq entity (if (member (bw:dxf 0 data) '("ATTRIB" "VERTEX" "SEQEND"))
                         (entnext entity)
                         (bw:visit-main data nil safe visitor))))))))

(defun bw:common-color (data / active pair colors)
  ;; Only AcDbEntity color fields. Some subclasses reuse color group codes.
  (setq active (not (assoc 100 data)))
  (foreach pair data
    (if (= 100 (car pair)) (setq active (= "AcDbEntity" (cdr pair))))
    (if (and active (member (car pair) '(62 420 430)))
      (setq colors (cons pair colors))))
  colors)

(defun bw:color-change-p (data aci / colors)
  (setq colors (bw:common-color data))
  (or (assoc 420 colors) (assoc 430 colors)
      (/= aci (bw:value (bw:dxf 62 colors) 256))))

(defun bw:recolor (data aci / active inserted pair result)
  ;; Keep recycled group codes in entity-specific subclasses untouched.
  (setq active (not (assoc 100 data)))
  (foreach pair data
    (if (= 100 (car pair)) (setq active (= "AcDbEntity" (cdr pair))))
    (if (not (and active (member (car pair) '(62 420 430))))
      (setq result (cons pair result)))
    (if (and active (not inserted) (= 8 (car pair)))
      (setq result (cons (cons 62 aci) result) inserted T)))
  (reverse result))

(defun bw:digit (char)
  (wcmatch char "#"))

(defun bw:strip-color (value / i length-value start j depth char token parts count)
  ;; Preserve escaped backslashes, other formatting and field expressions.
  (setq i 1 length-value (strlen value) depth 0 count 0 start 1)
  (while (<= i length-value)
    (setq char (substr value i 1) token (substr value i 2))
    (cond
      ((= token "%<") (setq depth (1+ depth) i (+ i 2)))
      ((and (> depth 0) (= token ">%")) (setq depth (1- depth) i (+ i 2)))
      ((or (> depth 0) (/= char "\\")) (setq i (1+ i)))
      ((member token '("\\C" "\\c"))
       (setq j (+ i 2))
       (while (and (<= j length-value) (bw:digit (substr value j 1)))
         (setq j (1+ j)))
       (if (and (> j (+ i 2)) (<= j length-value) (= ";" (substr value j 1)))
         (setq parts (if (> i start) (cons (substr value start (- i start)) parts) parts)
               i (1+ j) start i count (1+ count))
         (setq i (+ i 2))))
      (T (setq i (+ i 2)))))
  (cons count
        (if (= count 0) value
          (apply 'strcat (reverse (cons (if (<= start length-value) (substr value start) "") parts))))))

(defun bw:dictionary-field-p (entry seen / data pair found)
  (if (and entry (not (member entry seen)))
    (progn
      (setq data (entget entry) seen (cons entry seen))
      (cond
        ((equal "FIELD" (bw:dxf 0 data)) T)
        ((member (bw:dxf 0 data) '("DICTIONARY" "ACDBDICTIONARYWDFLT"))
         (setq found (dictsearch entry "ACAD_FIELD"))
         (while (and data (not found))
           (setq pair (car data) data (cdr data))
           (cond
             ((equal '(3 . "ACAD_FIELD") pair) (setq found T))
             ((member (car pair) '(350 360))
              (setq found (bw:dictionary-field-p (cdr pair) seen)))))
         found)))))

(defun bw:field-p (data / pair extension found)
  ;; entget can show evaluated text while the live field is in the dictionary.
  (while (and data (not found))
    (setq pair (car data) data (cdr data))
    (cond
      ((equal '(102 . "{ACAD_XDICTIONARY") pair) (setq extension T))
      ((= 102 (car pair)) (setq extension nil))
      ((= 360 (car pair))
       (setq found (or (bw:dictionary-field-p (cdr pair) nil)
                       (and extension (not (entget (cdr pair)))))))
      ((and (member (car pair) '(1 3 304)) (= 'STR (type (cdr pair)))
            (wcmatch (cdr pair) "*%<*"))
       (setq found T))))
  found)

(defun bw:text (data kind field / chunk combined result pair pieces out inserted context count)
  (setq count 0)
  (cond
    (field nil)
    ((= kind "MTEXT")
     (setq combined "")
     ;; Read all group 3 chunks followed by the group 1 tail.
     (foreach pair data
       (if (= 3 (car pair)) (setq combined (strcat combined (cdr pair)))))
     (setq result (bw:strip-color (strcat combined (bw:value (bw:dxf 1 data) "")))
           count (car result))
     (if (> count 0)
       (progn
         (setq chunk (cdr result))
         (while (> (strlen chunk) 250)
           (setq pieces (cons (cons 3 (substr chunk 1 250)) pieces)
                 chunk (substr chunk 251)))
         (setq pieces (reverse (cons (cons 1 chunk) pieces)))
         (foreach pair data
           (if (member (car pair) '(1 3))
             (if (not inserted)
               (progn
                 (foreach chunk pieces (setq out (cons chunk out)))
                 (setq inserted T)))
             (setq out (cons pair out))))
         (setq data (reverse out)))))
    ((= kind "DIMENSION")
     (if (setq chunk (assoc 1 data))
       (progn
         (setq result (bw:strip-color (cdr chunk)) count (car result))
         (if (> count 0) (setq data (subst (cons 1 (cdr result)) chunk data))))))
    ((member kind '("MULTILEADER" "MLEADER"))
     (foreach pair data
       (cond
         ((equal pair '(300 . "CONTEXT_DATA{")) (setq context T))
         ((member (car pair) '(301 302)) (setq context nil))
         ((and context (= 304 (car pair)))
          (setq result (bw:strip-color (cdr pair))
                count (+ count (car result))
                pair (cons 304 (cdr result)))))
       (setq out (cons pair out)))
     (setq data (reverse out))))
  (cons count data))

(defun bw:z-codes (kind)
  ;; Coordinate groups are entity-specific. For example, MTEXT 11 is a vector.
  (cond
    ((member kind '("LINE" "TEXT" "ATTRIB" "ATTDEF" "MLINE")) '(10 11))
    ((member kind '("SOLID" "TRACE" "3DFACE")) '(10 11 12 13))
    ((= kind "DIMENSION") '(10 11 12 13 14 15 16))
    ((= kind "SPLINE") '(10 11))
    ((member kind '("ARC" "CIRCLE" "ELLIPSE" "INSERT" "POINT" "MTEXT" "LEADER"
                    "POLYLINE" "VERTEX" "HATCH" "RAY" "XLINE" "WIPEOUT"
                    "IMAGE" "VIEWPORT" "MULTILEADER" "MLEADER")) '(10))
    ((= kind "LWPOLYLINE") '(38))))

(defun bw:z-value (pair / value)
  (setq value (cdr pair))
  (if (= 38 (car pair)) value
    (if (listp value) (caddr value))))

(defun bw:has-z (data kind / codes pair z found)
  (setq codes (bw:z-codes kind))
  (while (and data (not found))
    (setq pair (car data) data (cdr data))
    (if (and (member (car pair) codes) (setq z (bw:z-value pair))
             (not (equal z 0.0 1e-9)))
      (setq found T)))
  found)

(defun bw:world-z (data / normal)
  (setq normal (bw:dxf 210 data))
  (or (not normal) (equal normal '(0.0 0.0 1.0) 1e-9)))

(defun bw:flattenable (data kind)
  (and (bw:world-z data)
       (or (member kind '("LINE" "TEXT" "SOLID" "TRACE" "ARC" "CIRCLE" "ELLIPSE"
                         "INSERT" "POINT" "MTEXT" "LWPOLYLINE"))
           (and (= kind "POLYLINE") (not (bw:flag 88 (bw:dxf 70 data)))))))

(defun bw:flatten (data kind / codes pair z result)
  (setq codes (bw:z-codes kind))
  (foreach pair data
    (if (and (member (car pair) codes) (setq z (bw:z-value pair))
             (not (equal z 0.0 1e-9)))
      (setq pair (if (= 38 (car pair)) '(38 . 0.0)
                   (list (car pair) (cadr pair) (caddr pair) 0.0))))
    (setq result (cons pair result)))
  (reverse result))

(defun bw:reference (data / kind)
  (setq kind (bw:dxf 0 data))
  (and (= kind "INSERT")
       (bw:xref-block (tblsearch "BLOCK" (bw:dxf 2 data)))))

(defun bw:editable (data kind parent)
  ;; Start with native entity types supported by LT's entmod.
  (cond
    ((member kind '("MLINE" "3DFACE"))
     (not (equal "ACADLT" (strcase (bw:value (getvar "PROGRAM") "")))))
    ((= kind "POLYLINE") (not (bw:flag 80 (bw:dxf 70 data))))
    ((= kind "VERTEX") (and parent (not (bw:flag 80 (bw:dxf 70 parent)))))
    ((= kind "INSERT")
     (and (not (member '(100 . "AcDbMInsertBlock") data))
          (<= (bw:value (bw:dxf 70 data) 1) 1)
          (<= (bw:value (bw:dxf 71 data) 1) 1)))
    (T (member kind '("LINE" "ARC" "CIRCLE" "ELLIPSE" "POINT" "LWPOLYLINE"
                      "SPLINE" "SOLID" "TRACE" "HATCH" "TEXT" "MTEXT" "ATTDEF" "ATTRIB"
                      "DIMENSION" "LEADER" "MULTILEADER" "MLEADER" "TOLERANCE"
                      "RAY" "XLINE" "WIPEOUT" "IMAGE" "ACAD_TABLE")))))

(defun bw:plain-attribute-p (data)
  ;; Embedded MText has additional coordinates and a separate text payload.
  (and (not (assoc 101 data))
       (not (member '(100 . "AcDbMText") data))
       (not (bw:flag 96 (bw:dxf 70 data)))))

(defun bw:attribute-z-safe (data parent / current)
  ;; The parent was visited first. Verify that its insertion is at zero.
  (and parent (bw:editable parent "INSERT" nil)
       (bw:world-z data) (bw:plain-attribute-p data)
       (bw:world-z parent)
       (setq current (entget (bw:dxf -1 parent)))
       (not (bw:has-z current "INSERT"))))

(defun bw:report-kind (kind data parent / header flags)
  (setq header (if (= kind "VERTEX") parent data)
        flags (bw:dxf 70 header))
  (cond
    ((and (member kind '("POLYLINE" "VERTEX")) (bw:flag 80 flags)) "POLYLINE mesh")
    ((and (member kind '("POLYLINE" "VERTEX")) (bw:flag 8 flags)) "3D POLYLINE")
    (T kind)))

(defun bw:tally (kind counts / entry)
  (if (setq entry (assoc kind counts))
    (subst (cons kind (1+ (cdr entry))) entry counts)
    (cons (cons kind 1) counts)))

(defun bw:kind-counts (label counts / entry total)
  (setq total 0)
  (foreach entry counts (setq total (+ total (cdr entry))))
  (bw:count label total)
  (foreach entry (reverse counts)
    (princ (strcat "\n    " (car entry) ": " (itoa (cdr entry))))))

(defun bw:style-color-p (kind)
  (member kind '("DIMENSION" "LEADER" "MLEADER" "MULTILEADER" "ACAD_TABLE" "MLINE")))

(defun bw:field-sensitive-p (kind)
  (member kind '("MTEXT" "DIMENSION" "MLEADER" "MULTILEADER" "ATTRIB")))

(defun bw:audit-one (data layout safe parent / colors aci kind field)
  (if (not (or (bw:reference data) (and parent (bw:reference parent))))
    (progn
      (setq kind (bw:dxf 0 data)
            field (and (bw:field-sensitive-p kind) (bw:field-p data))
            colors (bw:common-color data) aci (bw:dxf 62 colors)
            bw:overrides (+ bw:overrides (if (and aci (/= aci 256)) 1 0))
            bw:hardcoded (+ bw:hardcoded
                           (if (or (assoc 420 colors) (assoc 430 colors)
                                   (and aci (/= 0 aci) (/= 256 aci))) 1 0))
            bw:rgb (+ bw:rgb (if (assoc 420 colors) 1 0))
            bw:book (+ bw:book (if (assoc 430 colors) 1 0))
            bw:inline (+ bw:inline (car (bw:text data kind field)))
            bw:zero-layer (+ bw:zero-layer (if (and layout (= "0" (bw:dxf 8 data))) 1 0))
            bw:field-mtext (+ bw:field-mtext (if (and field (= kind "MTEXT")) 1 0))
            bw:elevated (+ bw:elevated (if (bw:has-z data kind) 1 0))))))

(defun bw:count (label quantity)
  (princ (strcat "\n  " label ": " (itoa quantity))))

(defun bw:names (names / name)
  (if names
    (foreach name names (princ (strcat "\n  + " name)))
    (princ "\n  (none)")))

(defun c:BGAUDIT (/ bw:overrides bw:hardcoded bw:rgb bw:book bw:inline bw:zero-layer bw:elevated bw:field-mtext
                    layer-rgb layer-book junk row data name recipe)
  (setq bw:overrides 0 bw:hardcoded 0 bw:rgb 0 bw:book 0 bw:inline 0 bw:zero-layer 0 bw:elevated 0
        bw:field-mtext 0 layer-rgb 0 layer-book 0 recipe (bw:defaults))
  (bw:visit 'bw:audit-one)
  (foreach row (bw:table "LAYER")
    (if (not (bw:xref-layer row))
      (progn
        (setq name (bw:dxf 2 row) data (entget (tblobjname "LAYER" name))
              layer-rgb (+ layer-rgb (if (assoc 420 data) 1 0))
              layer-book (+ layer-book (if (assoc 430 data) 1 0)))
        (if (bw:junk name recipe) (setq junk (cons name junk))))))
  (princ "\nBaseWash audit")
  (bw:count "Entities with hardcoded colors" bw:hardcoded)
  (bw:count "Non-ByLayer ACI entities (includes ByBlock)" bw:overrides)
  (bw:count "DXF 420 TrueColor entities" bw:rgb)
  (bw:count "DXF 430 ColorBook entities" bw:book)
  (bw:count "DXF 420 TrueColor local layers" layer-rgb)
  (bw:count "DXF 430 ColorBook local layers" layer-book)
  (bw:count "Inline text color codes outside field-bearing text" bw:inline)
  (bw:count "MText entities with fields" bw:field-mtext)
  (bw:count "Layer 0 entities outside block definitions" bw:zero-layer)
  (bw:count "Entities with nonzero Z in recognized coordinate fields" bw:elevated)
  (princ "\n  Layers matching the default clutter rules")
  (bw:names (reverse junk))
  (princ))

(defun bw:clean-field (data layout parent layer aci / en kind current preserved)
  (setq kind (bw:dxf 0 data) preserved T)
  (if (bw:color-change-p data aci)
    (if (and (= aci 256) layout (not parent)
             (if (equal "MODEL" layout)
               (= 1 (getvar "TILEMODE"))
               (equal layout (strcase (getvar "CTAB"))))
             (not (bw:flag 4 (bw:dxf 70 layer)))
             (not (member (bw:dxf 2 layer) bw:relock))
             (progn
               ;; BricsCAD V27 can drop ACAD_FIELD on even a color-only entmod.
               ;; A rejected command is classified by rereading the entity.
               (setq en (bw:dxf -1 data))
               (vl-catch-all-apply 'command-s (list "_.CHPROP" en "" "_Color" "_ByLayer" ""))
               (setq current (entget en) preserved (bw:field-p current))
               (and preserved (not (bw:color-change-p current 256)))))
      (setq bw:changed (1+ bw:changed))
      (setq bw:skipped (bw:tally kind bw:skipped))))
  (if (and preserved (= kind "MTEXT"))
    (setq bw:field-mtext (1+ bw:field-mtext))))

(defun bw:clean-one (data layout safe parent / name layer kind ref aci new text
                                              en field z flatten edit changed group clutter)
  (setq en (bw:dxf -1 data) name (bw:dxf 8 data) kind (bw:dxf 0 data)
        layer (if name (tblsearch "LAYER" name))
        ref (or (bw:reference data) (and parent (bw:reference parent))))
  (if (and layer (not (bw:xref-layer layer)))
    (progn
      (setq clutter (bw:junk name bw:recipe)
            edit (bw:editable data kind parent)
            field (and (not ref) (bw:field-sensitive-p kind) (bw:field-p data)))
      (cond
        (ref
         (if clutter (setq bw:no-freeze (cons name bw:no-freeze))))
        ((and (= "Erase" (nth 1 bw:recipe)) clutter
              (equal "MODEL" layout) (not parent) edit (not field)
              (not (member kind '("ATTRIB" "VERTEX"))))
         (if (not (assoc en bw:erase))
           (setq bw:erase (cons (cons en name) bw:erase))))
        (T
         (if (and (= "Erase" (nth 1 bw:recipe)) clutter)
           (progn
             (setq bw:residual (cons (cons en name) bw:residual))
             (if (and layout (not (member layout '("" "MODEL")))
                      (not (member name bw:layout-freeze)))
               (setq bw:layout-freeze (cons name bw:layout-freeze)))))
         (if (bw:style-color-p kind)
           (setq bw:styled (bw:tally kind bw:styled)))
         (setq aci (if (and (not layout) (= name "0")) 0 256)
               group (bw:report-kind kind data parent)
               z (and (= "Yes" (nth 4 bw:recipe))
                      ;; A legacy 2D polyline stores its elevation on the header.
                      (not (and (= kind "VERTEX") parent (not (bw:flag 88 (bw:dxf 70 parent)))))
                      (bw:has-z data kind)))
         (if field
           (bw:clean-field data layout parent layer aci)
           (progn
             (setq flatten (and z safe edit
                                (if (= kind "ATTRIB")
                                  (bw:attribute-z-safe data parent)
                                  (bw:flattenable data kind)))
                   text (bw:text data kind nil)
                   new (if (> (car text) 0) (cdr text) data))
             (if (bw:color-change-p data aci)
               (setq new (bw:recolor new aci)))
             (if flatten (setq new (bw:flatten new kind)))
             (if (not (equal new data))
               (progn
                 (if (and edit (not (bw:flag 4 (bw:dxf 70 layer))))
                   (progn
                     ;; Reading the polyline header before editing preserves vertex widths.
                     (if (= kind "VERTEX") (entget (bw:dxf -1 parent)))
                     (setq changed (entmod new))))
                 (if changed
                   (setq bw:changed (1+ bw:changed))
                   (setq bw:skipped (bw:tally group bw:skipped)))))))
         (if (and z (or (not flatten) (not changed) (bw:has-z (entget en) kind)))
           (setq bw:z-skipped (bw:tally group bw:z-skipped))))))))

(defun bw:literal-pattern (name / i char result)
  (setq i 1 result "")
  (while (<= i (strlen name))
    (setq char (substr name i 1)
          result (strcat result (if (member char '("#" "@" "." "*" "?" "~" "[" "]" "-" "," "`"))
                                  (strcat "`" char) char))
          i (1+ i)))
  result)

(defun bw:layer-flag-p (name mask)
  (bw:flag mask (bw:dxf 70 (tblsearch "LAYER" name))))

(defun bw:set-layer-flag (name mask enabled option / data flags)
  (if (not (eq enabled (bw:layer-flag-p name mask)))
    (progn
      (setq data (entget (tblobjname "LAYER" name))
            flags (assoc 70 data))
      ;; Preserve all other flags. Use the native command only if needed.
      (entmod (subst (cons 70 (if enabled (+ (cdr flags) mask) (- (cdr flags) mask))) flags data))
      (if (not (eq enabled (bw:layer-flag-p name mask)))
        (command-s "_.-LAYER" option (bw:literal-pattern name) ""))))
  (eq enabled (bw:layer-flag-p name mask)))

(defun bw:set-lock (name lock)
  (bw:set-layer-flag name 4 lock (if lock "_Lock" "_Unlock")))

(defun bw:gray-layer (name aci / en data target pair result)
  (setq en (tblobjname "LAYER" name) data (entget en)
        target (if (< (bw:dxf 62 data) 0) (- aci) aci))
  (if (or (/= target (bw:dxf 62 data)) (assoc 420 data) (assoc 430 data))
    (progn
      (foreach pair data
        (cond
          ((= 62 (car pair)) (setq result (cons (cons 62 target) result)))
          ((not (member (car pair) '(420 430))) (setq result (cons pair result)))))
      (entmod (reverse result))
      (setq data (entget en))
      (if (or (assoc 420 data) (assoc 430 data) (/= target (bw:dxf 62 data)))
        (progn
          (command-s "_.-LAYER" "_Color" (itoa aci) (bw:literal-pattern name) "")
          (setq data (entget en))))
      (if (or (assoc 420 data) (assoc 430 data) (/= target (bw:dxf 62 data)))
        (princ (strcat "\n  ! Could not set ACI color on layer " name))))))

(defun bw:freeze-layer (name)
  (cond
    ((member name bw:no-freeze)
     (princ (strcat "\n  ! Preserved freeze state of Xref insertion layer: " name)))
    ((= (strcase name) (strcase (getvar "CLAYER")))
     (princ (strcat "\n  ! Cannot freeze the current layer: " name)))
    ((not (bw:layer-flag-p name 1))
     (if (bw:set-layer-flag name 1 T "_Freeze")
       (setq bw:frozen (1+ bw:frozen))
       (princ (strcat "\n  ! Could not freeze layer " name))))))

(defun bw:apply-recipe (rows / row name item)
  (foreach row rows
    (if (not (bw:xref-layer row))
      (progn
        (setq name (bw:dxf 2 row))
        (if (bw:flag 4 (bw:dxf 70 row))
          (progn
            (setq bw:relock (cons name bw:relock))
            (bw:set-lock name nil)))
        (bw:gray-layer name (car bw:recipe))
        (if (and (= "Freeze" (nth 1 bw:recipe)) (bw:junk name bw:recipe))
          (setq bw:freeze (cons name bw:freeze))))))
  (bw:visit 'bw:clean-one)
  (foreach item bw:erase
    (setq name (cdr item))
    ;; entdel on an already erased ename restores it. Verify it is still live.
    (if (and (entget (car item))
             (not (bw:flag 4 (bw:dxf 70 (tblsearch "LAYER" name))))
             (entdel (car item)))
      (setq bw:erased (1+ bw:erased))
      (setq bw:residual (cons item bw:residual))))
  (foreach item bw:residual
    (setq name (cdr item))
    (if (and (not (member name bw:freeze)) (entget (car item)))
      (setq bw:freeze (cons name bw:freeze))))
  (foreach name bw:freeze
    (if (member name bw:layout-freeze)
      (princ (strcat "\n  ! Layout objects kept. If frozen, the layer is hidden drawing-wide: " name)))
    (bw:freeze-layer name)))

(defun bw:restore-locks (/ name)
  (foreach name bw:relock
    (if (not (bw:set-lock name T))
      (princ (strcat "\n  ! Could not restore lock on layer " name))))
  (setq bw:relock nil))

(defun bw:purge ()
  (command-s "_.-PURGE" "_Regapps" "*" "_No")
  (command-s "_.-PURGE" "_All" "*" "_No"))

(defun bw:ask (prompt choices default / choice)
  (initget choices)
  (setq choice (getkword prompt))
  (if choice choice default))

(defun bw:pattern (prompt default / pattern)
  (setq pattern (getstring T (strcat "\n" prompt " <" default ">: ")))
  (if (= pattern "") default pattern))

(defun bw:aci-valid (aci)
  (and (<= 1 aci) (<= aci 255)))

(defun bw:prompt-recipe (/ defaults aci mode junk keep z purge)
  (setq defaults (bw:defaults))
  (initget 6)
  (setq aci (bw:value (getint "\nTarget ACI color [1-255] <253>: ") 253))
  (while (not (bw:aci-valid aci))
    (princ "\n  Enter an ACI value from 1 through 255.")
    (initget 6)
    (setq aci (bw:value (getint "\nTarget ACI color [1-255] <253>: ") 253)))
  (setq mode (bw:ask "\nClutter mode [Freeze/Erase] <Freeze>: " "Freeze Erase" "Freeze")
        junk (bw:pattern "Clutter layer patterns" (nth 2 defaults))
        keep (bw:pattern "Protected layer patterns" (nth 3 defaults))
        z (bw:ask "\nZero Z on supported 2D entities [Yes/No] <Yes>: " "Yes No" "Yes")
        purge (bw:ask "\nPurge unused RegApps and named objects [Yes/No] <Yes>: " "Yes No" "Yes"))
  (list aci mode junk keep z purge))

(defun bw:config-path (/ name size)
  (if (= 1 (getvar "DWGTITLED"))
    (progn
      (setq name (getvar "DWGNAME") size (strlen name))
      (if (and (> size 4) (= ".DWG" (strcase (substr name (- size 3)))))
        (setq name (substr name 1 (- size 4))))
      (strcat (getvar "DWGPREFIX") name ".bgclean.cfg"))))

(defun bw:decode (lines / aci layers)
  (if (>= (length lines) 8)
    (progn
      (setq aci (atoi (car lines)) layers lines)
      (repeat 7 (setq layers (cdr layers)))
      (if (and (bw:aci-valid aci) (= (itoa aci) (car lines))
               (member (nth 1 lines) '("Freeze" "Erase"))
               (/= "" (nth 2 lines)) (/= "" (nth 3 lines))
               (member (nth 4 lines) '("Yes" "No"))
               (member (nth 5 lines) '("Yes" "No"))
               (= (itoa (length layers)) (nth 6 lines))
               (not (member "" layers)))
        (list (list aci (nth 1 lines) (nth 2 lines) (nth 3 lines)
                    (nth 4 lines) (nth 5 lines)) layers)))))

(defun bw:open-config (path mode)
  (if (and (getvar "LISPSYS") (/= 0 (getvar "LISPSYS")))
    (open path mode "utf8")
    (open path mode)))

(defun bw:read-config (path / file line collecting lines snapshot latest)
  ;; The last complete snapshot survives a truncated append.
  (if (setq file (bw:open-config path "r"))
    (progn
      (while (setq line (read-line file))
        (cond
          ((= line "BASEWASH 1 BEGIN") (setq collecting T lines nil))
          ((= line "BASEWASH 1 END")
           (if (and collecting (setq snapshot (bw:decode (reverse lines))))
             (setq latest snapshot))
           (setq collecting nil))
          (collecting
           (if (= ">" (substr line 1 1))
             (setq lines (cons (substr line 2) lines))
             (setq collecting nil)))))
      (close file)))
  latest)

(defun bw:write-config (file recipe layers / value name)
  (write-line "" file)
  (write-line "BASEWASH 1 BEGIN" file)
  (write-line (strcat ">" (itoa (car recipe))) file)
  (foreach value (cdr recipe) (write-line (strcat ">" value) file))
  (write-line (strcat ">" (itoa (length layers))) file)
  (foreach name layers (write-line (strcat ">" name) file))
  (write-line "BASEWASH 1 END" file))

(defun bw:diff (names previous / known added name)
  (setq known (mapcar 'strcase previous))
  (foreach name names
    (if (not (member (strcase name) known)) (setq added (cons name added))))
  (bw:count "*** BaseWash | NEW REVISION LAYERS ***" (length added))
  (bw:names (reverse added)))

(defun bw:undo-end (owned)
  (if (and owned (bw:flag 8 (getvar "UNDOCTL")))
    (command-s "_.UNDO" "_End")))

(defun bw:command-busy-p (/ active names)
  (setq active (getvar "CMDACTIVE")
        names (strcase (bw:value (getvar "CMDNAMES") "")))
  ;; A c: command or script may itself register as an ordinary command.
  (or (bw:flag 74 active)
      (and (bw:flag 1 active)
           (not (member names '("" "BGCLEAN" "BGREWASH" "C:BGCLEAN" "C:BGREWASH"
                               "SCRIPT" "SCRIPTCALL" "SCRIPT'BGCLEAN" "SCRIPT'BGREWASH"
                               "SCRIPTCALL'BGCLEAN" "SCRIPTCALL'BGREWASH"))))))

(defun bw:run (path bw:recipe previous / *error* file echo undo owned rows names started row
                   bw:changed bw:skipped bw:z-skipped bw:erased bw:frozen bw:field-mtext bw:styled
                   bw:relock bw:erase bw:residual bw:freeze bw:no-freeze bw:layout-freeze)
  (defun *error* (message)
    (if echo (setvar "CMDECHO" echo))
    (if file (close file))
    (if started
      (progn
        (bw:restore-locks)
        (princ "\nBaseWash stopped. Drawing edits are in the Undo group.")))
    (bw:undo-end owned)
    (if message (princ (strcat "\n  " message)))
    (princ))
  (setq undo (getvar "UNDOCTL"))
  (cond
    ((or (bw:command-busy-p) (equal 1 (getvar "BLOCKEDITOR"))
         (/= "" (bw:value (getvar "REFEDITNAME") "")))
     (princ "\nBaseWash requires an idle drawing outside block and reference editors."))
    ((or (not (bw:flag 1 undo)) (bw:flag 2 undo))
     (princ "\nBaseWash requires full Undo. Set UNDO Control to All and retry."))
    ((not (setq file (bw:open-config path "a")))
     (princ (strcat "\nBaseWash could not open the drawing recipe for writing: " path
                    "\nDrawing unchanged.")))
    (T
     (setq rows (bw:table "LAYER") echo (getvar "CMDECHO")
           bw:changed 0 bw:erased 0 bw:frozen 0 bw:field-mtext 0)
     (foreach row rows (setq names (cons (bw:dxf 2 row) names)))
     (setq names (reverse names))
     (if previous (bw:diff names previous))
     (setvar "CMDECHO" 0)
     (if (not (bw:flag 8 undo))
       (progn
         (setq owned T)
         (command-s "_.UNDO" "_Begin")))
     (if (bw:flag 8 (getvar "UNDOCTL"))
       (progn
         (setq started T)
         (bw:apply-recipe rows)
         (bw:restore-locks)
         (if (= "Yes" (nth 5 bw:recipe)) (bw:purge))
         (command-s "_.REGENALL")
         (bw:undo-end owned)
         (setq started nil owned nil)
         (setvar "CMDECHO" echo)
         (setq echo nil)
         (bw:write-config file bw:recipe names)
         (close file)
         (setq file nil)
         (princ "\nBaseWash finished. Recipe and incoming layer list saved.")
         (bw:count "Entities updated" bw:changed)
         (bw:kind-counts "Entity updates skipped or rejected" bw:skipped)
         (bw:kind-counts "Elevated entities left above or below Z zero" bw:z-skipped)
         (bw:count "MText with fields preserved" bw:field-mtext)
         (bw:count "Model-space entities erased" bw:erased)
         (bw:count "Clutter layers newly frozen" bw:frozen)
         (if bw:styled
           (bw:kind-counts "Entities that may retain style or component colors" bw:styled)))
       (progn
         (setvar "CMDECHO" echo)
         (setq echo nil)
         (close file)
         (setq file nil)
         (princ "\nBaseWash could not open an Undo group. Drawing unchanged.")))))
  (princ))

(defun c:BGCLEAN (/ path recipe)
  (if (setq path (bw:config-path))
    (progn
      (setq recipe (bw:prompt-recipe))
      (if (= "Yes" (bw:ask "\nApply recipe to this drawing [Yes/No] <Yes>: " "Yes No" "Yes"))
        (bw:run path recipe nil)))
    (princ "\nSave the drawing before using BGCLEAN."))
  (princ))

(defun c:BGREWASH (/ path legacy source config)
  (if (setq path (bw:config-path))
    (progn
      (setq legacy (strcat (getvar "DWGPREFIX") ".bgclean.cfg"))
      (cond
        ((setq config (bw:read-config path)) (setq source path))
        ((setq config (bw:read-config legacy)) (setq source legacy))
        ((setq source (getfiled "Select BaseWash recipe" (getvar "DWGPREFIX") "cfg" 0))
         (setq config (bw:read-config source))))
      (if config
        (progn
          (princ (strcat "\nUsing BaseWash recipe: " source))
          (bw:run path (car config) (cadr config)))
        (princ "\nNo complete BaseWash recipe selected. Drawing unchanged.")))
    (princ "\nSave the drawing before using BGREWASH."))
  (princ))

(princ "\nBaseWash loaded. Commands: BGAUDIT, BGCLEAN, BGREWASH.")
(princ)
