;; Street Design Studio — Original AutoLISP Utility
;; Command: SDSLAYPRN — Generate printable transmittal list of all layouts with sizes and viewport scales
;; License: MIT (Street Design Studio)

(vl-load-com)

(defun sds:layprn-safe-str (val)
  (if (= (type val) 'STR) val "")
)

(defun sds:layprn-trim-dec (s)
  (if (vl-string-search "." s)
    (progn
      (while (and (> (strlen s) 1) (= (substr s (strlen s) 1) "0"))
        (setq s (substr s 1 (1- (strlen s))))
      )
      (if (= (substr s (strlen s) 1) ".")
        (setq s (substr s 1 (1- (strlen s))))
      )
      s
    )
    s
  )
)

(defun sds:layprn-fmt-ratio (ratio / rounded)
  (cond
    ((or (not (numberp ratio)) (<= ratio 0.0)) "N/A")
    (T
      (setq rounded (fix (+ ratio 0.5)))
      (if (and (> rounded 0) (< (abs (- ratio (float rounded))) 1e-4))
        (strcat "1:" (itoa rounded))
        (strcat "1:" (sds:layprn-trim-dec (rtos ratio 2 2)))
      )
    )
  )
)

(defun sds:layprn-join (items sep / out item)
  (setq out "")
  (foreach item items
    (if (= out "")
      (setq out item)
      (setq out (strcat out sep item))
    )
  )
  out
)

(defun sds:layprn-scan-scales ( / en ed vpId tabName vpH viewH ratio
                                  lbl key scaleMap entry)
  (setq scaleMap nil
        en (entnext))
  (while en
    (setq ed (entget en))
    (if (= (cdr (assoc 0 ed)) "VIEWPORT")
      (progn
        (setq vpId (cdr (assoc 69 ed))
              tabName (cdr (assoc 410 ed)))
        (if (and (numberp vpId)
                 (> vpId 1)
                 (= (type tabName) 'STR)
                 (/= (strcase tabName) "MODEL"))
          (progn
            (setq vpH (cdr (assoc 41 ed))
                  viewH (cdr (assoc 45 ed)))
            (if (and (numberp viewH) (numberp vpH) (> vpH 0.0) (> viewH 0.0))
              (progn
                (setq ratio (/ (float viewH) (float vpH))
                      lbl (sds:layprn-fmt-ratio ratio))
              )
              (setq lbl "Custom")
            )
            (setq key (strcase tabName)
                  entry (assoc key scaleMap))
            (if entry
              (setq scaleMap (subst (cons key (cons lbl (cdr entry))) entry scaleMap))
              (setq scaleMap (cons (list key lbl) scaleMap))
            )
          )
        )
      )
    )
    (setq en (entnext en))
  )
  scaleMap
)

(defun sds:layprn-ps-layouts (doc / acc nm lay)
  (setq acc nil)
  (vlax-for lay (vla-get-Layouts doc)
    (setq nm (sds:layprn-safe-str (vla-get-Name lay)))
    (if (and (/= nm "") (/= (strcase nm) "MODEL"))
      (setq acc (cons (list (vla-get-TabOrder lay) nm lay) acc))
    )
  )
  (vl-sort acc (function (lambda (a b) (< (car a) (car b)))))
)

(defun C:SDSLAYPRN ( / *error* old-ce doc scaleMap layouts item
                       tabOrd layName lay media ctb rec scaleText)
  (defun *error* (msg)
    (if old-ce (setvar "CMDECHO" old-ce))
    (if (and (= (type msg) 'STR)
             (not (wcmatch (strcase msg) "*BREAK*,*CANCEL*,*EXIT*")))
      (princ (strcat "\nSDSLAYPRN error: " msg))
    )
    (princ)
  )

  (setq old-ce (getvar "CMDECHO")
        doc (vla-get-ActiveDocument (vlax-get-acad-object)))
  (setvar "CMDECHO" 0)

  (setq scaleMap (sds:layprn-scan-scales)
        layouts (sds:layprn-ps-layouts doc))

  (princ "\n=== SDSLAYPRN: Layout Transmittal Manifest ===")
  (if (null layouts)
    (princ "\n  (No Paper Space layouts found)")
    (foreach item layouts
      (setq tabOrd (car item)
            layName (cadr item)
            lay (caddr item)
            media (sds:layprn-safe-str (vla-get-CanonicalMediaName lay))
            ctb (sds:layprn-safe-str (vla-get-StyleSheet lay))
            rec (assoc (strcase layName) scaleMap)
            scaleText (if rec
                        (sds:layprn-join (reverse (cdr rec)) ", ")
                        "No VP"))
      (princ (strcat "\n  Tab " (itoa tabOrd)
                     " | " layName
                     " | Media: " (if (/= media "") media "<None>")
                     " | StyleSheet: " (if (/= ctb "") ctb "<None>")
                     " | Scale(s): " scaleText))
    )
  )
  (princ (strcat "\nTotal Paper Space layout(s): " (itoa (length layouts))))

  (if old-ce (setvar "CMDECHO" old-ce))
  (princ)
)

(princ)
