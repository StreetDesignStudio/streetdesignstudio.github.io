;;; LISPY.lsp
;;;
;;; Loads every .lsp file in your folder saved within the last few
;;; hours, newest first, and lists each with its age.
;;;
;;; Use it: Edit a routine, save it and test it straight away, without
;;; APPLOAD every time.
;;;
;;; Command: LISPY   Aliases: RELOADLISP
;;; Settings: LISPYCFG (included in this file)
;;; From the EASYWORKFLOW suite. Loading both this file and the suite is safe.
;;; Load with APPLOAD, or add the file to the Startup Suite.
;;; Requires full AutoCAD for Windows (Visual LISP and ActiveX).
;;; Public domain (Unlicense). No warranty.

(vl-load-com)

(setq *LISPY-DEFAULT-HOURS* 12.0)

(setq *LISPY-DEFAULT-SKIP* "ARCHIVE,BACKUP,BACKUPS,OLD")

(defun LISPY:get (key default / v)
  (setq v (getenv key))
  (if (and v (/= v "")) v default)
)

(defun LISPY:folder ( / f)
  (setq f (LISPY:get "LISPY_FOLDER" nil))
  (if f (LISPY:normpath f) nil)
)

(defun LISPY:hours ( / v)
  (setq v (distof (LISPY:get "LISPY_HOURS" (rtos *LISPY-DEFAULT-HOURS* 2 2)) 2))
  (if (and v (> v 0.0)) v *LISPY-DEFAULT-HOURS*)
)

(defun LISPY:subfolders-p () (= (LISPY:get "LISPY_SUBFOLDERS" "0") "1"))

(defun LISPY:save-p ()       (= (LISPY:get "LISPY_SAVE" "0") "1"))

(defun LISPY:pattern ()      (LISPY:get "LISPY_PATTERN" "*"))

(defun LISPY:skip ()         (LISPY:get "LISPY_SKIP" *LISPY-DEFAULT-SKIP*))

(defun LISPY:normpath (p / n)
  (setq n (vl-string-translate "/" "\\" p))
  (while (and (> (strlen n) 3) (= (substr n (strlen n)) "\\"))
    (setq n (substr n 1 (1- (strlen n))))
  )
  n
)

(defun LISPY:split (s / out cur i ch)
  (setq out nil cur "" i 1)
  (while (<= i (strlen s))
    (setq ch (substr s i 1))
    (if (= ch ",")
      (progn (if (/= cur "") (setq out (cons (strcase cur) out))) (setq cur ""))
      (if (/= ch " ") (setq cur (strcat cur ch)))
    )
    (setq i (1+ i))
  )
  (if (/= cur "") (setq out (cons (strcase cur) out)))
  (reverse out)
)

(defun LISPY:parseCDATE ( / cd datepart frac y m d hms h mi s)
  (setq cd (getvar "CDATE"))
  (setq datepart (fix cd))
  (setq y (fix (/ datepart 10000)))
  (setq m (fix (/ (rem datepart 10000) 100)))
  (setq d (rem datepart 100))
  (setq frac (- cd datepart))
  (setq hms (fix (+ (* frac 1000000.0) 0.5)))
  (setq h  (fix (/ hms 10000)))
  (setq mi (fix (/ (rem hms 10000) 100)))
  (setq s  (rem hms 100))
  (list y m d h mi s)
)

(defun LISPY:ifloor (a b / q)
  (setq q (/ a b))
  (if (and (/= (rem a b) 0) (< (* a b) 0))
    (1- q)
    q
  )
)

(defun LISPY:days-from-civil (y m d / yy era yoe mm doy doe)
  (setq yy  (- y (if (<= m 2) 1 0)))
  (setq era (LISPY:ifloor (if (>= yy 0) yy (- yy 399)) 400))
  (setq yoe (- yy (* era 400)))
  (setq mm  (if (> m 2) (- m 3) (+ m 9)))
  (setq doy (+ (LISPY:ifloor (+ (* 153 mm) 2) 5) d -1))
  (setq doe (+ (* yoe 365) (LISPY:ifloor yoe 4) (- (LISPY:ifloor yoe 100)) doy))
  (+ (* era 146097) doe -719468)
)

(defun LISPY:oledate ( / c y m d h mi s daysunix)
  (setq c (LISPY:parseCDATE))
  (setq y (nth 0 c) m (nth 1 c) d (nth 2 c) h (nth 3 c) mi (nth 4 c) s (nth 5 c))
  (setq daysunix (LISPY:days-from-civil y m d))
  (+ (float (+ daysunix 25569))
     (/ (+ (* h 3600.0) (* mi 60.0) s) 86400.0))
)

(defun LISPY:filedate (fname / fso file date res)
  (setq res
    (vl-catch-all-apply
      '(lambda ()
         (setq fso  (vlax-create-object "Scripting.FileSystemObject"))
         (setq file (vlax-invoke-method fso 'GetFile fname))
         (setq date (vlax-get-property file 'DateLastModified))
         (vlax-release-object file)
         (vlax-release-object fso)
       )
    )
  )
  (if (vl-catch-all-error-p res) nil date)
)

(defun LISPY:agestr (daysdelta / hrs mins)
  (setq hrs (* 24.0 daysdelta))
  (if (< hrs 1.0)
    (progn
      (setq mins (* 60.0 hrs))
      (strcat (rtos mins 2 0) " min ago")
    )
    (strcat (rtos hrs 2 1) " hr ago")
  )
)

(defun LISPY:spaces (n / s)
  (setq s "")
  (repeat n (setq s (strcat s " ")))
  s
)

(defun LISPY:pad (s n / d)
  (setq d (- n (strlen s)))
  (if (< d 1) (setq d 1))
  (strcat s (LISPY:spaces d))
)

(defun LISPY:isLsp (nm / ext)
  (setq ext (vl-filename-extension nm))
  (and ext (= (strcase ext) ".LSP"))
)

(defun LISPY:collect (folder skiplist pattern deep / out nm sub)
  (setq out nil)
  (foreach nm (vl-directory-files folder "*.*" 1)
    (if (and (LISPY:isLsp nm) (wcmatch (strcase nm) (strcase pattern)))
      (setq out (cons (strcat folder "\\" nm) out))
    )
  )
  (if deep
    (foreach sub (vl-directory-files folder nil -1)
      (if (and (not (member sub '("." "..")))
               (not (member (strcase sub) skiplist)))
        (setq out (append (LISPY:collect (strcat folder "\\" sub) skiplist pattern deep) out))
      )
    )
  )
  out
)

(defun LISPY:relname (full root)
  (if (and (> (strlen full) (strlen root)) (= (strcase (substr full 1 (strlen root))) (strcase root)))
    (substr full (+ 2 (strlen root)))
    full
  )
)

(defun LISPY:run (rerun / root hrs files now cutoff hits full fd loaded failed res h selfhit)
  (setq root (LISPY:folder))
  (setq hrs  (LISPY:hours))
  (princ (strcat "\n[LISPY -- RELOAD .lsp FILES SAVED IN THE LAST " (rtos hrs 2 1) " HOURS]"))
  (cond
    ((not root)
      (princ "\n  No folder set. Run LISPYCFG to choose one.")
    )
    ((not (vl-file-directory-p root))
      (princ (strcat "\n  Folder not found: " root "\n  Run LISPYCFG to choose another."))
    )
    (T
      (setq files (LISPY:collect root (LISPY:split (LISPY:skip)) (LISPY:pattern) (LISPY:subfolders-p)))
      (if (not files)
        (princ "\n  No .lsp files found.")
        (progn
          (setq now    (LISPY:oledate)
                cutoff (- now (/ hrs 24.0))
                hits   nil)
          (foreach full files
            (setq fd (LISPY:filedate full))
            (if fd
              (if (>= fd cutoff)
                (setq hits (cons (list (LISPY:relname full root) full fd) hits))
              )
              (princ (strcat "\n  [!] Could not read modified time: " (LISPY:relname full root)))
            )
          )
          (if (not hits)
            (princ (strcat "\n  No .lsp files modified in the last " (rtos hrs 2 1) " hours."))
            (progn
              (setq hits (mapcar '(lambda (k) (nth k hits)) (vl-sort-i hits '(lambda (a b) (> (caddr a) (caddr b))))))
              (setq loaded 0 failed nil selfhit nil)
              (foreach h hits
                (setq res (vl-catch-all-apply 'load (list (cadr h))))
                (if (vl-catch-all-error-p res)
                  (progn
                    (setq failed (cons (car h) failed))
                    (princ (strcat "\n  " (LISPY:pad (car h) 28)
                                   (LISPY:agestr (- now (caddr h)))
                                   "   [FAILED: " (vl-catch-all-error-message res) "]"))
                  )
                  (progn
                    (setq loaded (1+ loaded))
                    (if (member (strcase (vl-filename-base (car h))) '("LISPY" "EASYWORKFLOW")) (setq selfhit T))
                    (princ (strcat "\n  " (LISPY:pad (car h) 28)
                                   (LISPY:agestr (- now (caddr h)))))
                  )
                )
              )
              (princ (strcat "\n\n" (itoa loaded) " loaded"
                             (if failed (strcat ", " (itoa (length failed)) " failed") "")
                             "."))
              (if (and selfhit (not rerun))
                (progn
                  (princ "\n\n[LISPY -- LISPY itself was reloaded; running again to pick up the update]")
                  (LISPY:run T)
                )
              )
            )
          )
        )
      )
    )
  )
  (princ)
)

(defun c:LISPY ( / *error* old-cmdecho)
  (defun *error* (msg)
    (if old-cmdecho (setvar "CMDECHO" old-cmdecho))
    (if (and msg (not (wcmatch (strcase msg) "*CANCEL*,*QUIT*,*BREAK*")))
      (princ (strcat "\nLISPY error: " msg)))
    (princ))
  (if (not (LISPY:folder))
    (progn
      (princ "\n[LISPY] First run: choose your LISP folder.")
      (c:LISPYCFG)
    )
  )
  (if (LISPY:folder)
    (progn
      (LISPY:run nil)
      (if (LISPY:save-p)
        (progn
          (setq old-cmdecho (getvar "CMDECHO"))
          (setvar "CMDECHO" 0)
          (command "_.QSAVE")
          (setvar "CMDECHO" old-cmdecho)
          (princ "\n[LISPY] Drawing saved (QSAVE).")
        )
      )
    )
  )
  (princ)
)

(defun LISPY:show ()
  (princ "\n---------------- LISPY SETTINGS ----------------")
  (princ (strcat "\n  Folder      : " (if (LISPY:folder) (LISPY:folder) "(not set)")))
  (princ (strcat "\n  Hours       : " (rtos (LISPY:hours) 2 1)))
  (princ (strcat "\n  Subfolders  : " (if (LISPY:subfolders-p) "ON" "OFF")))
  (princ (strcat "\n  Skip folders: " (LISPY:skip)))
  (princ (strcat "\n  Name filter : " (LISPY:pattern)))
  (princ (strcat "\n  Save drawing after reload: " (if (LISPY:save-p) "ON" "OFF")))
  (princ "\n-------------------------------------------------")
)

(defun LISPY:setfolder ( / typed picked p)
  (setq typed (getstring T "\n  Folder path, or press Enter to pick any file inside the folder: "))
  (if (= typed "")
    (progn
      (setq picked (getfiled "Pick any file inside your LISP folder" "" "" 16))
      (if picked (setq p (vl-filename-directory picked)))
    )
    (setq p typed)
  )
  (cond
    ((not p) (princ "\n  No change."))
    ((not (vl-file-directory-p (LISPY:normpath p)))
      (princ "\n  That folder was not found. No change.")
    )
    (T
      (setenv "LISPY_FOLDER" (LISPY:normpath p))
      (princ (strcat "\n  Folder set to " (LISPY:normpath p)))
    )
  )
)

(defun c:LISPYCFG ( / done kw n s)
  (setq done nil)
  (if (not (LISPY:folder)) (LISPY:setfolder))
  (while (not done)
    (LISPY:show)
    (initget "Folder Hours Subfolders Skip Name Save Done")
    (setq kw (getkword "\n  [Folder/Hours/Subfolders/Skip/Name/Save/Done] <Done>: "))
    (cond
      ((or (not kw) (= kw "Done")) (setq done T))
      ((= kw "Folder") (LISPY:setfolder))
      ((= kw "Hours")
        (setq n (getreal (strcat "\n  Hours to look back <" (rtos (LISPY:hours) 2 1) ">: ")))
        (if (and n (> n 0.0)) (setenv "LISPY_HOURS" (rtos n 2 2)))
      )
      ((= kw "Subfolders")
        (setenv "LISPY_SUBFOLDERS" (if (LISPY:subfolders-p) "0" "1"))
      )
      ((= kw "Skip")
        (setq s (getstring T "\n  Folder names to skip, separated by commas: "))
        (if (/= s "") (setenv "LISPY_SKIP" s))
      )
      ((= kw "Name")
        (setq s (getstring T "\n  File name filter, for example * or MY*  <*>: "))
        (setenv "LISPY_PATTERN" (if (= s "") "*" s))
      )
      ((= kw "Save")
        (setenv "LISPY_SAVE" (if (LISPY:save-p) "0" "1"))
      )
    )
  )
  (princ)
)

(defun c:RELOADLISP () (c:LISPY))

(princ "\nLISPY loaded. Type LISPY to run it.")
(princ)
