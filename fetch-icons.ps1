#requires -Version 5.1
# Finds an icon for every tile that has a web address and no icon yet, and saves it to the data
# folder's icons\ as <tile id>.<ext>. With -Thumbs it also takes a screenshot of each page with
# Chrome or Edge in headless mode (its own throwaway profile, so your browser is never touched)
# and saves it as <tile id>.thumb.png, the image the tile shows on hover.
#   -Id <tile>   only that tile        -Force   replace what is already there
# Started by the server in the background; safe to run by hand.
param([string]$Root = $PSScriptRoot, [string]$Id, [switch]$Force, [switch]$Thumbs)
$ErrorActionPreference = 'Continue'
. (Join-Path $Root 'lib\paths.ps1')
$Data = Initialize-LauncherData $Root
$iconDir = Join-Path $Data 'icons'
$logFile = Join-Path $Data 'logs\fetch-icons.log'
$exts = '.png', '.jpg', '.webp', '.ico', '.svg', '.gif'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
function Write-Log([string]$m) { try { Add-Content -LiteralPath $logFile -Value ('{0}  {1}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $m) -Encoding UTF8 } catch { } }

# 6 seconds at most per request: a tile whose app is not running must not hold up the others
function Get-Bytes([string]$url) {
  # "localhost" can resolve to ::1 first, where some Docker ports accept and then hang: use IPv4
  $url = $url -replace '^(https?://)localhost([:/]|$)', '${1}127.0.0.1$2'
  try {
    $req = [Net.HttpWebRequest]::Create($url)
    $req.UserAgent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppLauncher'
    $req.Timeout = 6000; $req.ReadWriteTimeout = 6000
    $res = $req.GetResponse()
    try {
      $ms = New-Object IO.MemoryStream
      $script:LastUrl = $res.ResponseUri.AbsoluteUri   # where redirects ended: relative icon links resolve from here
      $res.GetResponseStream().CopyTo($ms)
      if ($ms.Length -gt 5MB) { return $null }
      return , $ms.ToArray()
    } finally { $res.Close() }
  } catch { return $null }
}
function Get-Ext([byte[]]$b) {
  if (-not $b -or $b.Length -lt 12) { return $null }
  if ($b[0] -eq 0x89 -and $b[1] -eq 0x50) { return '.png' }
  if ($b[0] -eq 0xFF -and $b[1] -eq 0xD8) { return '.jpg' }
  if ($b[0] -eq 0x52 -and $b[1] -eq 0x49 -and $b[8] -eq 0x57) { return '.webp' }
  if ($b[0] -eq 0x47 -and $b[1] -eq 0x49) { return '.gif' }
  if ($b[0] -eq 0 -and $b[1] -eq 0 -and $b[2] -eq 1 -and $b[3] -eq 0) { return '.ico' }
  if ([Text.Encoding]::UTF8.GetString($b, 0, [Math]::Min($b.Length, 512)) -match '<svg[\s>]') { return '.svg' }
  return $null
}
function Test-Has([string]$base) { foreach ($e in $exts) { if (Test-Path -LiteralPath (Join-Path $iconDir ($base + $e))) { return $true } }; return $false }
function Remove-Base([string]$base) { foreach ($e in $exts) { Remove-Item -LiteralPath (Join-Path $iconDir ($base + $e)) -Force -ErrorAction SilentlyContinue } }

# icon links in the page, best first: apple-touch-icon (large), then svg, png and any icon, then /favicon.ico
function Find-IconUrls([string]$pageUrl) {
  $urls = New-Object System.Collections.ArrayList
  $html = $null
  $script:LastUrl = $null
  try { $html = [Text.Encoding]::UTF8.GetString((Get-Bytes $pageUrl)) } catch { }
  if ($script:LastUrl) { $pageUrl = $script:LastUrl }
  if ($html) {
    $links = [regex]::Matches($html, '<link\b[^>]*>', 'IgnoreCase') | ForEach-Object { $_.Value }
    $scored = foreach ($l in $links) {
      if ($l -notmatch 'rel\s*=\s*["''][^"'']*icon[^"'']*["'']') { continue }
      $m = [regex]::Match($l, 'href\s*=\s*["'']([^"'']+)["'']', 'IgnoreCase')
      if (-not $m.Success) { continue }
      $score = 1
      if ($l -match 'apple-touch-icon') { $score = 4 } elseif ($l -match '\.svg|image/svg') { $score = 3 } elseif ($l -match '\.png|image/png') { $score = 2 }
      if ($l -match 'sizes\s*=\s*["''](\d+)') { if ([int]$Matches[1] -ge 96) { $score += 1 } }
      [pscustomobject]@{ href = [Net.WebUtility]::HtmlDecode($m.Groups[1].Value); score = $score }
    }
    foreach ($s in @($scored | Sort-Object score -Descending)) {
      try { [void]$urls.Add((New-Object Uri ((New-Object Uri $pageUrl), $s.href)).AbsoluteUri) } catch { }
    }
  }
  try { [void]$urls.Add((New-Object Uri ((New-Object Uri $pageUrl), '/favicon.ico')).AbsoluteUri) } catch { }
  return $urls
}

function Find-Browser {
  foreach ($exe in 'chrome.exe', 'msedge.exe') {
    foreach ($hive in 'HKCU', 'HKLM') {
      $p = (Get-ItemProperty "${hive}:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\$exe" -ErrorAction SilentlyContinue).'(default)'
      if ($p) { $p = $p.Trim('"') }
      if ($p -and (Test-Path -LiteralPath $p)) { return $p }
    }
  }
  return $null
}

$tiles = @(([IO.File]::ReadAllText((Join-Path $Data 'tiles.json')) | ConvertFrom-Json).tiles | Where-Object { $_ })
if ($Id) { $tiles = @($tiles | Where-Object { $_.id -eq $Id }) }

foreach ($t in $tiles) {
  $page = if ($t.url) { $t.url } elseif ($t.publicUrl) { $t.publicUrl } else { $null }
  if (-not $page) { continue }
  if ($Id -and $Thumbs) { break }   # the editor's "Capture site" asks for the thumbnail only
  if (-not $Force -and (Test-Has $t.id)) { continue }
  foreach ($u in (Find-IconUrls $page)) {
    $b = Get-Bytes $u
    $ext = Get-Ext $b
    if ($ext -and $b.Length -gt 100) {
      Remove-Base $t.id
      [IO.File]::WriteAllBytes((Join-Path $iconDir ($t.id + $ext)), $b)
      Write-Log "Icon for $($t.id) from $u"
      break
    }
  }
}

if ($Thumbs) {
  $browser = Find-Browser
  if (-not $browser) { Write-Log 'No Chrome or Edge found: no thumbnails'; exit 0 }
  $profile = Join-Path $env:TEMP ('applauncher-shots-' + [guid]::NewGuid().ToString('n'))
  try {
    foreach ($t in $tiles) {
      $page = if ($t.url) { $t.url } elseif ($t.publicUrl) { $t.publicUrl } else { $null }
      if (-not $page) { continue }
      if (-not $Force -and (Test-Has "$($t.id).thumb")) { continue }
      $out = Join-Path $iconDir "$($t.id).thumb.png"
      $tmp = Join-Path $env:TEMP "applauncher-$($t.id).png"
      $a = @('--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check', '--mute-audio',
             "--user-data-dir=`"$profile`"", '--window-size=1280,900', '--virtual-time-budget=6000', "--screenshot=`"$tmp`"", "`"$page`"")
      $p = Start-Process -FilePath $browser -ArgumentList $a -PassThru -WindowStyle Hidden
      if (-not $p.WaitForExit(30000)) { try { $p.Kill() } catch { } }
      if ((Test-Path -LiteralPath $tmp) -and (Get-Item -LiteralPath $tmp).Length -gt 4000) {
        Remove-Base "$($t.id).thumb"
        Move-Item -LiteralPath $tmp -Destination $out -Force
        Write-Log "Thumbnail for $($t.id) from $page"
      } else { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue; Write-Log "No thumbnail for $($t.id) ($page)" }
    }
  } finally { Remove-Item -LiteralPath $profile -Recurse -Force -ErrorAction SilentlyContinue }
}
