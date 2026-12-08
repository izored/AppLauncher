#requires -Version 5.1
# Opens AppLauncher: starts the local server if it is not answering, then opens the page as a
# Chrome app window, or an Edge one without Chrome (falls back to the default browser).
# Only one window: if it is already open, it is restored and brought to the front instead.
param([string]$Root = $PSScriptRoot)
. (Join-Path $Root 'lib\paths.ps1')
$Data = Initialize-LauncherData $Root
. (Join-Path $Root 'lib\windows.ps1')

$mutex = New-Object System.Threading.Mutex($false, 'Local\AppLauncherOpen')
try { [void]$mutex.WaitOne(20000) } catch [System.Threading.AbandonedMutexException] { }

$cfg = [IO.File]::ReadAllText((Join-Path $Data 'config.json')) | ConvertFrom-Json
$port = if ($cfg.port) { [int]$cfg.port } else { 8791 }
$url = "http://localhost:$port/"

function Test-Up { try { return ((Invoke-WebRequest -Uri ($url + 'api/ping') -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200) } catch { return $false } }

if (-not (Test-Up)) {
  Start-Process powershell.exe -WindowStyle Hidden -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + (Join-Path $Root 'server.ps1') + '"')
  for ($i = 0; $i -lt 60 -and -not (Test-Up); $i++) { Start-Sleep -Milliseconds 250 }
}

# Installed as an app from Settings (frameless window)? Then Chrome made its own shortcut, and that
# window has Chrome's own taskbar identity, so open it through that shortcut and leave it alone.
$pwa = $null
$pwaLnk = Join-Path ([Environment]::GetFolderPath('Programs')) 'Chrome Apps\AppLauncher.lnk'
if (Test-Path -LiteralPath $pwaLnk) {
  $sc = (New-Object -ComObject WScript.Shell).CreateShortcut($pwaLnk)
  if ($sc.Arguments -match '--app-id=' -and (Test-Path -LiteralPath $sc.TargetPath)) { $pwa = $sc }
}

$open = @(Get-LauncherWindows)
if ($open.Count) { if (-not $pwa) { Set-LauncherIdentity $Root }; [AppLauncherWindows]::BringToFront($open[0]); exit 0 }

if ($pwa) {
  Start-Process -FilePath $pwa.TargetPath -ArgumentList $pwa.Arguments
  for ($i = 0; $i -lt 40 -and -not (Get-LauncherWindows).Count; $i++) { Start-Sleep -Milliseconds 250 }
  exit 0
}

$browser = $null
foreach ($exe in 'chrome.exe', 'msedge.exe') {
  foreach ($hive in 'HKCU', 'HKLM') {
    $p = (Get-ItemProperty "${hive}:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$exe" -ErrorAction SilentlyContinue).'(default)'
    if ($p) { $p = $p.Trim('"') }
    if ($p -and (Test-Path -LiteralPath $p)) { $browser = $p; break }
  }
  if ($browser) { break }
}
$w = if ($cfg.window -and $cfg.window.width) { [int]$cfg.window.width } else { 1240 }
$h = if ($cfg.window -and $cfg.window.height) { [int]$cfg.window.height } else { 860 }
if ($browser) {
  Start-Process -FilePath $browser -ArgumentList "--app=$url", "--window-size=$w,$h"
  for ($i = 0; $i -lt 40 -and -not (Get-LauncherWindows).Count; $i++) { Start-Sleep -Milliseconds 250 }
  # Chrome sets its own icon from the favicon as the page loads, so stamp ours a few times
  foreach ($wait in 0, 800, 2500) { Start-Sleep -Milliseconds $wait; Set-LauncherIdentity $Root }
}
else { Start-Process $url }
