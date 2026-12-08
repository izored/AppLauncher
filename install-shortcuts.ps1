#requires -Version 5.1
# One-time setup, safe to run again: creates three shortcuts with the AppLauncher icon.
#   Desktop\AppLauncher.lnk       open AppLauncher
#   Start Menu\AppLauncher.lnk    open AppLauncher (findable from Windows search)
#   Startup\AppLauncher.lnk       at logon: opens AppLauncher, or only starts the server
#                                 when config.json has "openAtLogon": false
#   -NoStartup   skip the Startup shortcut (and remove an old one)     -NoOpen   do not open it now
param([string]$Root = $PSScriptRoot, [switch]$NoStartup, [switch]$NoOpen)
. (Join-Path $Root 'lib\paths.ps1')
$Data = Initialize-LauncherData $Root
Add-Type -AssemblyName System.Drawing
Get-ChildItem -LiteralPath $Root -Recurse -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue
$cfg = [IO.File]::ReadAllText((Join-Path $Data 'config.json')) | ConvertFrom-Json

# the icon: a black rounded square on a white rounded square (same as favicon.svg)
function New-Png([int]$s) {
  $bmp = New-Object System.Drawing.Bitmap $s, $s, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'; $g.Clear([System.Drawing.Color]::Transparent)
  $f = $s / 64.0
  function Add-Round($g, $brush, [float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
    $p = New-Object System.Drawing.Drawing2D.GraphicsPath
    $p.AddArc($x, $y, 2 * $r, 2 * $r, 180, 90); $p.AddArc($x + $w - 2 * $r, $y, 2 * $r, 2 * $r, 270, 90)
    $p.AddArc($x + $w - 2 * $r, $y + $h - 2 * $r, 2 * $r, 2 * $r, 0, 90); $p.AddArc($x, $y + $h - 2 * $r, 2 * $r, 2 * $r, 90, 90); $p.CloseFigure()
    $g.FillPath($brush, $p)
  }
  $white = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
  $ink = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(255, 17, 17, 17))
  Add-Round $g $white 0 0 $s $s (14 * $f)
  Add-Round $g $ink (12.8 * $f) (12.8 * $f) (38.4 * $f) (38.4 * $f) (9 * $f)
  $g.Dispose()
  $ms = New-Object IO.MemoryStream; $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
  return , $ms.ToArray()
}
function New-Ico([string]$Path) {
  # every size Windows asks for, from 100% to 300% display scale, so it is never scaled up
  $sizes = 256, 128, 96, 72, 64, 48, 40, 32, 24, 20, 16
  $frames = foreach ($sz in $sizes) { , (New-Png $sz) }
  $ico = New-Object IO.MemoryStream; $w = New-Object IO.BinaryWriter $ico
  $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$sizes.Count)
  $offset = 6 + 16 * $sizes.Count
  for ($i = 0; $i -lt $sizes.Count; $i++) {
    $d = if ($sizes[$i] -ge 256) { 0 } else { $sizes[$i] }
    $w.Write([byte]$d); $w.Write([byte]$d); $w.Write([byte]0); $w.Write([byte]0)
    $w.Write([uint16]1); $w.Write([uint16]32); $w.Write([uint32]$frames[$i].Length); $w.Write([uint32]$offset)
    $offset += $frames[$i].Length
  }
  foreach ($fr in $frames) { $w.Write($fr) }
  $w.Flush()
  [IO.File]::WriteAllBytes($Path, $ico.ToArray())
}
$icoPath = Join-Path $Root 'www\brand\icon.ico'
New-Ico $icoPath; Write-Host "Drew the icon: $icoPath"
# a large PNG for the page itself, so Chrome has a sharp icon too
foreach ($sz in 192, 256, 512) { [IO.File]::WriteAllBytes((Join-Path $Root "www\brand\icon-$sz.png"), (New-Png $sz)) }

. (Join-Path $Root 'lib\shortcuts.ps1')
$desc = 'Open AppLauncher: your apps, sites and repos in one place'
foreach ($dir in [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs')) {
  $lnk = Join-Path $dir 'AppLauncher.lnk'
  [void](New-LauncherShortcut $Root $lnk 'open-launcher.ps1' $desc)
  Write-Host "Created $lnk"
}
$startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'AppLauncher.lnk'
if ($NoStartup) { Remove-Item -LiteralPath $startup -Force -ErrorAction SilentlyContinue; Write-Host 'No Startup shortcut' }
else {
  $script = if ($cfg.openAtLogon -eq $false) { 'server.ps1' } else { 'open-launcher.ps1' }
  [void](New-LauncherShortcut $Root $startup $script 'Starts AppLauncher at logon')
  Write-Host "Created $startup ($script)"
}
if (-not $NoOpen) {
  $start = Get-HiddenStart $Root 'open-launcher.ps1'
  Start-Process -FilePath $start.Target -ArgumentList $start.Arguments -WorkingDirectory $Root
  Write-Host 'Opening AppLauncher...'
}
