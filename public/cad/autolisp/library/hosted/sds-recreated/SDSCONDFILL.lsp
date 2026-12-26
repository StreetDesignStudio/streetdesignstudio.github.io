;;; SDSCONDFILL.lsp — Calculate NEC conduit fill percentage for signal cable bundle
;;; Reference: NEC (NFPA 70) Chapter 9, Table 1 & Table 4
;;; Read-only calculator (no drawing entities modified; governing agency limits may be stricter)
;;; Street Design Studio — Original AutoLISP Utility
;;; Plain AutoLISP (no DCL, no Express Tools, no reactors, no ARX)

(vl-load-com)

(defun sds:fill-split-csv (str / res pos tok)
  (setq res nil)
  (while (setq pos (vl-string-position (ascii ",") str))
    (setq tok (vl-string-trim " \t\r\n" (substr str 1 pos))
          res (append res (list tok))
          str (substr str (+ pos 2))
    )
  )
  (setq tok (vl-string-trim " \t\r\n" str))
  (append res (list tok))
)

(defun sds:fill-parse-diams (rawStr / tokens diams valid val tok)
  (if (or (not (= (type rawStr) 'STR))
          (= (vl-string-trim " \t\r\n" rawStr) ""))
    nil
    (progn
      (setq tokens (sds:fill-split-csv rawStr)
            diams nil
            valid T
      )
      (foreach tok tokens
        (if (= tok "")
          (setq valid nil)
          (progn
            (setq val (distof tok 2))
            (if (and val (> val 0.0))
              (setq diams (append diams (list val)))
              (setq valid nil)
            )
          )
        )
      )
      (if (and valid diams)
        diams
        nil
      )
    )
  )
)

;;; NEC (NFPA 70) Chapter 9, Table 4 nominal inside diameters (inches).
;;; Returns nil if tradeSize is not in the supported table for condType.
(defun sds:fill-table4-id (condType tradeSize)
  (cond
    ((= condType "PVC40")
     (cond
       ((equal tradeSize 1.0 1e-4) 1.029)
       ((equal tradeSize 1.5 1e-4) 1.590)
       ((equal tradeSize 2.0 1e-4) 2.047)
       ((equal tradeSize 3.0 1e-4) 3.042)
       ((equal tradeSize 4.0 1e-4) 3.998)
       (T nil)
     )
    )
    ((= condType "PVC80")
     (cond
       ((equal tradeSize 2.0 1e-4) 1.913)
       ((equal tradeSize 3.0 1e-4) 2.864)
       ((equal tradeSize 4.0 1e-4) 3.786)
       (T nil)
     )
    )
    ((= condType "EMT")
     (cond
       ((equal tradeSize 1.0 1e-4) 1.049)
       ((equal tradeSize 1.5 1e-4) 1.610)
       ((equal tradeSize 2.0 1e-4) 2.067)
       ((equal tradeSize 3.0 1e-4) 3.356)
       ((equal tradeSize 4.0 1e-4) 4.334)
       (T nil)
     )
    )
    ((= condType "RMC")
     (cond
       ((equal tradeSize 2.0 1e-4) 2.083)
       ((equal tradeSize 3.0 1e-4) 3.090)
       ((equal tradeSize 4.0 1e-4) 4.050)
       (T nil)
     )
    )
    (T nil)
  )
)

(defun sds:fill-supported-sizes (condType)
  (cond
    ((= condType "PVC40") "1, 1.5, 2, 3, 4")
    ((= condType "PVC80") "2, 3, 4")
    ((= condType "EMT")   "1, 1.5, 2, 3, 4")
    ((= condType "RMC")   "2, 3, 4")
    (T "")
  )
)

;;; NEC (NFPA 70) Chapter 9, Table 1 percent cross-section fill limits.
(defun sds:fill-nec-limit (cableCnt)
  (cond
    ((<= cableCnt 1) 53.0)
    ((= cableCnt 2)  31.0)
    (T               40.0)
  )
)

(defun C:SDSCONDFILL (/ *error* old-echo condType tradeSize condId rawStr diams
                        cableCnt necLimit agencyLimit effLimit condArea cableArea
                        d fillPct status tradeDisp)
  (setq old-echo (getvar "CMDECHO"))
  (defun *error* (msg)
    (if old-echo (setvar "CMDECHO" old-echo))
    (if (and (= (type msg) 'STR)
             (not (member msg '("Function cancelled" "quit / exit abort")))
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*,*QUIT*")))
      (princ (strcat "\nSDSCONDFILL error: " msg))
    )
    (princ)
  )

  ;; Prompt 1: Conduit type
  (initget "PVC40 PVC80 EMT RMC Custom")
  (setq condType (getkword "\nConduit type [PVC40/PVC80/EMT/RMC/Custom] <PVC40>: "))
  (if (null condType) (setq condType "PVC40"))

  ;; Prompt 2: Trade size (or exact ID for Custom)
  (if (= condType "Custom")
    (progn
      (setq condId (getreal "\nCustom conduit inside diameter in inches <2.0>: "))
      (if (null condId) (setq condId 2.0))
      (setq tradeSize nil
            tradeDisp "Custom"
      )
      (if (<= condId 0.0)
        (progn
          (princ "\nError: Custom conduit inside diameter must be positive.")
          (setq condId nil)
        )
      )
    )
    (progn
      (setq tradeSize (getreal "\nConduit trade size in inches <2.0>: "))
      (if (null tradeSize) (setq tradeSize 2.0))
      (if (<= tradeSize 0.0)
        (progn
          (princ "\nError: Conduit trade size must be positive.")
          (setq condId nil)
        )
        (progn
          (setq condId (sds:fill-table4-id condType tradeSize)
                tradeDisp (strcat (rtos tradeSize 2 2) " in")
          )
          (if (null condId)
            (princ
              (strcat
                "\nError: Trade size " (rtos tradeSize 2 2)
                " in is not in the NEC Chapter 9 Table 4 lookup for " condType
                " (supported trade sizes: " (sds:fill-supported-sizes condType)
                " in; or choose Custom)."
              )
            )
          )
        )
      )
    )
  )

  ;; Prompt 3 & 4: Cable diameters and optional lower agency fill limit
  (if condId
    (progn
      (setq rawStr (getstring T "\nCable outer diameters in inches (comma-separated): "))
      (setq diams (sds:fill-parse-diams rawStr))
      (if (null diams)
        (princ "\nError: Invalid or empty cable diameter list; expected positive comma-separated numbers.")
        (progn
          (setq cableCnt (length diams)
                necLimit (sds:fill-nec-limit cableCnt)
                agencyLimit (getreal
                              (strcat
                                "\nOptional lower agency max fill % (Enter for NEC Table 1 = "
                                (rtos necLimit 2 1) "%): "
                              )
                            )
          )
          (cond
            ((and agencyLimit (or (<= agencyLimit 0.0) (> agencyLimit 100.0)))
             (princ "\nError: Agency max fill percentage must be between 0 and 100.")
            )
            (T
             (cond
               ((null agencyLimit)
                (setq effLimit necLimit)
               )
               ((> agencyLimit necLimit)
                (princ
                  (strcat
                    "\nNote: Entered limit (" (rtos agencyLimit 2 1)
                    "%) exceeds NEC Chapter 9 Table 1 limit (" (rtos necLimit 2 1)
                    "%); applying NEC limit (" (rtos necLimit 2 1) "%)."
                  )
                )
                (setq effLimit necLimit)
               )
               (T
                (setq effLimit agencyLimit)
               )
             )
             (setq condArea (* pi (* 0.5 condId) (* 0.5 condId))
                   cableArea 0.0
             )
             (foreach d diams
               (setq cableArea (+ cableArea (* pi (* 0.5 d) (* 0.5 d))))
             )
             (setq fillPct (* 100.0 (/ cableArea condArea))
                   status (if (<= fillPct (+ effLimit 1e-6))
                            (strcat "PASS (<= " (rtos effLimit 2 1) "%)")
                            (strcat "EXCEEDS LIMIT (> " (rtos effLimit 2 1) "%)")
                          )
             )
             (princ
               (strcat
                 "\n--- SDSCONDFILL: NEC Chapter 9 Conduit Fill ---"
                 "\n  Conduit Type   : " condType
                 "\n  Trade Size     : " tradeDisp
                 "\n  Table 4 ID     : " (rtos condId 2 3) " in"
                 "\n  Conduit Area   : " (rtos condArea 2 4) " sq in"
                 "\n  Cable Count    : " (itoa cableCnt)
                 "\n  Cable Area     : " (rtos cableArea 2 4) " sq in"
                 "\n  NEC Table 1 Lim: " (rtos necLimit 2 1) "%"
                 "\n  Effective Limit: " (rtos effLimit 2 1) "%"
                 "\n  Computed Fill  : " (rtos fillPct 2 2) "%"
                 "\n  Status         : " status
               )
             )
            )
          )
        )
      )
    )
  )
  (setvar "CMDECHO" old-echo)
  (princ)
)

(princ)
