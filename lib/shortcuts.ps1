# How AppLauncher starts a script without a console window:
#   Windows 10 2004+ and Windows 11: conhost.exe --headless
#   older Windows: wscript.exe + applauncher.vbs

function Get-HiddenStart([string]$Root, [string]$Script) {
  $conhost = Join-Path $env:WINDIR 'System32\conhost.exe'
  $ps = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
  if ([Environment]::OSVersion.Version.Build -ge 19041 -and (Test-Path $conhost)) {
    return [pscustomobject]@{ Target = $conhost; Arguments = '--headless "' + $ps + '" -NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $Root $Script) + '"'; Method = 'conhost' }
  }
  $vbsArg = if ($Script -eq 'server.ps1') { ' server' } else { '' }
  return [pscustomobject]@{ Target = Join-Path $env:WINDIR 'System32\wscript.exe'; Arguments = '"' + (Join-Path $Root 'applauncher.vbs') + '"' + $vbsArg; Method = 'vbscript' }
}

function New-LauncherShortcut([string]$Root, [string]$Path, [string]$Script, [string]$Description) {
  $start = Get-HiddenStart $Root $Script
  $wsh = New-Object -ComObject WScript.Shell
  $sc = $wsh.CreateShortcut($Path)
  $sc.TargetPath = $start.Target
  $sc.Arguments = $start.Arguments
  $sc.WorkingDirectory = $Root
  $ico = Join-Path $Root 'www\brand\icon.ico'
  if (Test-Path -LiteralPath $ico) { $sc.IconLocation = "$ico,0" }
  $sc.Description = $Description
  $sc.Save()
  # the same taskbar identity as the app window, so a pinned shortcut and the window are one button
  if ($Script -eq 'open-launcher.ps1') {
    . (Join-Path $Root 'lib\windows.ps1')
    try { [AppLauncherIdentity]::SetShortcut($Path, $LauncherAppId) } catch { Write-Warning "Could not set the taskbar identity on ${Path}: $($_.Exception.Message)" }
  }
  return $start.Method
}
