;;; BLKMRG.lsp
;;;
;;; Combines two or more block references into one new block, in
;;; place. Pick a useful base point or accept the leftmost reference.
;;; Copy mode keeps the originals and Replace mode uses them
;;; up. A failed merge requests a full undo and warns if AutoCAD cannot
;;; verify that rollback completed.
;;;
;;; Use it: Combine a sign assembly or furniture group into one block
;;; without moving anything.
;;;
;;; Command: BLKMRG   Aliases: BMRG
;;; From the EASYEDIT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (not *BLKMRG-MODE*) (setq *BLKMRG-MODE* "Copy"))

(defun BMG:point-list (value)
  (vlax-safearray->list (vlax-variant-value value))
)

(defun BMG:left-of-p (a b / fuzz)
  (setq fuzz 1e-9)
  (or (< (car a) (- (car b) fuzz))
      (and (equal (car a) (car b) fuzz)
           (< (cadr a) (cadr b))))
)

(defun BMG:object-array (items / array)
  (setq array (vlax-make-safearray vlax-vbObject (cons 0 (1- (length items)))))
  (vlax-safearray-fill array items)
  (vlax-make-variant array)
)

(defun BMG:xref-p (blocks object / record)
  (setq record (vl-catch-all-apply 'vla-Item (list blocks (vla-get-Name object))))
  (and (not (vl-catch-all-error-p record))
       (= :vlax-true (vla-get-IsXRef record)))
)

(defun BMG:attributed-p (object)
  (and (vlax-property-available-p object 'HasAttributes)
       (= :vlax-true (vla-get-HasAttributes object)))
)

(defun BMG:explode-copy (object / copy result)
  (setq copy (vla-Copy object)
        result (vl-catch-all-apply 'vlax-invoke (list copy 'Explode)))
  (if (not (vlax-erased-p copy)) (vla-Delete copy))
  result
)

(defun BMG:insert-readback-p (blocks insert name base layer expected-count / record point)
  (setq record (vla-Item blocks name)
        point (BMG:point-list (vla-get-InsertionPoint insert)))
  (and (not (vlax-erased-p insert))
       (= "AcDbBlockReference" (vla-get-ObjectName insert))
       (= (strcase name) (strcase (vla-get-Name insert)))
       (vlax-property-available-p insert 'EffectiveName)
       (= (strcase name) (strcase (vla-get-EffectiveName insert)))
       (equal base point 1e-8)
       (= (strcase layer) (strcase (vla-get-Layer insert)))
       (equal 1.0 (vla-get-XScaleFactor insert) 1e-8)
       (equal 1.0 (vla-get-YScaleFactor insert) 1e-8)
       (equal 1.0 (vla-get-ZScaleFactor insert) 1e-8)
       (equal 0.0 (vla-get-Rotation insert) 1e-8)
       (= (strcase name) (strcase (vla-get-Name record)))
       (= expected-count (vla-get-Count record)))
)

(defun c:BLKMRG ( / *error* old-error old-cmdecho doc blocks layers space
                    ss key objects object base point name reason
                    undo-open unlocked parts exploded part block copied insert
                    failed count target-layer expected-count verified rollback-result)
  (setq old-error *error*
        old-cmdecho (getvar "CMDECHO")
        doc (vla-get-ActiveDocument (vlax-get-acad-object))
        blocks (vla-get-Blocks doc)
        layers (vla-get-Layers doc)
        space (if (= 1 (getvar "CVPORT")) (vla-get-PaperSpace doc) (vla-get-ModelSpace doc))
        undo-open nil
        unlocked '())

  (defun BMG:rollback (/ ended undone)
    (if (not undo-open)
      T
      (progn
        (setq ended (vl-catch-all-apply 'command-s (list "_.UNDO" "_End")))
        (if (vl-catch-all-error-p ended)
          (strcat "could not close the undo group ("
                  (vl-catch-all-error-message ended) ")")
          (progn
            ;; The group is known closed. Do not report rollback until the
            ;; grouped edit itself has also been successfully undone.
            (setq undo-open nil
                  undone (vl-catch-all-apply 'command-s (list "_.UNDO" "1")))
            (if (vl-catch-all-error-p undone)
              (strcat "the undo group closed, but UNDO 1 failed ("
                      (vl-catch-all-error-message undone) ")")
              T)))))
  )

  (defun *error* (msg)
    (setq rollback-result (BMG:rollback))
    (setvar "CMDECHO" old-cmdecho)
    (setq *error* old-error)
    (if (and msg (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nBLKMRG: " msg)))
    (if (not (eq rollback-result T))
      (princ (strcat "\nBLKMRG: ROLLBACK NOT VERIFIED: " rollback-result
                     ". Stop and inspect the drawing before continuing.")))
    (princ)
  )

  (setq ss (ssget "_I" '((0 . "INSERT"))))
  (while (not ss)
    (initget "Copy Replace")
    (setq key (getkword
      (strcat "\nEnter to select block references, or [Copy/Replace] <select> (now "
              *BLKMRG-MODE* "): ")))
    (if key
      (setq *BLKMRG-MODE* key)
      (setq ss (ssget '((0 . "INSERT")))))
  )

  (cond
    ((< (sslength ss) 2)
     (princ "\nBLKMRG: select two or more block references."))
    (T
     (setq objects '() count 0)
     (repeat (sslength ss)
       (setq objects (cons (vlax-ename->vla-object (ssname ss count)) objects)
             count (1+ count)))

     ;; Fail before editing when the reference cannot be safely flattened.
     (foreach object objects
       (cond
         ((/= "AcDbBlockReference" (vla-get-ObjectName object))
          (setq reason "multiple-insert arrays are not supported; explode the array first."))
         ((BMG:xref-p blocks object)
          (setq reason "xref references are not supported; bind or copy the needed geometry first."))
         ((BMG:attributed-p object)
          (setq reason "attributed references are not flattened silently; use BURST first to preserve visible values."))))

     (if reason
       (princ (strcat "\nBLKMRG: " reason))
       (progn
         (setq base (BMG:point-list (vla-get-InsertionPoint (car objects))))
         (foreach object (cdr objects)
           (setq point (BMG:point-list (vla-get-InsertionPoint object)))
           (if (BMG:left-of-p point base) (setq base point)))

         ;; A useful grip matters after the references become one block. GETPOINT
         ;; reports the current UCS, while the ActiveX geometry below uses WCS.
         ;; Enter preserves the deterministic leftmost-reference default.
         (setq point (getpoint
           "\nPick the merged block base point <leftmost reference>: "))
         (if point (setq base (trans point 1 0)))

         (setq name (getstring T "\nName for the merged block: "))
         (while (and (/= name "") (tblsearch "BLOCK" name))
           (princ (strcat "\n  " name " already exists."))
           (setq name (getstring T "\nName for the merged block: ")))

         (if (= name "")
           (princ "\nBLKMRG: cancelled; no block name was entered.")
           (progn
             (setvar "CMDECHO" 0)
             (command-s "_.UNDO" "_Begin")
             (setq undo-open t parts '() failed nil)

             ;; Unlock only layers touched by the temporary merge, recording each
             ;; one so its original locked state is restored before the undo mark closes.
             (foreach object objects
               (setq key (vla-get-Layer object))
               (if (= :vlax-true (vla-get-Lock (vla-Item layers key)))
                 (progn
                   (vla-put-Lock (vla-Item layers key) :vlax-false)
                   (if (not (member key unlocked)) (setq unlocked (cons key unlocked))))))

             (foreach object objects
               (if (not failed)
                 (progn
                   (setq exploded (BMG:explode-copy object))
                   (if (or (vl-catch-all-error-p exploded) (not exploded))
                     (setq failed "one selected reference could not be exploded.")
                     (foreach part exploded
                       (setq key (vla-get-Layer part))
                       (if (= :vlax-true (vla-get-Lock (vla-Item layers key)))
                         (progn
                           (vla-put-Lock (vla-Item layers key) :vlax-false)
                           (if (not (member key unlocked)) (setq unlocked (cons key unlocked)))))
                       (vla-Move part (vlax-3d-point base) (vlax-3d-point '(0.0 0.0 0.0)))
                       (setq parts (cons part parts)))))))

             (if (not failed)
               (progn
                 (setq block (vla-Add blocks (vlax-3d-point '(0.0 0.0 0.0)) name)
                       copied (vl-catch-all-apply 'vla-CopyObjects
                                (list doc (BMG:object-array parts) block)))
                 (if (vl-catch-all-error-p copied)
                   (setq failed "the flattened geometry could not be copied into a new definition."))))

             (if (not failed)
               (progn
                 (setq target-layer (getvar "CLAYER")
                       expected-count (length parts))
                 (setq insert (vl-catch-all-apply 'vla-InsertBlock
                                (list space (vlax-3d-point base) name 1.0 1.0 1.0 0.0)))
                 (if (vl-catch-all-error-p insert)
                   (setq failed "the new block could not be inserted.")
                   (progn
                     (setq verified (vl-catch-all-apply 'vla-put-Layer
                                      (list insert target-layer)))
                     (if (vl-catch-all-error-p verified)
                       (setq failed "the new block layer could not be set and verified.")
                       (progn
                         (setq verified (vl-catch-all-apply 'BMG:insert-readback-p
                                          (list blocks insert name base target-layer expected-count)))
                         (if (or (vl-catch-all-error-p verified) (not verified))
                           (setq failed "the inserted reference or target definition failed read-back verification."))))))))

             (if (not failed)
               (progn
                 (foreach part parts (if (not (vlax-erased-p part)) (vla-Delete part)))
                 (if (= *BLKMRG-MODE* "Replace")
                   (foreach object objects (vla-Delete object)))
                 (foreach key unlocked (vla-put-Lock (vla-Item layers key) :vlax-true))
                 (command-s "_.UNDO" "_End")
                 (setq undo-open nil)
                 (princ
                   (strcat "\nBLKMRG: block " name " made from " (itoa (length objects))
                           " references and inserted in place"
                           (if (= *BLKMRG-MODE* "Copy")
                             ". The originals are kept."
                             ". The originals were replaced."))))
               (progn
                 (setq rollback-result (BMG:rollback))
                 (if (eq rollback-result T)
                   (princ (strcat "\nBLKMRG: " failed " The entire merge was rolled back."))
                   (princ (strcat "\nBLKMRG: " failed
                                  " ROLLBACK NOT VERIFIED: " rollback-result
                                  ". Stop and inspect the drawing before continuing.")))))))))))

  (setvar "CMDECHO" old-cmdecho)
  (setq *error* old-error)
  (princ)
)

(defun c:BMRG () (c:BLKMRG))

(princ "\nBLKMRG loaded. Type BLKMRG to run it.")
(princ)
