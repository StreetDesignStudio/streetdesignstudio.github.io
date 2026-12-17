# AutoCAD acceptance checks

These checks cover the four repaired commands in a disposable AutoCAD for Windows session. No AutoCAD result is implied by the static Python tests.

1. Use a clean AutoCAD test profile with no startup copies of these commands. Use trusted, reviewed files from a single checkout. Leave AutoCAD security settings unchanged. Create an empty untitled Model drawing on layer 0. Close any production drawings first.
2. APPLOAD `pipeline/sds_runtime_acceptance.lsp`. Run `SDSQASINGLE`. Pick `public/downloads/autolisp/EASYTEXT.lsp` as a directory marker. In this mode only the four individual files in `commands/` load. If COPYINPLACE prompts for a selection, enter `_ALL` and press Enter twice. Do not add geometry during the test.
3. Copy the result path from the command history. Discard the drawing without saving. Repeat in another clean drawing with `SDSQASUITE`. This loads EASYTEXT, EASYSELECT, EASYEDIT and EASYWORKFLOW. The two runs must stay separate to prevent previously loaded commands from hiding failures.
4. Retain the two logs alongside the tested Git SHA. Each file lives in TEMPPREFIX and records the mode, AutoCAD version and date. Open it before Windows clears temporary files. A successful mode has four load checks, 24 PASS records, no FAIL, ERROR, BLOCKED or ABORT entries and a final `END|PASS`. An incomplete log never passes. A refusal before file selection is a blocked run.

TEXTFLIP checks repeated toggling for flags 0, 2, 4 and 6 with unchanged geometry. COPYINPLACE checks a coincident duplicate and CMDECHO. LAYCB tests implied selection and the empty dialog path with clipboard and dialog functions intercepted. LISPY tests dispatch with folder scanning and saving intercepted. User clipboard contents, real folder reload, QSAVE, Escape interruption and cross-layer changes remain untested. The harness restores CMDECHO, PICKFIRST, COPYMODE and OSMODE on completion and attempts restoration on errors. If interrupted, inspect the log and discard the test drawing. Do not save or reuse it.
Validate the recorded results with `python pipeline/check_sds_runtime_logs.py single.log suite.log`, substituting the actual paths.
