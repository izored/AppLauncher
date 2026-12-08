#requires -Version 5.1
# Blocks a commit that would put personal data in this public repo.
#   -Staged   check what is staged (the pre-commit hook)     otherwise: every tracked file
# Turn the hook on once per clone:  git config core.hooksPath .githooks
#
# It refuses:
#   - your data files (config.json, tiles.json, layout.json, github.json, icons/, data-path.txt)
#   - full paths into a user folder or onto a second drive (C:\Users\<you>\..., D:\...)
#   - e-mail addresses (example.com and noreply addresses are fine)
#   www/brand/about.json is the credits, public on purpose: only the path rules apply to it
#   - anything matching a line of privacy-patterns.txt in YOUR data folder: one regular
#     expression per line, for your own names, domains and folders. That file stays on your
#     disk, so the words you want kept out of the repo are never in the repo either.
# A line that really needs one of these can end with the marker  privacy-ok
param([switch]$Staged, [string]$Root = (Split-Path -Parent $PSScriptRoot))
. (Join-Path $Root 'lib\paths.ps1')

$blockedFiles = '^(config|tiles|layout|github)\.json$|^icons/|^backups/|^logs/|(^|/)data-path\.txt$'
$rules = @(
  @{ name = 'user folder path'; re = '(?i)\b[A-Z]:\\Users\\(?!Public\\|<|%|you\\|YOU\\|name\\)[^\\\s"'']+' }
  @{ name = 'second drive path'; re = '\b[D-Z]:\\[^\s"''<>]+' }
  @{ name = 'e-mail address'; re = '(?i)\b[A-Z0-9._%+-]+@(?!example\.(com|org)\b|users\.noreply\.github\.com\b|noreply\b)[A-Z0-9.-]+\.[A-Z]{2,}\b' }
)
$patternFile = Join-Path (Get-LauncherDataRoot $Root) 'privacy-patterns.txt'
if (Test-Path -LiteralPath $patternFile) {
  foreach ($l in [IO.File]::ReadAllLines($patternFile)) { $l = $l.Trim(); if ($l -and -not $l.StartsWith('#')) { $rules += @{ name = 'your privacy-patterns.txt'; re = $l } } }
}

Push-Location $Root
try {
  $files = if ($Staged) { @(git diff --cached --name-only --diff-filter=ACMR) } else { @(git ls-files) }
  $bad = New-Object System.Collections.ArrayList
  foreach ($f in $files) {
    if (-not $f) { continue }
    if ($f -match $blockedFiles) { [void]$bad.Add("$f  (personal data file)"); continue }
    if ($f -match '\.(png|jpg|jpeg|webp|gif|ico|zip)$' -or $f -eq 'tools/check-privacy.ps1') { continue }
    $text = if ($Staged) { (git show ":$f") -join "`n" } else { [IO.File]::ReadAllText((Join-Path $Root $f)) }
    $n = 0
    foreach ($line in ($text -split "`n")) {
      $n++
      if ($line -match 'privacy-ok(\s*-->)?\s*$') { continue }   # a markdown line can hide the marker in a comment: <!-- privacy-ok -->
      foreach ($r in $rules) {
        # the credits file names the author and a feedback address on purpose: only the path rules apply to it
        if ($f -eq 'www/brand/about.json' -and $r.name -in @('your privacy-patterns.txt', 'e-mail address')) { continue }
        try { $m = [regex]::Match($line, $r.re) } catch { continue }
        if ($m.Success) { [void]$bad.Add(('{0}:{1}  {2}: {3}' -f $f, $n, $r.name, $m.Value)) }
      }
    }
  }
  if ($bad.Count) {
    Write-Host 'Privacy check failed. Nothing was committed. Remove these or mark the line privacy-ok:' -ForegroundColor Red
    $bad | ForEach-Object { Write-Host "  $_" }
    exit 1
  }
  Write-Host "Privacy check passed ($($files.Count) files)."
  exit 0
} finally { Pop-Location }
