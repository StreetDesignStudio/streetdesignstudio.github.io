;;; RCGREEN.lsp
;;;
;;; Colors only the words REMOVE and INSTALL green inside MText,
;;; multileaders and dimensions, and leaves the rest of the text as it
;;; was. Objects already green are skipped.
;;;
;;; Use it: Make the REMOVE and INSTALL words stand out in review
;;; sets.
;;;
;;; Command: RCGREEN
;;; From the EASYTEXT suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(defun RCGREEN:ACI () 3)

(defun RCGREEN:rawtext (ent etype / edata s pair raw)
  (setq edata (entget ent))
  (cond
    ((= etype "MTEXT")
     (setq s "")
     (foreach pair edata
       (if (member (car pair) '(1 3)) (setq s (strcat s (cdr pair))))
     )
     (if (= s "") nil s)
    )
    ((= etype "TEXT")
     (cdr (assoc 1 edata))
    )
    ((= etype "MULTILEADER")
     (cdr (assoc 304 edata))
    )
    ((= etype "DIMENSION")
     (setq raw (cdr (assoc 1 edata)))
     (if (and raw (/= raw "") (/= raw " ")) raw nil)
    )
    (T nil)
  )
)

(defun RCGREEN:writetext (ent etype newcontent / edata newdata pair parts result)
  (setq edata (entget ent))
  (cond
    ((= etype "MTEXT")
     (setq newdata nil)
     (foreach pair edata
       (if (not (member (car pair) '(1 3))) (setq newdata (cons pair newdata)))
     )
     (setq newdata (reverse newdata))
     (setq parts (UWT:chunks newcontent))
     (setq newdata (append newdata parts))
    )
    ((= etype "MULTILEADER")
     (setq newdata
       (if (assoc 304 edata)
         (subst (cons 304 newcontent) (assoc 304 edata) edata)
         (append edata (list (cons 304 newcontent)))
       )
     )
    )
    ((= etype "DIMENSION")
     (setq newdata
       (if (assoc 1 edata)
         (subst (cons 1 newcontent) (assoc 1 edata) edata)
         (append edata (list (cons 1 newcontent)))
       )
     )
    )
    (T (setq newdata edata))
  )
  (setq result (vl-catch-all-apply 'entmod (list newdata)))
  (if (vl-catch-all-error-p result)
    nil
    (progn (entupd ent) T)
  )
)

(defun RCGREEN:recolor-string (s / up i n word wlen out count matched)
  (setq up (strcase s))
  (setq i 1 n (strlen s) out "" count 0)
  (while (<= i n)
    (setq matched nil)
    (foreach word '("REMOVE" "INSTALL")
      (setq wlen (strlen word))
      (if (and (not matched) (<= (+ i wlen -1) n)
               (= (substr up i wlen) word))
        (progn
          (setq out (strcat out "{\\C" (itoa (RCGREEN:ACI)) ";" (substr s i wlen) "}"))
          (setq i (+ i wlen))
          (setq count (1+ count))
          (setq matched T)
        )
      )
    )
    (if (not matched)
      (progn
        (setq out (strcat out (substr s i 1)))
        (setq i (1+ i))
      )
    )
  )
  (cons out count)
)

(defun RCGREEN:already-green-p (ent / edata clr lyr tblrec lyrclr)
  (setq edata (entget ent))
  (setq clr (cdr (assoc 62 edata)))
  (cond
    ((and clr (= clr 3)) T)
    ((or (null clr) (= clr 256))
     (setq lyr (cdr (assoc 8 edata)))
     (setq tblrec (tblsearch "LAYER" lyr))
     (setq lyrclr (if tblrec (cdr (assoc 62 tblrec)) nil))
     (and lyrclr (= (abs lyrclr) 3))
    )
    (T nil)
  )
)

(defun RCGREEN:count-matches (ent etype / raw)
  (setq raw (RCGREEN:rawtext ent etype))
  (if (null raw) 0 (cdr (RCGREEN:recolor-string raw)))
)

(defun RCGREEN:process-one (ent etype / raw result newtext count)
  (setq raw (RCGREEN:rawtext ent etype))
  (if (null raw)
    (cons 'none 0)
    (progn
      (setq result (RCGREEN:recolor-string raw))
      (setq newtext (car result) count (cdr result))
      (cond
        ((= count 0) (cons 'none 0))
        ((RCGREEN:already-green-p ent) (cons 'already-green count))
        (T
         (if (RCGREEN:writetext ent etype newtext)
           (cons 'colored count)
           (progn
             (princ (strcat "\n  " etype " handle=" (cdr (assoc 5 (entget ent)))
                            ": entmod failed -- left unchanged."))
             (cons 'none 0)
           )
         )
        )
      )
    )
  )
)

(defun c:RCGREEN ( / *error* ss n i ent etype old-cmdecho
                        mtextcount mleadercount dimcount textskip
                        alreadygreen matchtotal cnt result)
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if (and msg (not (member msg '("Function cancelled" "quit / exit abort"))))
      (princ (strcat "\nRCGREEN ERROR: " msg))
    )
    (princ)
  )

  (setq ss (ssget "_I" '((0 . "MTEXT,TEXT,DIMENSION,MULTILEADER"))))
  (if (and ss (> (sslength ss) 0))
    (sssetfirst nil nil)
    (progn
      (princ "\nSelect MTEXT/TEXT/DIMENSION/MULTILEADER to scan for REMOVE/INSTALL, then Enter: ")
      (setq ss (ssget '((0 . "MTEXT,TEXT,DIMENSION,MULTILEADER"))))
    )
  )

  (if (or (null ss) (= (sslength ss) 0))
    (princ "\nRCGREEN: nothing selected.")
    (progn
      (setq old-cmdecho (getvar "CMDECHO"))
      (setvar "CMDECHO" 0)
      (command "_.UNDO" "_Begin")

      (setq n (sslength ss) i 0)
      (setq mtextcount 0 mleadercount 0 dimcount 0 textskip 0 alreadygreen 0 matchtotal 0)

      (while (< i n)
        (setq ent (ssname ss i))
        (setq etype (cdr (assoc 0 (entget ent))))
        (cond
          ((member etype '("MTEXT" "MULTILEADER" "DIMENSION"))
           (setq result (RCGREEN:process-one ent etype))
           (cond
             ((eq (car result) 'colored)
              (setq matchtotal (+ matchtotal (cdr result)))
              (cond
                ((= etype "MTEXT") (setq mtextcount (1+ mtextcount)))
                ((= etype "MULTILEADER") (setq mleadercount (1+ mleadercount)))
                ((= etype "DIMENSION") (setq dimcount (1+ dimcount)))
              )
             )
             ((eq (car result) 'already-green)
              (setq alreadygreen (1+ alreadygreen))
              (princ (strcat "\n  " etype " handle=" (cdr (assoc 5 (entget ent)))
                             ": already green -- no change made."))
             )
           )
          )
          ((= etype "TEXT")
           (setq cnt (RCGREEN:count-matches ent etype))
           (cond
             ((= cnt 0))
             ((RCGREEN:already-green-p ent)
              (setq alreadygreen (1+ alreadygreen))
              (princ (strcat "\n  TEXT handle=" (cdr (assoc 5 (entget ent)))
                             ": already green -- no change made."))
             )
             (T
              (setq textskip (1+ textskip))
              (princ (strcat "\n  TEXT handle=" (cdr (assoc 5 (entget ent)))
                             " contains REMOVE/INSTALL but TEXT entities can't be"
                             " partially colored -- skipped (convert to MTEXT first if needed)."))
             )
           )
          )
        )
        (setq i (1+ i))
      )

      (command "_.UNDO" "_End")
      (setvar "CMDECHO" old-cmdecho)

      (princ (strcat "\nRCGREEN done.  " (itoa matchtotal) " match(es) colored green -- "
                     (itoa mtextcount) " MTEXT, " (itoa mleadercount) " MULTILEADER, "
                     (itoa dimcount) " DIMENSION updated"
                     (if (> alreadygreen 0)
                       (strcat "; " (itoa alreadygreen) " already green (no change)")
                       ""
                     )
                     (if (> textskip 0)
                       (strcat "; " (itoa textskip) " TEXT entity(ies) skipped (can't partially color TEXT)")
                       ""
                     )
                     "."
              )
      )
    )
  )
  (princ)
)

(defun UWT:chunks (s / len chunks pos piece)
  (setq len (strlen s))
  (if (<= len 250)
    (list (cons 1 s))
    (progn
      (setq chunks nil pos 1)
      (while (> (- (1+ len) pos) 250)
        (setq piece (substr s pos 250))
        (setq chunks (cons (cons 3 piece) chunks))
        (setq pos (+ pos 250))
      )
      (setq piece (substr s pos))
      (setq chunks (cons (cons 1 piece) chunks))
      (reverse chunks)
    )
  )
)

(princ "\nRCGREEN loaded. Type RCGREEN to run it.")
(princ)
