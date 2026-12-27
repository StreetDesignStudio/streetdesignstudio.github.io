@echo off
title SDS AutoCAD check
cd /d "%~dp0"
if not exist "lab\autolisp\calibration-pack\run-calibration.ps1" (
  echo The files are not extracted. Right-click the ZIP, choose Extract All, then run RUN-ME from the new folder.
  pause
  exit /b 1
)
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "lab\autolisp\calibration-pack\run-calibration.ps1"
echo.
if exist "lab\autolisp\calibration-pack\out" explorer "lab\autolisp\calibration-pack\out"
pause
