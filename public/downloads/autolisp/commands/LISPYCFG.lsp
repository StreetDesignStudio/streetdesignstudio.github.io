;;; LISPYCFG.lsp
;;;
;;; Sets the LISP folder, look-back hours, subfolder scanning, skipped
;;; folders, name filter and save-after-reload.
;;;
;;; Use it: Set your LISP folder once.
;;;
;;; Command: LISPYCFG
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
    (setq kw (getkword "\n  [Folder/Hours/Subfolders/Skip/Name filter/Save/Done] <Done>: "))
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

(princ "\nLISPYCFG loaded. Type LISPYCFG to run it.")
(princ)
