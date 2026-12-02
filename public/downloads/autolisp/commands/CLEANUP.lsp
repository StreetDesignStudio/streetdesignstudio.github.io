;;; CLEANUP.lsp
;;;
;;; One pass: saves open drawings (if save-all is on), reloads every
;;; xref, saves, consolidates layers (as LAYCLN), uppercases layer
;;; names, applies freeze and no-plot patterns, audits and purges.
;;; Reports everything it changed.
;;;
;;; Use it: End-of-day housekeeping in one command. Because it merges
;;; layers and purges, keep it for your own drawings and keep a saved
;;; copy.
;;;
;;; Command: CLEANUP
;;; From the EASYWORKFLOW suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(if (not (boundp '*xrl-saveall*)) (setq *xrl-saveall* T))

(setq *xrl-saveall* T)

(defun EL:alllayers (inc-xref / tbl nm lst)
  (setq lst nil)
  (setq tbl (tblnext "LAYER" T))
  (while tbl
    (setq nm (cdr (assoc 2 tbl)))
    (if (or inc-xref (not (vl-string-search "|" nm)))
      (setq lst (cons nm lst))
    )
    (setq tbl (tblnext "LAYER"))
  )
  (vl-sort lst '(lambda (a b) (< (strcase a) (strcase b))))
)

(defun EL:matchesany (ly patterns / p found)
  (setq found nil)
  (foreach p patterns
    (if (and (not found) (wcmatch (strcase ly) (strcase p)))
      (setq found T)
    )
  )
  found
)

(defun EL:frozenp (ly / tbl)
  (setq tbl (tblsearch "LAYER" ly))
  (if tbl (= 1 (logand 1 (cdr (assoc 70 tbl)))) nil)
)

(defun EL:joincsv (lst / s ly)
  (setq s "")
  (foreach ly lst
    (setq s (if (= s "") ly (strcat s "," ly)))
  )
  s
)

(defun NPLF:getnoplot (doc lname / lyr res val)
  (setq val nil)
  (setq res
    (vl-catch-all-apply
      '(lambda ()
         (setq lyr (vla-Item (vla-get-Layers doc) lname))
         (setq val (= (vla-get-Plottable lyr) :vlax-false))
       )
    )
  )
  (if (vl-catch-all-error-p res) nil val)
)

(defun NPLF:setnoplot (doc lname / lyr res)
  (setq res
    (vl-catch-all-apply
      '(lambda ()
         (setq lyr (vla-Item (vla-get-Layers doc) lname))
         (vla-put-Plottable lyr :vlax-false)
       )
    )
  )
  (if (vl-catch-all-error-p res)
    (princ (strcat "\n  ERROR setting NOPLOT on layer: " lname))
  )
)

(defun EL:vpfreeze-alllayouts (matchlist / clyr ss i ent ed newd xd lo lyrobjs
                                 nm vpcount added)
  (setq clyr (getvar "CLAYER"))
  (setq matchlist
    (vl-remove-if '(lambda (n) (= (strcase n) (strcase clyr))) matchlist)
  )

  (setq lyrobjs nil)
  (foreach nm matchlist
    (if (tblobjname "LAYER" nm)
      (setq lyrobjs (cons (tblobjname "LAYER" nm) lyrobjs))
    )
  )

  (setq vpcount 0)
  (setq added 0)

  (if (and lyrobjs (setq ss (ssget "_X" '((0 . "VIEWPORT")))))
    (progn
      (setq i 0)
      (repeat (sslength ss)
        (setq ent (ssname ss i))
        (setq ed (entget ent))

        (if (/= 1 (cdr (assoc 69 ed)))
          (progn
            (setq xd (assoc -3 ed))
            (setq newd (vl-remove-if '(lambda (x) (= -3 (car x))) ed))
            (foreach lo lyrobjs
              (if (not (member (cons 331 lo) newd))
                (progn
                  (setq newd (append newd (list (cons 331 lo))))
                  (setq added (1+ added))
                )
              )
            )
            (if xd (setq newd (append newd (list xd))))
            (if (not (equal newd ed))
              (if (not (vl-catch-all-error-p
                         (vl-catch-all-apply 'entmod (list newd))))
                (setq vpcount (1+ vpcount))
              )
            )
          )
        )
        (setq i (1+ i))
      )
    )
  )
  (if (> vpcount 0) (command "_.REGENALL"))
  (list vpcount added)
)

(defun EL:freeze-noplot (doc / all clyr globalfreezepatterns stdpatterns
                              freezelist candidatelist ly newlynoplot)
  (setq all (EL:alllayers T))
  (setq clyr (getvar "CLAYER"))
  (setq globalfreezepatterns (EL:std-global-freeze-patterns))
  (setq stdpatterns (EL:std-vp-patterns))

  (setq freezelist nil)
  (foreach ly all
    (if (and (EL:matchesany ly globalfreezepatterns)
             (not (EL:matchesany ly (EL:cfg-noplotonly)))
             (/= (strcase ly) (strcase clyr))
             (not (EL:frozenp ly)))
      (setq freezelist (cons ly freezelist))
    )
  )
  (setq freezelist (reverse freezelist))

  (setq candidatelist nil)
  (foreach ly all
    (if (EL:matchesany ly stdpatterns)
      (setq candidatelist (cons ly candidatelist))
    )
  )
  (setq candidatelist (reverse candidatelist))

  (if freezelist
    (command "._-LAYER" "_F" (EL:joincsv freezelist) "")
  )

  (setq newlynoplot nil)
  (foreach ly candidatelist
    (if (not (NPLF:getnoplot doc ly))
      (progn
        (NPLF:setnoplot doc ly)
        (setq newlynoplot (cons ly newlynoplot))
      )
    )
  )
  (list freezelist (reverse newlynoplot) candidatelist)
)

(defun EL:capslayers (doc / allLayers lyrNames layerName lname
                        renamed conflicts alreadyupper upperName lyr res)
  (setq allLayers (vla-get-Layers doc))
  (setq lyrNames nil)
  (vlax-for lyr allLayers
    (setq layerName (vla-get-Name lyr))
    (if (not (vl-string-search "|" layerName))
      (setq lyrNames (cons layerName lyrNames))
    )
  )
  (setq renamed nil conflicts nil alreadyupper 0)
  (foreach lname lyrNames
    (setq upperName (strcase lname))
    (if (= lname upperName)
      (setq alreadyupper (1+ alreadyupper))
      (progn
        (setq res
          (vl-catch-all-apply
            '(lambda ()
               (setq lyr (vla-Item (vla-get-Layers doc) lname))
               (vla-put-Name lyr upperName)
             )
          )
        )
        (if (vl-catch-all-error-p res)
          (setq conflicts (cons lname conflicts))
          (setq renamed (cons (cons lname upperName) renamed))
        )
      )
    )
  )
  (list (reverse renamed) (reverse conflicts) alreadyupper)
)

(defun LAYCLN:candidates ( / all out ly doc)
  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setq all (EL:alllayers nil))
  (setq out nil)
  (foreach ly all
    (if (and (/= (EL:cfg-work) "") (wcmatch (strcase ly) (strcase (EL:cfg-work)))
             (NPLF:getnoplot doc ly))
      (setq out (cons ly out))
    )
  )
  (reverse out)
)

(defun LAYCLN:movelayer (fromlayer tolayer / e ed cnt)
  (setq cnt 0)
  (setq e (entnext))
  (while e
    (setq ed (entget e))
    (if (and ed (assoc 8 ed) (= (strcase (cdr (assoc 8 ed))) (strcase fromlayer)))
      (progn
        (entmod (subst (cons 8 tolayer) (assoc 8 ed) ed))
        (setq cnt (1+ cnt))
      )
    )
    (setq e (entnext e))
  )
  cnt
)

(defun LAYCLN:mergegroup (grouplist / sorted keeper redundant ly total moved preferred)
  (if (< (length grouplist) 2)
    nil
    (progn
      (setq sorted (vl-sort grouplist '(lambda (a b) (< (strcase a) (strcase b)))))
      (setq preferred
        (car (vl-remove-if-not '(lambda (n) (and (/= (EL:cfg-keeper) "") (= (strcase n) (strcase (EL:cfg-keeper))))) sorted))
      )
      (setq keeper (if preferred preferred (EL:choose-keeper sorted)))
      (setq redundant (vl-remove keeper sorted))
      (setq total 0)
      (foreach ly redundant
        (setq moved (LAYCLN:movelayer ly keeper))
        (setq total (+ total moved))
        (princ (strcat "\n  " ly "  ->  " keeper "  (" (itoa moved) " entit"
                       (if (= moved 1) "y" "ies") ")"))
      )
      (list keeper (length redundant) total)
    )
  )
)

(defun LAYCLN:merge-all (doc / cand frozengrp thawedgrp ly frozenresult
                               thawedresult totalgroups totalemptied totalmoved)
  (setq cand (LAYCLN:candidates))
  (setq totalgroups 0 totalemptied 0 totalmoved 0)
  (if cand
    (progn
      (setq frozengrp nil thawedgrp nil)
      (foreach ly cand
        (if (EL:frozenp ly)
          (setq frozengrp (cons ly frozengrp))
          (setq thawedgrp (cons ly thawedgrp))
        )
      )
      (setq frozenresult (LAYCLN:mergegroup frozengrp))
      (if frozenresult
        (progn
          (setq totalgroups (1+ totalgroups))
          (setq totalemptied (+ totalemptied (nth 1 frozenresult)))
          (setq totalmoved (+ totalmoved (nth 2 frozenresult)))
        )
      )
      (setq thawedresult (LAYCLN:mergegroup thawedgrp))
      (if thawedresult
        (progn
          (setq totalgroups (1+ totalgroups))
          (setq totalemptied (+ totalemptied (nth 1 thawedresult)))
          (setq totalmoved (+ totalmoved (nth 2 thawedresult)))
        )
      )
    )
  )
  (list totalgroups totalemptied totalmoved cand frozengrp thawedgrp frozenresult thawedresult)
)

(defun EL:prefix-corename (ly / n remainder pfx)
  (setq n (EL:leading-underscore-count ly))
  (setq remainder (substr ly (1+ n)))
  (setq pfx (strcase (EL:cfg-prefix)))
  (if (and (/= pfx "")
           (> (strlen remainder) (1+ (strlen pfx)))
           (= (strcase (substr remainder 1 (1+ (strlen pfx)))) (strcat pfx "-")))
    (cons (substr remainder (+ (strlen pfx) 2)) T)
    (cons remainder nil)
  )
)

(defun EL:prefix-candidates ( / all prefixmap nonprefixmap ly info core
                                isprefix pairs entry core2 lname match)
  (setq all (EL:alllayers nil))
  (setq prefixmap nil nonprefixmap nil)
  (foreach ly all
    (setq info (EL:prefix-corename ly))
    (setq core (strcase (car info)) isprefix (cdr info))
    (if isprefix
      (setq prefixmap (cons (cons core ly) prefixmap))
      (setq nonprefixmap (cons (cons core ly) nonprefixmap))
    )
  )
  (setq pairs nil)
  (foreach entry nonprefixmap
    (setq core2 (car entry) lname (cdr entry))
    (setq match (cdr (assoc core2 prefixmap)))
    (if match
      (setq pairs (cons (cons lname match) pairs))
    )
  )
  (reverse pairs)
)

(defun EL:prefix-claimed ( / pairs out p)
  (setq pairs (EL:prefix-candidates))
  (setq out nil)
  (foreach p pairs
    (setq out (cons (car p) (cons (cdr p) out)))
  )
  out
)

(defun EL:prefix-merge-all (doc / pairs p src keeper moved totalpairs totalmoved)
  (setq pairs (EL:prefix-candidates))
  (setq totalpairs 0 totalmoved 0)
  (foreach p pairs
    (setq src (car p) keeper (cdr p))
    (if (and (equal (EL:frozenp src) (EL:frozenp keeper))
             (equal (NPLF:getnoplot doc src) (NPLF:getnoplot doc keeper)))
      (progn
        (setq moved (LAYCLN:movelayer src keeper))
        (setq totalpairs (1+ totalpairs))
        (setq totalmoved (+ totalmoved moved))
        (princ (strcat "\n  " src "  ->  " keeper "  (" (itoa moved) " entit"
                       (if (= moved 1) "y" "ies") ")"))
      )
    )
  )
  (list totalpairs totalmoved)
)

(defun EL:MIN-LETTERKEY-LEN () 3)

(defun EL:letterkey (name / i n ch code out)
  (setq out "" i 1 n (strlen name))
  (while (<= i n)
    (setq ch (substr name i 1))
    (setq code (ascii ch))
    (if (or (and (>= code 65) (<= code 90)) (and (>= code 97) (<= code 122)))
      (setq out (strcat out (strcase ch)))
    )
    (setq i (1+ i))
  )
  out
)

(defun EL:strip-lead-zeros (s)
  (while (and (> (strlen s) 1) (= (substr s 1 1) "0"))
    (setq s (substr s 2))
  )
  s
)

(defun EL:numseg-sig (name / i n ch code seg alld out)
  (setq out "" seg "" alld T i 1 n (strlen name))
  (while (<= i (1+ n))
    (setq ch (if (<= i n) (substr name i 1) "-"))
    (setq code (ascii ch))
    (cond
      ((and (>= code 48) (<= code 57))
        (setq seg (strcat seg ch))
      )
      ((or (and (>= code 65) (<= code 90)) (and (>= code 97) (<= code 122)))
        (setq seg (strcat seg ch) alld nil)
      )
      (T
        (if (and (> (strlen seg) 0) alld)
          (setq out (strcat out "-" (EL:strip-lead-zeros seg)))
        )
        (setq seg "" alld T)
      )
    )
    (setq i (1+ i))
  )
  out
)

(defun EL:numbered-key (ly key / sig)
  (setq sig (if (EL:matchesany ly (EL:std-global-freeze-patterns)) "" (EL:numseg-sig ly)))
  (if (= sig "") key (strcat key "|" sig))
)

(defun EL:letterkey-candidates ( / all out ly key wkcand prefixclaimed minlen)
  (setq wkcand (LAYCLN:candidates))
  (setq prefixclaimed (EL:prefix-claimed))
  (setq all (EL:alllayers nil))
  (setq minlen (EL:MIN-LETTERKEY-LEN))
  (setq out nil)
  (foreach ly all
    (if (and (not (member ly wkcand))
             (not (member ly prefixclaimed))
             (/= (strcase ly) "0")
             (/= (strcase ly) "DEFPOINTS"))
      (progn
        (setq key (EL:letterkey ly))
        (if (>= (strlen key) minlen)
          (setq out (cons (cons ly (EL:numbered-key ly key)) out))
        )
      )
    )
  )
  (reverse out)
)

(defun EL:group-by-letterkey (pairs / buckets p idx)
  (setq buckets nil)
  (foreach p pairs
    (setq idx (assoc (cdr p) buckets))
    (if idx
      (setq buckets (subst (cons (cdr p) (cons (car p) (cdr idx))) idx buckets))
      (setq buckets (cons (cons (cdr p) (list (car p))) buckets))
    )
  )
  (vl-remove-if '(lambda (b) (< (length (cdr b)) 2)) buckets)
)

(defun EL:MANY-ENTITIES-THRESHOLD () 10)

(defun EL:SIMILAR-RATIO-THRESHOLD () 0.5)

(defun EL:onp (doc ly / lyr val)
  (setq val T)
  (vl-catch-all-apply
    '(lambda ()
       (setq lyr (vla-Item (vla-get-Layers doc) ly))
       (setq val (= (vla-get-LayerOn lyr) :vlax-true))
     )
  )
  val
)

(defun EL:state-sig (doc ly)
  (list (EL:frozenp ly) (EL:onp doc ly) (NPLF:getnoplot doc ly))
)

(defun EL:state-label (sig / frz onn nop)
  (setq frz (nth 0 sig) onn (nth 1 sig) nop (nth 2 sig))
  (strcat (if frz "FROZEN" "THAWED") ", " (if onn "ON" "OFF") ", " (if nop "NOPLOT" "PLOT"))
)

(defun EL:group-by-statesig (doc names / buckets ly sig idx)
  (setq buckets nil)
  (foreach ly names
    (setq sig (EL:state-sig doc ly))
    (setq idx (assoc sig buckets))
    (if idx
      (setq buckets (subst (cons sig (cons ly (cdr idx))) idx buckets))
      (setq buckets (cons (cons sig (list ly)) buckets))
    )
  )
  (vl-remove-if '(lambda (b) (< (length (cdr b)) 2)) buckets)
)

(defun EL:count-entities-on-layer (ly / e ed cnt)
  (setq cnt 0)
  (setq e (entnext))
  (while e
    (setq ed (entget e))
    (if (and ed (assoc 8 ed) (= (strcase (cdr (assoc 8 ed))) (strcase ly)))
      (setq cnt (1+ cnt))
    )
    (setq e (entnext e))
  )
  cnt
)

(defun EL:leading-underscore-count (name / i n)
  (setq i 1 n 0)
  (while (and (<= i (strlen name)) (= (substr name i 1) "_"))
    (setq n (1+ n) i (1+ i))
  )
  n
)

(defun EL:pick-cleanest (names / scored)
  (setq scored
    (mapcar
      '(lambda (n)
         (list n
               (EL:leading-underscore-count n)
               (- (strlen n) (strlen (EL:letterkey n)))
               (strlen n)
         )
       )
      names
    )
  )
  (setq scored
    (vl-sort scored
      '(lambda (a b)
         (cond
           ((/= (nth 1 a) (nth 1 b)) (< (nth 1 a) (nth 1 b)))
           ((/= (nth 2 a) (nth 2 b)) (< (nth 2 a) (nth 2 b)))
           ((/= (nth 3 a) (nth 3 b)) (< (nth 3 a) (nth 3 b)))
           (T (< (strcase (nth 0 a)) (strcase (nth 0 b))))
         )
       )
    )
  )
  (nth 0 (car scored))
)

(defun EL:choose-keeper (names / underscored)
  (setq underscored (vl-remove-if-not '(lambda (n) (= (substr n 1 1) "_")) names))
  (if underscored
    (EL:pick-cleanest underscored)
    (EL:pick-cleanest names)
  )
)

(defun EL:parse-exclude-list (s / lst part i ch out tok)
  (setq lst nil part "" i 1)
  (while (<= i (strlen s))
    (setq ch (substr s i 1))
    (if (= ch ",")
      (progn (setq lst (cons part lst)) (setq part ""))
      (setq part (strcat part ch))
    )
    (setq i (1+ i))
  )
  (setq lst (reverse (cons part lst)))
  (setq out nil)
  (foreach tok lst
    (while (and (> (strlen tok) 0) (= (substr tok 1 1) " ")) (setq tok (substr tok 2)))
    (while (and (> (strlen tok) 0) (= (substr tok (strlen tok) 1) " "))
      (setq tok (substr tok 1 (1- (strlen tok))))
    )
    (if (/= tok "") (setq out (cons (atoi tok) out)))
  )
  out
)

(defun EL:build-mergeplan (doc / cands buckets b names subgroups sg keeper
                              redundant kcount rcount flagged glabel ly plan)
  (setq cands (EL:letterkey-candidates))
  (setq buckets (EL:group-by-letterkey cands))
  (setq plan nil)
  (foreach b buckets
    (setq names (cdr b))
    (setq subgroups (EL:group-by-statesig doc names))
    (foreach sg subgroups
      (setq keeper (EL:choose-keeper (cdr sg)))
      (setq redundant (vl-remove keeper (cdr sg)))
      (setq kcount (EL:count-entities-on-layer keeper))
      (setq glabel (strcat "letters \"" (car b) "\", " (EL:state-label (car sg))))
      (foreach ly redundant
        (setq rcount (EL:count-entities-on-layer ly))
        (setq flagged
          (and (>= rcount (EL:MANY-ENTITIES-THRESHOLD))
               (>= (/ (float (min kcount rcount)) (float (max kcount rcount 1)))
                   (EL:SIMILAR-RATIO-THRESHOLD))
          )
        )
        (setq plan (cons (list keeper ly kcount rcount flagged glabel) plan))
      )
    )
  )
  (reverse plan)
)

(defun EL:letterkey-condense (doc / plan idx flaggedentries fe entry excludestr
                                    excludelist keeper ly flg glabel moved
                                    totalgroups totalemptied totalmoved groupkeys gk)
  (setq plan (EL:build-mergeplan doc))
  (setq totalgroups 0 totalemptied 0 totalmoved 0)

  (if (not plan)
    (princ "\n  No duplicate-by-letters layer groups found.")
    (progn
      (setq flaggedentries nil idx 0)
      (foreach entry plan
        (setq idx (1+ idx))
        (if (nth 4 entry) (setq flaggedentries (cons (cons idx entry) flaggedentries)))
      )
      (setq flaggedentries (reverse flaggedentries))

      (setq excludelist nil)
      (if flaggedentries
        (progn
          (princ "\n  FLAGGED MERGES (redundant layer has >= 10 entities and is")
          (princ "\n  within 2x the keeper's own count -- may be two distinct real")
          (princ "\n  layers, not a duplicate). ALL proceed by default -- enter")
          (princ "\n  number(s) to EXCLUDE, comma-separated, or press Enter to")
          (princ "\n  merge every one of them:")
          (foreach fe flaggedentries
            (setq idx (car fe) entry (cdr fe))
            (princ (strcat "\n   [" (itoa idx) "]  " (nth 1 entry) " (" (itoa (nth 3 entry))
                           ")  ->  " (nth 0 entry) " (" (itoa (nth 2 entry)) ")   -- "
                           (nth 5 entry)))
          )
          (setq excludestr (getstring T "\n  Exclude (blank = merge all): "))
          (if (/= excludestr "")
            (setq excludelist (EL:parse-exclude-list excludestr))
          )
        )
      )

      (setq groupkeys nil)
      (setq idx 0)
      (foreach entry plan
        (setq idx (1+ idx))
        (setq keeper (nth 0 entry) ly (nth 1 entry) flg (nth 4 entry) glabel (nth 5 entry))
        (if (not (and flg (member idx excludelist)))
          (progn
            (setq moved (LAYCLN:movelayer ly keeper))
            (setq totalmoved (+ totalmoved moved))
            (setq totalemptied (1+ totalemptied))
            (setq gk (cons keeper glabel))
            (if (not (member gk groupkeys)) (setq groupkeys (cons gk groupkeys)))
            (princ (strcat "\n  " ly "  ->  " keeper "  (" (itoa moved) " entit"
                           (if (= moved 1) "y" "ies") ")" (if flg "  [flagged, included]" "")))
          )
          (princ (strcat "\n  " ly "  ->  SKIPPED (excluded): " glabel))
        )
      )
      (setq totalgroups (length groupkeys))
    )
  )
  (list totalgroups totalemptied totalmoved)
)

(defun EL:cfg-get (key default / v)
  (setq v (getenv key))
  (cond
    ((null v) default)
    ((= v "") default)
    ((= v ".") "")
    (T v)
  )
)

(defun EL:cfg-split (s / out cur i ch)
  (setq out nil cur "" i 1)
  (while (<= i (strlen s))
    (setq ch (substr s i 1))
    (if (= ch ",")
      (progn
        (setq cur (vl-string-trim " " cur))
        (if (/= cur "") (setq out (cons cur out)))
        (setq cur "")
      )
      (setq cur (strcat cur ch))
    )
    (setq i (1+ i))
  )
  (setq cur (vl-string-trim " " cur))
  (if (/= cur "") (setq out (cons cur out)))
  (reverse out)
)

(defun EL:cfg-freeze ()
  (EL:cfg-split (EL:cfg-get "EasyLayerFreeze" "*NOPLOT*,*NPLT*,*NOPLT*,*WORKING*,*FRZ*"))
)

(defun EL:cfg-noplotonly ()
  (EL:cfg-split (EL:cfg-get "EasyLayerNoPlotOnly" "*LAYOUT*"))
)

(defun EL:cfg-work ()   (EL:cfg-get "EasyLayerWorkPattern" ""))

(defun EL:cfg-keeper () (EL:cfg-get "EasyLayerWorkKeeper" ""))

(defun EL:cfg-prefix () (EL:cfg-get "EasyLayerPrefix" ""))

(defun EL:std-global-freeze-patterns () (EL:cfg-freeze))

(defun EL:std-vp-patterns () (append (EL:cfg-noplotonly) (EL:cfg-freeze)))

(defun xra:get-xref-list ( / blk flags xlist)
  (setq xlist nil blk (tblnext "BLOCK" T))
  (while blk
    (setq flags (cdr (assoc 70 blk)))
    (if (and flags (= (logand flags 4) 4))
      (setq xlist (cons (cdr (assoc 2 blk)) xlist))
    )
    (setq blk (tblnext "BLOCK"))
  )
  (reverse xlist)
)

(defun xra:writable-p (path / f res)

  (if (and path (/= path ""))
    (progn
      (setq res (vl-catch-all-apply 'open (list path "a")))
      (if (and res (not (vl-catch-all-error-p res)))
        (progn (close res) T)
        nil
      )
    )
    nil
  )
)

(defun xra:saveall ( / acad docs doc docpath docname i modified saveerr saved skipped
                       activedoc activepath isactive old-filedia)
  (if *xrl-saveall*
    (progn
      (setq old-filedia (getvar "FILEDIA"))
      (setvar "FILEDIA" 0)
      (setq acad      (vlax-get-acad-object)
            docs      (vla-get-documents acad)
            activedoc (vla-get-ActiveDocument acad)
            i         0
            saved     0
            skipped   0)
      (setq activepath (vl-catch-all-apply 'vla-get-fullname (list activedoc)))
      (if (vl-catch-all-error-p activepath) (setq activepath nil))
      (repeat (vla-get-count docs)
        (setq doc (vl-catch-all-apply 'vla-item (list docs i)))
        (if (not (vl-catch-all-error-p doc))
          (progn
            (setq docpath (vl-catch-all-apply 'vla-get-fullname (list doc)))
            (if (vl-catch-all-error-p docpath) (setq docpath nil))
            (setq docname (vl-catch-all-apply 'vla-get-name (list doc)))
            (if (vl-catch-all-error-p docname) (setq docname "(unknown)"))
            (setq isactive
              (and activepath docpath (= (strcase docpath) (strcase activepath))))
            (setq modified (vl-catch-all-apply 'vla-get-saved (list doc)))
            (if (and (not (vl-catch-all-error-p modified))
                     (= modified :vlax-false))
              (cond

                ((or (null docpath) (= docpath ""))
                 (princ (strcat "\n  [SKIP] " docname
                                " - never saved (no path); save manually."))
                 (setq skipped (1+ skipped))
                )

                ((not (xra:writable-p docpath))
                 (princ (strcat "\n  [SKIP] " docname
                                " - file locked or read-only; save manually."))
                 (setq skipped (1+ skipped))
                )
                (isactive
                 (princ (strcat "\n  [SAVE] " docname " (active, via QSAVE)"))
                 (setq saveerr (vl-catch-all-apply '(lambda () (command "_.QSAVE")) nil))
                 (if (vl-catch-all-error-p saveerr)
                   (progn
                     (princ (strcat "\n  [!] Save failed: " docname " - "
                                    (vl-catch-all-error-message saveerr)
                                    " -- skipped, moving on."))
                     (setq skipped (1+ skipped))
                   )
                   (setq saved (1+ saved))
                 )
                )
                (T
                 (princ (strcat "\n  [SAVE] " docname))
                 (setq saveerr (vl-catch-all-apply 'vla-save (list doc)))
                 (if (vl-catch-all-error-p saveerr)
                   (progn
                     (princ (strcat "\n  [!] Save failed: " docname " - "
                                    (vl-catch-all-error-message saveerr)
                                    " -- skipped, moving on."))
                     (setq skipped (1+ skipped))
                   )
                   (setq saved (1+ saved))
                 )
                )
              )
            )
          )
        )
        (setq i (1+ i))
      )
      (setvar "FILEDIA" old-filedia)
      (if (> saved 0)
        (princ (strcat "\n  " (itoa saved) " drawing(s) saved."))
      )
      (if (> skipped 0)
        (princ (strcat "\n  " (itoa skipped) " drawing(s) SKIPPED (not saved) -- see [SKIP]/[!] above."))
      )
      (princ "\n")
    )
  )
)

(defun xra:xref-path (xname / bd)

  (setq bd (tblsearch "BLOCK" xname))
  (if bd (cdr (assoc 1 bd)) nil)
)

(defun xra:reload-and-report (names / oknames skipnames xname xpath)
  (setq oknames nil skipnames nil)
  (foreach xname names
    (setq xpath (xra:xref-path xname))
    (cond
      ((or (null xpath) (= xpath ""))
       (princ (strcat "\n  [SKIP] " xname " - no path on record; check in XREF manager."))
       (setq skipnames (cons xname skipnames))
      )
      ((not (findfile xpath))
       (princ (strcat "\n  [SKIP] " xname " - file not found: \"" xpath "\"; resolve path manually."))
       (setq skipnames (cons xname skipnames))
      )
      (T
       (if (vl-catch-all-error-p
             (vl-catch-all-apply '(lambda () (command "._-XREF" "_Reload" xname)) nil))
         (progn
           (princ (strcat "\n  [!] " xname " - reload failed; skipped."))
           (setq skipnames (cons xname skipnames))
         )
         (progn
           (princ (strcat "\n  [OK] " xname))
           (setq oknames (cons xname oknames))
         )
       )
      )
    )
  )
  (setq oknames (reverse oknames) skipnames (reverse skipnames))
  (princ (strcat "\n\n  " (itoa (length oknames)) " xref(s) reloaded"
                 (if skipnames (strcat ", " (itoa (length skipnames)) " skipped.") ".")))
  (list oknames skipnames)
)

(defun CLEANUP:list-diff (before after / result)
  (setq result nil)
  (foreach n before
    (if (not (member n after))
      (setq result (cons n result))
    )
  )
  result
)

(defun CLEANUP:safe-count (obj / res)
  (setq res (vl-catch-all-apply 'vla-get-Count (list obj)))
  (if (vl-catch-all-error-p res) nil res)
)

(defun CLEANUP:run (/ old-cmdecho old-expert old-error doc
                     layersBefore layersAfter purgedLayers dispLayers
                     blocksBefore blocksAfter
                     linetypesBefore linetypesAfter
                     textstylesBefore textstylesAfter
                     dimstylesBefore dimstylesAfter
                     regappsBefore regappsAfter
                     xrlmode xlist targets fnresult newlyfrozen newlynoplot
                     xrlreloadresult xrlreloaded xrlskipped
                     vpcandidates vpresult vpcount vpadded
                     wkresult usresult prefixresult
                     capsresult capsrenamed capsconflicts capsalready)

  (setq old-cmdecho (getvar "CMDECHO"))
  (setq old-expert  (getvar "EXPERT"))
  (setq old-error   *error*)

  (defun *error* (msg)
    (setvar "CMDECHO" old-cmdecho)
    (setvar "EXPERT" old-expert)
    (setq *error* old-error)
    (if (and msg
             (/= msg "Function cancelled")
             (/= msg "quit / exit abort"))
      (princ (strcat "\nCLEANUP error: " msg))
    )
    (princ)
  )

  (setq doc (vla-get-ActiveDocument (vlax-get-acad-object)))

  (setvar "EXPERT" 0)
  (setvar "CMDECHO" 0)

  (xra:saveall)

  (setq xlist (xra:get-xref-list))
  (setq targets xlist)
  (setq xrlreloadresult (if targets (xra:reload-and-report targets) (list nil nil)))
  (setq xrlreloaded (nth 0 xrlreloadresult))
  (setq xrlskipped (nth 1 xrlreloadresult))

  (command "_.QSAVE")

  (setq wkresult (LAYCLN:merge-all doc))

  (setq prefixresult (EL:prefix-merge-all doc))

  (setq usresult (EL:letterkey-condense doc))

  (setq capsresult (EL:capslayers doc))
  (setq capsrenamed (nth 0 capsresult))
  (setq capsconflicts (nth 1 capsresult))
  (setq capsalready (nth 2 capsresult))

  (setq fnresult (EL:freeze-noplot doc))
  (setq newlyfrozen (nth 0 fnresult))
  (setq newlynoplot (nth 1 fnresult))
  (setq vpcandidates (nth 2 fnresult))

  (setq vpresult (EL:vpfreeze-alllayouts vpcandidates))
  (setq vpcount (nth 0 vpresult))
  (setq vpadded (nth 1 vpresult))

  (setq layersBefore     (EL:alllayers T))
  (setq blocksBefore     (CLEANUP:safe-count (vla-get-Blocks doc)))
  (setq linetypesBefore  (CLEANUP:safe-count (vla-get-Linetypes doc)))
  (setq textstylesBefore (CLEANUP:safe-count (vla-get-TextStyles doc)))
  (setq dimstylesBefore  (CLEANUP:safe-count (vla-get-DimStyles doc)))
  (setq regappsBefore    (CLEANUP:safe-count (vla-get-RegisteredApplications doc)))

  (command "_.AUDIT" "_Y")
  (command "_.-PURGE" "_A" "*" "_N")

  (setq layersAfter     (EL:alllayers T))
  (setq blocksAfter     (CLEANUP:safe-count (vla-get-Blocks doc)))
  (setq linetypesAfter  (CLEANUP:safe-count (vla-get-Linetypes doc)))
  (setq textstylesAfter (CLEANUP:safe-count (vla-get-TextStyles doc)))
  (setq dimstylesAfter  (CLEANUP:safe-count (vla-get-DimStyles doc)))
  (setq regappsAfter    (CLEANUP:safe-count (vla-get-RegisteredApplications doc)))

  (setq purgedLayers (CLEANUP:list-diff layersBefore layersAfter))
  (setq dispLayers
    (vl-remove-if '(lambda (n) (vl-string-search "$" n)) purgedLayers)
  )

  (setvar "CMDECHO" old-cmdecho)
  (setvar "EXPERT" old-expert)
  (setq *error* old-error)

  (princ "\n--- CLEANUP SUMMARY ---")
  (if targets
    (progn
      (princ (strcat "\nXrefs reloaded (" (itoa (length xrlreloaded)) " of " (itoa (length targets)) "):"))
      (foreach n (vl-sort xrlreloaded '<) (princ (strcat "\n  " n)))
      (if xrlskipped
        (progn
          (princ (strcat "\nXrefs SKIPPED/FAILED (" (itoa (length xrlskipped)) "):"))
          (foreach n (vl-sort xrlskipped '<) (princ (strcat "\n  " n)))
        )
      )
    )
    (princ "\nXrefs reloaded: none matched")
  )
  (if capsrenamed
    (progn
      (princ (strcat "\nLayers uppercased (" (itoa (length capsrenamed)) "):"))
      (foreach p capsrenamed (princ (strcat "\n  " (car p) " -> " (cdr p))))
    )
    (princ "\nLayers uppercased: none (all already uppercase)")
  )
  (if (> (nth 0 wkresult) 0)
    (princ (strcat "\nWorking-layer merge: " (itoa (nth 0 wkresult)) " group(s) condensed -- "
                   (itoa (nth 1 wkresult)) " layer(s) emptied, "
                   (itoa (nth 2 wkresult)) " entit" (if (= (nth 2 wkresult) 1) "y" "ies") " moved."))
    (princ "\nWorking-layer merge: nothing to condense.")
  )
  (if (> (nth 0 prefixresult) 0)
    (princ (strcat "\nPrefix merge: " (itoa (nth 0 prefixresult)) " pair(s) merged -- "
                   (itoa (nth 1 prefixresult)) " entit" (if (= (nth 1 prefixresult) 1) "y" "ies") " moved."))
    (princ "\nPrefix merge: nothing to merge.")
  )
  (if (> (nth 0 usresult) 0)
    (princ (strcat "\nLetter-key condense: " (itoa (nth 0 usresult)) " group(s) condensed -- "
                   (itoa (nth 1 usresult)) " layer(s) emptied, "
                   (itoa (nth 2 usresult)) " entit" (if (= (nth 2 usresult) 1) "y" "ies") " moved."))
    (princ "\nLetter-key condense: nothing to condense.")
  )
  (if capsconflicts
    (progn
      (princ (strcat "\nLayers SKIPPED (name conflict/locked) (" (itoa (length capsconflicts)) "):"))
      (foreach n capsconflicts (princ (strcat "\n  " n)))
    )
  )
  (if newlyfrozen
    (progn
      (princ (strcat "\nLayers newly frozen (" (itoa (length newlyfrozen)) "):"))
      (foreach n newlyfrozen (princ (strcat "\n  " n)))
    )
  )
  (if newlynoplot
    (progn
      (princ (strcat "\nLayers newly set to NOPLOT (" (itoa (length newlynoplot)) "):"))
      (foreach n newlynoplot (princ (strcat "\n  " n)))
    )
    (princ "\nLayers newly set to NOPLOT: none (all already NOPLOT)")
  )
  (if vpcandidates
    (princ (strcat "\nViewport freeze: " (itoa (length vpcandidates))
                   " standard-pattern layer(s); " (itoa vpadded)
                   " freeze entr" (if (= vpadded 1) "y" "ies")
                   " added across " (itoa vpcount) " viewport(s)."))
    (princ "\nViewport freeze: no matching layers found.")
  )
  (princ (strcat "\nLayers purged: " (itoa (length purgedLayers))))
  (if (and blocksBefore blocksAfter)
    (princ (strcat "\nBlocks purged: " (itoa (- blocksBefore blocksAfter))))
  )
  (if (and linetypesBefore linetypesAfter)
    (princ (strcat "\nLinetypes purged: " (itoa (- linetypesBefore linetypesAfter))))
  )
  (if (and textstylesBefore textstylesAfter)
    (princ (strcat "\nText styles purged: " (itoa (- textstylesBefore textstylesAfter))))
  )
  (if (and dimstylesBefore dimstylesAfter)
    (princ (strcat "\nDim styles purged: " (itoa (- dimstylesBefore dimstylesAfter))))
  )
  (if (and regappsBefore regappsAfter)
    (princ (strcat "\nReg apps purged: " (itoa (- regappsBefore regappsAfter))))
  )
  (if dispLayers
    (progn
      (princ "\nLayers deleted ($ names excluded):")
      (foreach n (vl-sort dispLayers '<) (princ (strcat "\n  " n)))
    )
    (princ "\nLayers deleted: none")
  )
  (princ "\n--- CLEANUP COMPLETE (saved after xref reload; layer-cleanup steps ran last, not re-saved) ---")
  (princ)
)

(defun c:CLEANUP ()
  (if (and EL:freeze-noplot LAYCLN:merge-all EL:letterkey-condense EL:capslayers
           EL:vpfreeze-alllayouts EL:prefix-merge-all EL:alllayers)
    (CLEANUP:run)
    (princ "\nCLEANUP uses the layer tools in EASYLAYER. Load EASYLAYER.lsp, then run CLEANUP again.")
  )
  (princ)
)

(princ "\nCLEANUP loaded. Type CLEANUP to run it.")
(princ)
