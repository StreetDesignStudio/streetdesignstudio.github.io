<#
.SYNOPSIS
  SDS AutoLISP Lab - One-step Real AutoCAD Calibration Pack Runner.
  Copies all 13 target LISPs and reference DWGs into an isolated work-copy folder
  (never modifies repo files), runs EVERY REAL COMMAND with its real prompts in licensed
  desktop AutoCAD, reads measured outputs back, and writes out/results.json + out/dwg/.
#>
param(
  [string]$AcadExe = "",
  [string]$OutDir = "",
  [int]$Tick = 1000,
  [double]$Slow = 1
)

$ErrorActionPreference = "Stop"
$PackDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RepoRoot = (Resolve-Path (Join-Path $PackDir "..\..\..")).Path
$WorkCopy = Join-Path $PackDir "work-copy"
if (-not $OutDir) { $OutDir = Join-Path $PackDir "out" }

# Results of an earlier run are kept under another name
if (Test-Path -LiteralPath $OutDir) { Rename-Item -LiteralPath $OutDir -NewName ("$(Split-Path -Leaf $OutDir)-before-$(Get-Date -Format yyyyMMdd-HHmmss)") }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$LogFile = Join-Path $OutDir "run-log.txt"
"Started $(Get-Date -Format s), PowerShell $($PSVersionTable.PSVersion)" | Set-Content -Encoding UTF8 $LogFile
function Say($text) { Write-Host $text; Add-Content -Encoding UTF8 $LogFile $text }
trap {
  Write-Host ""
  Write-Host "STOPPED: $($_.Exception.Message)" -ForegroundColor Red
  Write-Host $_.InvocationInfo.PositionMessage
  Add-Content -Encoding UTF8 $LogFile "STOPPED: $($_.Exception.Message)`n$($_.InvocationInfo.PositionMessage)"
  exit 1
}

# 1. Find Civil 3D or AutoCAD and the switches it is normally started with.
#    Civil 3D is acad.exe started with /product C3D. Without that switch it asks for an AutoCAD license.
function Get-Switches($text) {
  $keep = @()
  foreach ($name in "ld", "p", "product", "language") {
    $m = [regex]::Match("$text", "(?i)(?:^|\s)/$name\s+(`"[^`"]*`"|\S+)")
    if ($m.Success) { $keep += "/$name $($m.Groups[1].Value)" }
  }
  $keep -join " "
}
function Add-Choice($exe, $switches, $from) {
  if ($exe -and (Split-Path -Leaf $exe) -eq "acad.exe" -and (Test-Path -LiteralPath $exe -ErrorAction SilentlyContinue)) {
    $script:Choices += [pscustomobject]@{ Exe = $exe; Switches = $switches; From = $from; Civil = ($switches -match "(?i)/product\s+`"?C3D") }
  }
}
$Choices = @()

# a. A Civil 3D or AutoCAD that is open now shows exactly how it was started
$running = @(Get-CimInstance Win32_Process -Filter "Name='acad.exe'" -ErrorAction SilentlyContinue)
foreach ($item in $running) { Add-Choice $item.ExecutablePath (Get-Switches $item.CommandLine) "the open program" }

# b. Shortcuts on the desktop, taskbar and Start menu
if (-not ($Choices | Where-Object Civil)) {
  $places = @("$env:ProgramData\Microsoft\Windows\Start Menu\Programs", "$env:APPDATA\Microsoft\Windows\Start Menu\Programs",
              "$env:APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar", "$env:PUBLIC\Desktop",
              [Environment]::GetFolderPath("Desktop")) | Where-Object { $_ }
  try {
    $shell = New-Object -ComObject WScript.Shell
    foreach ($file in (Get-ChildItem -Path $places -Recurse -Filter "*.lnk" -ErrorAction SilentlyContinue)) {
      $link = $shell.CreateShortcut($file.FullName)
      Add-Choice $link.TargetPath (Get-Switches $link.Arguments) "shortcut $($file.Name)"
    }
  } catch { Say "Could not read the shortcuts: $($_.Exception.Message)" }
}

# c. Installed copies. A C3D folder beside acad.exe means Civil 3D
$folders = @()
foreach ($key in (Get-ItemProperty "HKLM:\SOFTWARE\Autodesk\AutoCAD\R*\ACAD-*" -ErrorAction SilentlyContinue)) {
  $place = $key.PSObject.Properties["AcadLocation"]
  if ($place -and $place.Value) { $folders += $place.Value }
}
foreach ($drive in (Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue)) {
  foreach ($year in 2027, 2026, 2025, 2024, 2023, 2022) { $folders += "$($drive.Root)Program Files\Autodesk\AutoCAD $year" }
}
if ($AcadExe) { $folders = @(Split-Path -Parent $AcadExe) + $folders }
foreach ($folder in ($folders | ForEach-Object { $_.TrimEnd("\") } | Select-Object -Unique)) {
  $switches = ""
  if (Test-Path -LiteralPath (Join-Path $folder "C3D") -ErrorAction SilentlyContinue) {
    $base = Join-Path $folder "AecBase.dbx"
    if (Test-Path -LiteralPath $base) { $switches = "/ld `"$base`" " }
    $switches += "/p `"<<C3D_Imperial>>`" /product C3D /language en-US"
  }
  Add-Choice (Join-Path $folder "acad.exe") $switches "installed folder"
}

if ($AcadExe) { $Choices = @($Choices | Where-Object { $_.Exe -eq $AcadExe }) }
foreach ($c in $Choices) { Say "Found $($c.Exe) | $($c.Switches) | $($c.From)" }

# Civil 3D first, Imperial before Metric, otherwise the order found
$Pick = $Choices | Where-Object { $_.Civil -and $_.Switches -notmatch "Metric" } | Select-Object -First 1
if (-not $Pick) { $Pick = $Choices | Where-Object Civil | Select-Object -First 1 }
if (-not $Pick) {
  Say "Civil 3D was not found."
  Say "Open Civil 3D the way you normally do, wait until it is ready, then come back to this window."
  Read-Host "Press Enter when Civil 3D is open (or press Enter now to use plain AutoCAD)" | Out-Null
  $Choices2 = $Choices; $Choices = @()
  $running = @(Get-CimInstance Win32_Process -Filter "Name='acad.exe'" -ErrorAction SilentlyContinue)
  foreach ($item in $running) { Add-Choice $item.ExecutablePath (Get-Switches $item.CommandLine) "the open program"; Say "Open now: $($item.ExecutablePath) $(Get-Switches $item.CommandLine)" }
  $Pick = @($Choices + $Choices2) | Sort-Object { -not $_.Civil } | Select-Object -First 1
}
if (-not $Pick) {
  Say "STOPPED: no full AutoCAD or Civil 3D found. AutoCAD LT and DWG TrueView cannot run this check."
  exit 2
}
$AcadExe = $Pick.Exe
$ProductArgs = $Pick.Switches
Say "Using $AcadExe $ProductArgs"

$tries = 0
while (Get-Process -Name acad -ErrorAction SilentlyContinue) {
  $tries++
  if ($tries -gt 5) { Say "STOPPED: Civil 3D or AutoCAD is still open."; exit 3 }
  Read-Host "Save your work and close Civil 3D and AutoCAD, then press Enter" | Out-Null
}

# 2. Prepare clean isolated work-copy and output folders (originals untouched)
if (Test-Path $WorkCopy) { Remove-Item -Recurse -Force $WorkCopy }
New-Item -ItemType Directory -Force -Path $WorkCopy, (Join-Path $WorkCopy "lisp"),
  (Join-Path $WorkCopy "cadtools-10"), (Join-Path $WorkCopy "cadtools-12"),
  (Join-Path $WorkCopy "dynbuild-11\masters"), (Join-Path $WorkCopy "dynbuild-13\masters"),
  $OutDir, (Join-Path $OutDir "dwg"), (Join-Path $OutDir "rows") | Out-Null

$LispFiles = @(
  "public\downloads\autolisp\commands\CB.lsp",
  "public\downloads\autolisp\commands\RB.lsp",
  "public\downloads\autolisp\commands\DSTTREE.lsp",
  "public\downloads\autolisp\commands\DYNROTBLOCK.lsp",
  "public\downloads\autolisp\commands\EXPLAYALL.lsp",
  "public\downloads\autolisp\commands\XRESETLAYERS.lsp",
  "public\downloads\autolisp\commands\XRL.lsp",
  "public\downloads\autolisp\commands\XRLA.lsp",
  "public\downloads\autolisp\EASYWORKFLOW.lsp",
  "build-kit\dynamic\CAD-TOOLS.lsp",
  "build-kit\dynamic\DYNBUILD.lsp",
  "data\reference\pre-root-migration-20261130\CAD-TOOLS.lsp",
  "data\reference\pre-root-migration-20261130\DYNBUILD.lsp"
)

foreach ($rel in $LispFiles) {
  $src = Join-Path $RepoRoot $rel
  $dst = Join-Path $WorkCopy (Join-Path "lisp" $rel)
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $dst) | Out-Null
  Copy-Item -Force $src $dst
}

# Stage separate isolated copies for CAD-TOOLS (rows 10 & 12) and DYNBUILD (rows 11 & 13)
Copy-Item -Force (Join-Path $RepoRoot "public\blocklab\dwg\DYNBLK-ARROW-LT.dwg") (Join-Path $WorkCopy "cadtools-10\DYNBLK-ARROW-LT.dwg")
Copy-Item -Force (Join-Path $RepoRoot "public\blocklab\dwg\DYNBLK-ARROW-LT.dwg") (Join-Path $WorkCopy "cadtools-12\DYNBLK-ARROW-LT.dwg")

Copy-Item -Force (Join-Path $RepoRoot "build-kit\dynamic\DYNAMIC-SOURCE.dwg") (Join-Path $WorkCopy "dynbuild-11\DYNAMIC-SOURCE.dwg")
Copy-Item -Force (Join-Path $RepoRoot "build-kit\dynamic\DYNAMIC-FAMILY-MAP.csv") (Join-Path $WorkCopy "dynbuild-11\DYNAMIC-FAMILY-MAP.csv")
Copy-Item -Force (Join-Path $RepoRoot "build-kit\dynamic\DYNAMIC-SOURCE.dwg") (Join-Path $WorkCopy "dynbuild-13\DYNAMIC-SOURCE.dwg")
Copy-Item -Force (Join-Path $RepoRoot "build-kit\dynamic\DYNAMIC-FAMILY-MAP.csv") (Join-Path $WorkCopy "dynbuild-13\DYNAMIC-FAMILY-MAP.csv")

$zipPath = Join-Path $RepoRoot "build-kit\dynamic\DYNBUILD.zip"
$zipTmp = Join-Path $WorkCopy "_zip_extract"
Expand-Archive -Force $zipPath $zipTmp
Get-ChildItem -Path $zipTmp -Recurse -Filter "*.dwg" | Where-Object { $_.Directory.Name -ieq "masters" } | ForEach-Object {
  Copy-Item -Force $_.FullName (Join-Path $WorkCopy "dynbuild-11\masters\$($_.Name)")
  Copy-Item -Force $_.FullName (Join-Path $WorkCopy "dynbuild-13\masters\$($_.Name)")
}
Remove-Item -Recurse -Force $zipTmp

# 3. Test sheet sets for DSTTREE, written the way AutoCAD stores a .dst
$Encode = New-Object 'byte[]' 256
for ($c = 255; $c -ge 0; $c--) {
  $hc = $c -shr 4
  $add = 8; if ($hc -band 1) { $add = 6 }
  $dec = (255 + ((($hc + $add) -band 15) -shl 4) + (($c -band 15) -bxor 13)) -band 255
  $Encode[$dec] = [byte]$c
}
foreach ($set in @(@("dst-test-03", "CAL-SET"), @("dst-suite-09", "CAL-SUITE-SET"))) {
  $dir = Join-Path $WorkCopy $set[0]
  $sheets = Join-Path $dir "A"
  New-Item -ItemType Directory -Force -Path $sheets | Out-Null
  $xml = '<?xml version="1.0" encoding="utf-8"?><AcSmDatabase><AcSmSheetSet clsid="0"><AcSmProp propname="Name">Cal Set</AcSmProp>' +
    '<AcSmSheet clsid="1"><AcSmProp propname="Number">C-1</AcSmProp><AcSmProp propname="Title">Signing &amp; Striping</AcSmProp>' +
    '<AcSmAcDbLayoutReference clsid="2"><AcSmProp propname="Name">Layout1</AcSmProp><AcSmProp propname="FileName">' + (Join-Path $sheets "CAL-01.dwg") + '</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet>' +
    '<AcSmSheet clsid="3"><AcSmProp propname="Number">C-2</AcSmProp><AcSmProp propname="Title">Missing Sheet</AcSmProp>' +
    '<AcSmAcDbLayoutReference clsid="4"><AcSmProp propname="Name">Plan2</AcSmProp><AcSmProp propname="FileName">' + (Join-Path $sheets "CAL-02.dwg") + '</AcSmProp></AcSmAcDbLayoutReference></AcSmSheet>' +
    '</AcSmSheetSet></AcSmDatabase>'
  $plain = [Text.Encoding]::UTF8.GetBytes($xml)
  for ($i = 0; $i -lt $plain.Length; $i++) { $plain[$i] = $Encode[$plain[$i]] }
  [IO.File]::WriteAllBytes((Join-Path $dir "$($set[1]).dst"), $plain)
}

# 4. The 13 checks. Each step types the real command and its answers.
$RowSteps = @{
  1 = "CB`n22,10`nCAL_CB_COPY"
  2 = "RB`n22,10`nCAL_RB_REN"
  3 = "DSTTREE"
  4 = "DYNROTBLOCK`n_All`n`nCAL_DRB_BLK`n10,0`n15,0"
  5 = "EXPLAYALL"
  6 = "XRESETLAYERS"
  7 = "XRL"
  8 = "XRLA"
  9 = "XRESETLAYERS`nEXPLAYALL`nDSTTREE"
}
$RowNames = @{ 1 = "CB"; 2 = "RB"; 3 = "DSTTREE"; 4 = "DYNROTBLOCK"; 5 = "EXPLAYALL"; 6 = "XRESETLAYERS"; 7 = "XRL"; 8 = "XRLA"
  9 = "EASYWORKFLOW"; 10 = "CAD-TOOLS"; 11 = "DYNBUILD"; 12 = "CAD-TOOLS, archived copy"; 13 = "DYNBUILD, archived copy" }
$DrawingRows = @{
  10 = @("cadtools", "DYNEXPORT`nPM-", "cadtools-10\DYNBLK-ARROW-LT.dwg", "build-kit/dynamic/CAD-TOOLS.lsp", "cal-10-cadtools.dwg")
  11 = @("dynbuild", "DYNTEST", "dynbuild-11\DYNAMIC-SOURCE.dwg", "build-kit/dynamic/DYNBUILD.lsp", "cal-11-dynbuild.dwg")
  12 = @("cadtools", "DYNEXPORT`nPM-", "cadtools-12\DYNBLK-ARROW-LT.dwg", "data/reference/pre-root-migration-20261130/CAD-TOOLS.lsp", "cal-12-cadtools-pre.dwg")
  13 = @("dynbuild", "DYNTEST", "dynbuild-13\DYNAMIC-SOURCE.dwg", "data/reference/pre-root-migration-20261130/DYNBUILD.lsp", "cal-13-dynbuild-pre.dwg")
}
$TraceFile = Join-Path $OutDir "trace.txt"
$RowsDir = Join-Path $OutDir "rows"
$script:SessionNo = 0
$script:Reasons = @{}
$script:OldTrace = 0

function Lisp-Path($p) { $p -replace '\\', '\\' }
function Read-Shared($file) {
  if (-not (Test-Path -LiteralPath $file)) { return @() }
  try {
    $stream = New-Object System.IO.FileStream($file, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
    $reader = New-Object System.IO.StreamReader($stream)
    $text = $reader.ReadToEnd(); $reader.Close()
    return @($text -split "`r?`n" | Where-Object { $_ })
  } catch { return @() }
}
function Session-Trace { @(Read-Shared $TraceFile | Select-Object -Skip $script:OldTrace) }
function Row-File($id) { Join-Path $RowsDir ("row-{0:00}.json" -f $id) }

# Names of the windows this Civil 3D shows, so that a question on screen is recorded
try {
  Add-Type -TypeDefinition @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public static class SdsWindows {
  delegate bool Each(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr w, Each e, IntPtr p);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  static string Text(IntPtr h) { StringBuilder s = new StringBuilder(300); GetWindowText(h, s, 300); return s.ToString(); }
  public static string[] For(int id) {
    List<string> found = new List<string>();
    EnumWindows(delegate(IntPtr h, IntPtr p) {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid != (uint)id || !IsWindowVisible(h)) return true;
      StringBuilder c = new StringBuilder(100); GetClassName(h, c, 100);
      string line = Text(h);
      if (line == "") return true;
      if (c.ToString() == "#32770") EnumChildWindows(h, delegate(IntPtr k, IntPtr q) { string t = Text(k); if (t != "") line += " / " + t; return true; }, IntPtr.Zero);
      found.Add(line); return true;
    }, IntPtr.Zero);
    return found.ToArray();
  }
}
"@
} catch { Say "Window names will not be recorded: $($_.Exception.Message)" }
function Window-Names($id) { try { [SdsWindows]::For($id) -join " || " } catch { "" } }

# One Civil 3D session for the given rows. Returns the rows that were started and not finished.
function Run-Session($ids, $drawing) {
  $script:SessionNo++
  $script:OldTrace = @(Read-Shared $TraceFile).Count
  $scr = Join-Path $WorkCopy ("run-{0:00}.scr" -f $script:SessionNo)
  $lines = @(
    "(setq *sds-cal-work* `"$(Lisp-Path $WorkCopy)`")",
    "(setq *sds-cal-out* `"$(Lisp-Path $OutDir)`")",
    "(load `"$((Join-Path $PackDir 'sds-calibrate.lsp') -replace '\\', '/')`")",
    "(cal:session)")
  if (-not (Test-Path -LiteralPath (Row-File 13))) { $lines += "(cal:init-all-13)" }
  foreach ($id in $ids) {
    if ($id -le 9) {
      $two = "{0:00}" -f $id
      $lines += "(cal:go `"start`" $id 'cal:prep-$two nil)", $RowSteps[$id], "(cal:go `"measure`" $id 'cal:measure-$two nil)"
    } else {
      $d = $DrawingRows[$id]
      $lines += "(cal:go `"start`" $id 'cal:prep-$($d[0]) (list $id `"$($d[3])`"))", $d[1], "(cal:go `"measure`" $id 'cal:measure-$($d[0]) (list $id `"$($d[3])`" `"$($d[4])`"))"
    }
  }
  $lines += "(cal:end)", "_.QUIT _Y"
  (($lines -join "`n") -replace "`r", "") -replace "`n", "`r`n" | Set-Content -Encoding ASCII $scr

  $open = ""
  if ($drawing) { $open = "`"$(Join-Path $WorkCopy $drawing)`" " }
  $argLine = "$open$ProductArgs /nologo /b `"$scr`"".Trim()
  Say ""
  if ($ids.Count) { Say "Session $($script:SessionNo): starting Civil 3D for $(($ids | ForEach-Object { $RowNames[$_] }) -join ', ')" }
  else { Say "Session $($script:SessionNo): starting Civil 3D once more to put your settings back" }
  $proc = Start-Process -FilePath $AcadExe -ArgumentList $argLine -PassThru
  $seen = 0; $change = Get-Date; $stage = "opening"; $told = ""; $why = ""; $reported = @{}; $extra = 0
  while ($true) {
    Start-Sleep -Milliseconds $Tick
    $trace = @(Session-Trace)
    $logs = @(Get-ChildItem -Path (Join-Path $WorkCopy "dynbuild-*\DYNBUILD.log") -ErrorAction SilentlyContinue | Measure-Object Length -Sum)
    $size = 0; if ($logs.Count -and $logs[0].Sum) { $size = $logs[0].Sum }
    if ($trace.Count -gt $seen -or $size -ne $extra) { $change = Get-Date; $seen = $trace.Count; $extra = $size; $told = "" }
    foreach ($entry in $trace) {
      $part = $entry -split "\|", 3
      if ($part[0] -eq "done" -and -not $reported[$part[1]]) {
        $reported[$part[1]] = $true
        $verdict = "?"
        if ((@(Read-Shared (Row-File ([int]$part[1]))) -join "") -match '"autocadStatus":"([A-Z_]+)"') { $verdict = $Matches[1] }
        Say ("  {0,2} {1}: {2}" -f $part[1], $RowNames[[int]$part[1]], $verdict)
      }
    }
    if ($trace.Count) { $stage = ($trace[-1] -split "\|", 3)[0] }
    $quiet = ((Get-Date) - $change).TotalSeconds
    if ($proc.HasExited) { if ($stage -ne "end") { $why = "Civil 3D closed before this step finished" }; break }
    if ($stage -eq "end") { if ($quiet -gt (20 * $Slow)) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue; break }; continue }
    $limit = 150
    if ($stage -eq "opening" -or $stage -eq "load") { $limit = 900 }
    elseif ($ids[0] -ge 10) { $limit = 420 }
    if (($stage -eq "opening" -or $stage -eq "load") -and $quiet -gt (25 * $Slow) -and $told -ne $stage) {
      $told = $stage
      Say "  Waiting. If Civil 3D asks about loading a file from this folder, choose Load."
    }
    if ($quiet -gt ($limit * $Slow)) {
      $why = "No progress for $limit seconds after '$($trace | Select-Object -Last 1)'. Windows: $(Window-Names $proc.Id)"
      Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
      break
    }
  }
  $proc.WaitForExit(20000) | Out-Null
  $trace = @(Session-Trace)

  # Keep AutoCAD's own command history for this session
  $n = 0
  foreach ($entry in ($trace | Where-Object { $_ -like "log|*" })) {
    $log = ($entry -split "\|", 3)[2]
    if ($log -and (Test-Path -LiteralPath $log)) { $n++; Copy-Item -LiteralPath $log -Destination (Join-Path $OutDir ("history-{0:00}-{1}.txt" -f $script:SessionNo, $n)) -ErrorAction SilentlyContinue }
  }
  $script:Ended = ($stage -eq "end")
  $script:Began = @($trace | Where-Object { $_ -like "session|*" }).Count -gt 0
  $done = @($trace | Where-Object { $_ -like "done|*" } | ForEach-Object { [int]($_ -split "\|")[1] })
  $started = @($trace | Where-Object { $_ -like "start|*" } | ForEach-Object { [int]($_ -split "\|")[1] })
  $script:Done = $done
  $script:Stuck = @($started | Where-Object { $done -notcontains $_ })
  if ($why) {
    Say "  STOPPED: $why"
    foreach ($id in $script:Stuck) { $script:Reasons[$id] = $why; Say ("  {0,2} {1}: did not finish, going on with the rest" -f $id, $RowNames[$id]) }
  }
}

Say ""
Say "Civil 3D will open and close several times, about 10 to 20 minutes in all. Do not click or type in it."
Say "The one exception: if it asks about loading a file from this folder, choose Load."

$pending = @(1..9)
$failsToStart = 0
while ($pending.Count -and $failsToStart -lt 2) {
  Run-Session $pending ""
  if (-not $script:Began -or ($script:Done.Count + $script:Stuck.Count) -eq 0) { $failsToStart++; continue }
  $pending = @($pending | Where-Object { $script:Done -notcontains $_ -and $script:Stuck -notcontains $_ })
}
if ($failsToStart -lt 2) { foreach ($id in 10..13) { Run-Session @($id) $DrawingRows[$id][2] } }
if ((Test-Path -LiteralPath (Join-Path $OutDir "settings.txt")) -and -not $script:Ended) { Run-Session @() "" }

# 5. One result file. A row without a measurement stays NOT_RUN and carries the reason.
$rows = @(); $tally = @{}
Say ""
Say "RESULTS"
foreach ($id in 1..13) {
  $text = (@(Read-Shared (Row-File $id)) -join "").Trim()
  if (-not $text) { $text = "{`"id`":$id,`"file`":`"$($LispFiles[$id - 1] -replace '\\', '/')`",`"commandInvoked`":`"`",`"sourceLoaded`":false,`"autocadStatus`":`"NOT_RUN`",`"checksPassed`":0,`"checksTotal`":0,`"measured`":{},`"expected`":{},`"outputDwg`":`"`",`"detail`":`"Not reached`"}" }
  if ($script:Reasons[$id]) {
    $clean = ($script:Reasons[$id] -replace '\\', '/' -replace '"', "'" -replace '[^\x20-\x7e]', ' ')
    $text = [regex]::Replace($text, '"detail":".*"\}$', { param($m) "`"detail`":`"$clean`"}" })
  }
  $status = "NOT_RUN"; if ($text -match '"autocadStatus":"([A-Z_]+)"') { $status = $Matches[1] }
  $tally[$status] = 1 + [int]$tally[$status]
  Say ("  {0,2} {1}: {2}" -f $id, $RowNames[$id], $status)
  $rows += $text
}
$ver = (@(Read-Shared $TraceFile | Where-Object { $_ -like "session|*" }) | Select-Object -First 1)
if ($ver) { $ver = ($ver -split "\|", 3)[2] }
"{`"source`":`"REAL_AUTOCAD`",`"acadver`":`"$ver`",`"generatedAt`":`"$(Get-Date -Format s)`",`"results`":[`r`n$($rows -join ",`r`n")`r`n]}" | Set-Content -Encoding ASCII (Join-Path $OutDir "results.json")
Say ""
Say "FINISHED: $([int]$tally['PASS']) passed, $([int]$tally['FAIL']) failed, $([int]$tally['NOT_RUN']) did not finish. Row 13 is an old copy that should fail."
Say "Zip this folder and send it back: $OutDir"
