;;; ==========================================================================
;;; SYSTEM      : Civil & Infrastructure CAD Automation Suite
;;; MODULE      : tmerge.lsp
;;; COMMAND     : TMERGE (Aliases: MERGETXT, JOINLVL)
;;; DESCRIPTION : High-Speed Pair-Matching Survey Level Merger (v3.1)
;;;               Joins split survey level texts on the same layer
;;;               (e.g. "6." + ".21" -> "6.21", optional ".73" + ".17" -> "73.17").
;;;               - Preserves the O(n log n) Y-sweep & O(1) handle-hash engine
;;;               - Refactored to JRK Suite Architecture:
;;;                   * Locally scoped helpers (zero global function pollution)
;;;                   * jrk-core.lsp hooks via `boundp` with standalone fallbacks
;;;                   * `#` layer wildcard escaping & locked-layer safeguard
;;;                   * Click-through sample picker & AutoCAD 2024+/LT safe *error*
;;; COMPATIBILITY: Universal (AutoCAD, AutoCAD LT 2024+, GstarCAD, ZWCAD)
;;; ==========================================================================

(vl-load-com)

(defun c:tmerge ( / *error* oldCmd oldDimzin undoOn
                    ;; --- configuration & session state ---
                    gapInput leadInput leadMode
                    ;; --- cleanup tracking ---
                    hashPrefix usedItems
                    ;; --- suite core adapters ---
                    esc-filter get-text put-text
                    ;; --- pure string & classification helpers ---
                    tm:trim tm:digits-p tm:alpha-p tm:kind tm:join
                    ;; --- spatial & pair-matching engine ---
                    tm:info tm:sorty tm:classify tm:find-pairs tm:apply-pairs
                    ;; --- UI & selection helpers ---
                    pick-sample-text select-targets cleanup-hash-syms
                    ;; --- execution variables ---
                    ss classified aList bList maxH pairs mergedCount )

  ;; =========================================================================
  ;; 1. USER SETTINGS & SYSTEM SETUP
  ;; =========================================================================
  (if (null *tm-gap*) (setq *tm-gap* 1500.0))

  (setq oldCmd     (getvar "CMDECHO")
        oldDimzin  (getvar "DIMZIN")
        undoOn     nil
        hashPrefix nil
        usedItems  nil)
  (setvar "CMDECHO" 0)
  (setvar "DIMZIN" 0)

  ;; =========================================================================
  ;; 2. ERROR HANDLING & CLEANUP (AutoCAD 2024+ / LT 2024+ / GstarCAD Safe)
  ;; =========================================================================
  (defun cleanup-hash-syms ( / it)
    (if (and hashPrefix usedItems)
      (foreach it usedItems
        (set (read (strcat hashPrefix (nth 1 it))) nil)
      )
    )
    (setq hashPrefix nil usedItems nil)
  )

  (defun *error* (msg)
    (cleanup-hash-syms)
    (if undoOn
      (progn
        (if (boundp 'command-s)
          (vl-catch-all-apply '(lambda () (command-s "_.UNDO" "_End")))
          (vl-catch-all-apply '(lambda () (command "_.UNDO" "_End")))
        )
        (setq undoOn nil)
      )
    )
    (if oldDimzin (setvar "DIMZIN" oldDimzin))
    (if oldCmd    (setvar "CMDECHO" oldCmd))
    (if (and msg (not (member (strcase msg) '("CONSOLE BREAK" "FUNCTION CANCELLED" "QUIT / EXIT ABORT"))))
      (princ (strcat "\n[TMERGE Error]: " msg))
    )
    (princ)
  )

  ;; =========================================================================
  ;; 3. JRK SUITE CORE ADAPTERS (jrk-core.lsp Hooks + Standalone Fallbacks)
  ;; =========================================================================
  (defun esc-filter (str / idx ch out)
    (if (boundp 'jrk:esc-filter)
      (jrk:esc-filter str)
      (progn
        (setq out "" idx 1)
        (if str
          (while (<= idx (strlen str))
            (setq ch (substr str idx 1))
            (if (member ch '("`" "*" "?" "#" "@" "." "~" "[" "]" ","))
              (setq out (strcat out "`" ch))
              (setq out (strcat out ch))
            )
            (setq idx (1+ idx))
          )
        )
        out
      )
    )
  )

  (defun get-text (ent / elist typ res obj item)
    (if (boundp 'jrk:get-text)
      (jrk:get-text ent)
      (progn
        (setq elist (entget ent)
              typ   (cdr (assoc 0 elist))
              res   nil)
        (if (boundp 'getpropertyvalue)
          (setq res (vl-catch-all-apply 'getpropertyvalue
                      (list ent (if (= typ "MTEXT") "Contents" "TextString"))))
        )
        (if (or (null res) (vl-catch-all-error-p res) (/= (type res) 'STR) (= res ""))
          (progn
            (setq obj (vl-catch-all-apply 'vlax-ename->vla-object (list ent)))
            (if (and obj (not (vl-catch-all-error-p obj)))
              (setq res (vl-catch-all-apply 'vlax-get-property (list obj 'TextString)))
            )
          )
        )
        (if (or (null res) (vl-catch-all-error-p res) (/= (type res) 'STR) (= res ""))
          (cond
            ((= typ "MTEXT")
             (setq res "")
             (foreach item elist
               (if (and (or (= (car item) 3) (= (car item) 1))
                        (= (type (cdr item)) 'STR))
                 (setq res (strcat res (cdr item)))
               )
             ))
            (T
             (setq res (if (assoc 1 elist) (cdr (assoc 1 elist)) "")))
          )
        )
        (if (and res (= (type res) 'STR)) res "")
      )
    )
  )

  (defun put-text (ent newTxt / elist typ newElist item obj)
    (if (boundp 'jrk:put-text)
      (jrk:put-text ent newTxt)
      (progn
        (setq elist (entget ent)
              typ   (cdr (assoc 0 elist)))
        (cond
          ((= typ "MTEXT")
           (setq newElist nil)
           (foreach item elist
             (if (/= (car item) 3)
               (if (= (car item) 1)
                 (setq newElist (cons (cons 1 newTxt) newElist))
                 (setq newElist (cons item newElist))
               )
             )
           )
           (entmod (reverse newElist))
           (if (boundp 'setpropertyvalue)
             (vl-catch-all-apply 'setpropertyvalue (list ent "Contents" newTxt))
           )
           (setq obj (vl-catch-all-apply 'vlax-ename->vla-object (list ent)))
           (if (and obj (not (vl-catch-all-error-p obj)))
             (progn
               (vl-catch-all-apply 'vlax-put-property (list obj 'TextString newTxt))
               (vl-catch-all-apply 'vla-update (list obj))
             )
           ))
          (T
           (if (assoc 1 elist)
             (entmod (subst (cons 1 newTxt) (assoc 1 elist) elist))
           ))
        )
        (entupd ent)
      )
    )
  )

  ;; =========================================================================
  ;; 4. PURE STRING PARSING & FRAGMENT CLASSIFICATION HELPERS
  ;; =========================================================================
  (defun tm:trim (s / len i1 i2)
    (if (or (null s) (/= (type s) 'STR))
      ""
      (progn
        (setq len (strlen s) i1 1 i2 len)
        (while (and (<= i1 len) (member (substr s i1 1) '(" " "\t" "\r" "\n")))
          (setq i1 (1+ i1))
        )
        (while (and (>= i2 i1) (member (substr s i2 1) '(" " "\t" "\r" "\n")))
          (setq i2 (1- i2))
        )
        (if (> i1 i2) "" (substr s i1 (1+ (- i2 i1))))
      )
    )
  )

  (defun tm:digits-p (s / len i ok a)
    (setq len (strlen s) i 1 ok (> len 0))
    (while (and ok (<= i len))
      (setq a (ascii (substr s i 1)))
      (if (or (< a 48) (> a 57)) (setq ok nil))
      (setq i (1+ i))
    )
    ok
  )

  (defun tm:alpha-p (s / len i ok a)
    (setq len (strlen s) i 1 ok (> len 0))
    (while (and ok (<= i len))
      (setq a (ascii (strcase (substr s i 1))))
      (if (or (< a 65) (> a 90)) (setq ok nil))
      (setq i (1+ i))
    )
    ok
  )

  ;; 'L  = left piece   "6." / "-6." / "+6."
  ;; 'R  = right piece  ".21"
  ;; 'RS = right piece with letter suffix  ".27IL", ".27GL", ".27RL"
  (defun tm:kind (s / len body rest j)
    (setq len (strlen s))
    (cond
      ((< len 2) nil)
      ((= (substr s len 1) ".")
       (setq body (substr s 1 (1- len)))
       (if (member (substr body 1 1) '("-" "+")) (setq body (substr body 2)))
       (if (tm:digits-p body) 'L nil))
      ((= (substr s 1 1) ".")
       (setq rest (substr s 2) j 1)
       (while (and (<= j (strlen rest))
                   (tm:digits-p (substr rest j 1)))
         (setq j (1+ j))
       )
       (cond
         ((= j 1) nil)
         ((> j (strlen rest)) 'R)
         ((tm:alpha-p (substr rest j)) 'RS)
         (T nil)
       ))
      (T nil)
    )
  )

  (defun tm:join (a b / sa sb)
    (setq sa (tm:trim a) sb (tm:trim b))
    (if (= (substr sa (strlen sa) 1) ".")
      (strcat sa (substr sb 2))    ;; "28." + ".26" -> "28.26"
      (strcat (substr sa 2) sb)    ;; ".73" + ".17" -> "73.17"
    )
  )

  ;; =========================================================================
  ;; 5. CORE PAIR-MATCHING ENGINE (Y-Sweep + Greedy 1-to-1 Nearest Pairs)
  ;; =========================================================================
  ;; Returns (ent handle text xmin xmax ymid height) in WCS, or nil
  (defun tm:info (e / ed h obj mn mx a b)
    (setq ed (entget e)
          h  (cdr (assoc 40 ed)))
    (if (or (null h) (<= h 0.0)) (setq h 1.0))
    (setq obj (vl-catch-all-apply 'vlax-ename->vla-object (list e)))
    (if (and obj
             (not (vl-catch-all-error-p obj))
             (not (vl-catch-all-error-p
                    (vl-catch-all-apply 'vla-getboundingbox (list obj 'mn 'mx)))))
      (progn
        (setq a (vlax-safearray->list mn)
              b (vlax-safearray->list mx))
        (list e
              (cdr (assoc 5 ed))
              (tm:trim (get-text e))
              (car a)
              (car b)
              (/ (+ (cadr a) (cadr b)) 2.0)
              h)
      )
      nil
    )
  )

  (defun tm:sorty (lst)
    (vl-sort lst '(lambda (p q) (< (nth 5 p) (nth 5 q))))
  )

  ;; Stage 1: Classify selection set into (list aList bList maxH)
  (defun tm:classify (ss allowLeadDot / i e info k outA outB mH)
    (setq i 0 outA nil outB nil mH 0.0)
    (repeat (sslength ss)
      (setq e    (ssname ss i)
            i    (1+ i)
            info (tm:info e))
      (if info
        (progn
          (setq k  (tm:kind (nth 2 info))
                mH (max mH (nth 6 info)))
          (cond
            ((eq k 'L)
             (setq outA (cons info outA)))
            ((eq k 'R)
             (setq outB (cons info outB))
             (if allowLeadDot (setq outA (cons info outA))))
            ((eq k 'RS)
             (setq outB (cons info outB)))
          )
        )
      )
    )
    (list outA outB mH)
  )

  ;; Stage 2: Sorted Y-sweep candidate pair finder (avoids O(n^2) scan)
  (defun tm:find-pairs (listA listB mH maxGap / bS aS ptr q a b ya h dx dy out)
    (setq bS  (tm:sorty listB)
          aS  (tm:sorty listA)
          ptr bS
          out nil)
    (foreach a aS
      (setq ya (nth 5 a))
      (while (and ptr (< (nth 5 (car ptr)) (- ya mH)))
        (setq ptr (cdr ptr))
      )
      (setq q ptr)
      (while (and q (<= (nth 5 (car q)) (+ ya mH)))
        (setq b (car q) q (cdr q))
        (if (/= (nth 1 a) (nth 1 b))
          (progn
            (setq h  (max (nth 6 a) (nth 6 b))
                  dx (- (nth 3 b) (nth 4 a))
                  dy (abs (- (nth 5 a) (nth 5 b))))
            (if (and (>= dx (* -0.5 h))
                     (<= dx maxGap)
                     (<= dy (* 0.6 h)))
              (setq out (cons (list (+ dx (* 4.0 dy)) a b) out))
            )
          )
        )
      )
    )
    out
  )

  ;; Stage 3: Greedy closest-first 1-to-1 pair application via O(1) symbol hash
  (defun tm:apply-pairs (candPairs listA listB / p a b symA symB nm)
    (setq hashPrefix (strcat "_tm" (itoa (setq *tm-run* (1+ (if *tm-run* *tm-run* 0)))) "_")
          usedItems  (append listA listB)
          nm         0)
    (foreach p (vl-sort candPairs '(lambda (x y) (< (car x) (car y))))
      (setq a    (cadr p)
            b    (caddr p)
            symA (read (strcat hashPrefix (nth 1 a)))
            symB (read (strcat hashPrefix (nth 1 b))))
      (if (not (or (boundp symA) (boundp symB)))
        (progn
          (set symA T)
          (set symB T)
          (put-text (car a) (tm:join (nth 2 a) (nth 2 b)))
          (entdel (car b))
          (setq nm (1+ nm))
        )
      )
    )
    (cleanup-hash-syms)
    nm
  )

  ;; =========================================================================
  ;; 6. SELECTION & LOCKED-LAYER GUARD HELPERS
  ;; =========================================================================
  (defun pick-sample-text ( / sel e pt ssPick)
    (setq sel (entsel "\nClick ONE sample text on the target layer (or Enter to select manually): "))
    (if sel
      (progn
        (setq e  (car sel)
              pt (cadr sel))
        (if (member (cdr (assoc 0 (entget e))) '("TEXT" "MTEXT"))
          e
          (if (setq ssPick (ssget pt '((0 . "TEXT,MTEXT"))))
            (ssname ssPick 0)
            nil
          )
        )
      )
      nil
    )
  )

  (defun select-targets ( / refEnt lay layRec layFlags escLay ssSel)
    (setq refEnt (pick-sample-text))
    (if refEnt
      (progn
        (setq lay      (cdr (assoc 8 (entget refEnt)))
              layRec   (tblsearch "LAYER" lay)
              layFlags (if layRec (cdr (assoc 70 layRec)) 0))
        (if (= (logand layFlags 4) 4)
          (progn
            (alert (strcat "ERROR: Layer \"" lay "\" is currently LOCKED!\n\nPlease unlock the layer and run TMERGE again."))
            nil
          )
          (progn
            (setq escLay (esc-filter lay))
            (princ (strcat "\nTarget Layer [" lay "]: Select texts (window), or press Enter for ALL on that layer: "))
            (setq ssSel (ssget (list '(0 . "TEXT,MTEXT") (cons 8 escLay))))
            (if (null ssSel)
              (setq ssSel (ssget "_X" (list '(0 . "TEXT,MTEXT") (cons 8 escLay) (cons 410 (getvar "CTAB")))))
            )
            ssSel
          )
        )
      )
      (progn
        (princ "\nSelect texts to merge: ")
        (ssget '((0 . "TEXT,MTEXT")))
      )
    )
  )

  ;; =========================================================================
  ;; 7. MAIN WORKFLOW CONTROLLER
  ;; =========================================================================
  (princ "\nCommand: TMERGE v3.1 (High-Speed Pair-Matching Level Merger)")

  ;; Settings prompts
  (initget 6)
  (setq gapInput (getreal (strcat "\nMax gap between the two pieces (drawing units) <"
                                  (rtos *tm-gap* 2 1) ">: ")))
  (if gapInput (setq *tm-gap* gapInput))

  (initget "Yes No")
  (setq leadInput (getkword "\nAlso join \".73\" + \".17\" style (both start with dot)? [Yes/No] <No>: "))
  (setq leadMode (= leadInput "Yes"))

  ;; Selection & execution pipeline
  (setq ss (select-targets))
  (if (or (null ss) (< (sslength ss) 2))
    (princ "\n>> Need at least 2 TEXT/MTEXT objects.")
    (progn
      (command "_.UNDO" "_Begin")
      (setq undoOn T)

      (setq classified  (tm:classify ss leadMode)
            aList       (nth 0 classified)
            bList       (nth 1 classified)
            maxH        (nth 2 classified)
            pairs       (tm:find-pairs aList bList maxH *tm-gap*)
            mergedCount (tm:apply-pairs pairs aList bList))

      (command "_.UNDO" "_End")
      (setq undoOn nil)
      (princ (strcat "\n>> TMERGE done. Merged " (itoa mergedCount)
                     " pair(s) from " (itoa (sslength ss)) " texts."))
    )
  )

  (if oldDimzin (setvar "DIMZIN" oldDimzin))
  (if oldCmd    (setvar "CMDECHO" oldCmd))
  (princ)
)

;; Quick Command Aliases
(defun c:mergetxt () (c:tmerge))
(defun c:joinlvl ()  (c:tmerge))
(princ "\nTMERGE v3.1 loaded. Type TMERGE, MERGETXT, or JOINLVL.")
(princ)