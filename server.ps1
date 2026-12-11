#requires -Version 5.1
<#
  AppLauncher local server  ->  http://localhost:<config.port>/   (bound to 127.0.0.1 only)

  GET  /                       the launcher page (www\)
  GET  /icons/<file>           tile icons and thumbnails from your data folder
  GET  /api/ping               { ok, version }
  GET  /api/data               config, sections, tiles, layout and the icon file of each tile
  GET  /api/docker             { available, states: { container: running|exited|... } }
  GET  /api/github[?refresh=1] repos of the GitHub section's user (cached 6 hours)
  POST /api/launch             { id, action?: main|url|public|folder|code|repo|script, up? }
                               runs only what tiles.json says for that id, never a path sent by the page
  POST /api/docker/start       { id }   docker start <the tile's container>. Nothing else: no compose, no recreate
  POST /api/layout             { sections: [ids], order: { section: [tile ids] }, sizes: { tile: 1x1|2x1|1x2|2x2|3x2|4x2 },
                                 styles: { tile: { color: #rrggbb, label: text, layout: center|icon } } }
  POST /api/tile/save          { tile }  create or update one tile
  POST /api/tile/delete        { id }
  POST /api/section/save       { id?, name, kind?, user? }
  POST /api/section/delete     { id }    only an empty section
  POST /api/icon?id=<tile>&kind=icon|thumb|rest   raw image bytes (PNG, JPEG, WebP, GIF, ICO or SVG, 5 MB at most)
                               icon: the chip, thumb: the hover background, rest: the image at rest. id _billboard: the banner
  POST /api/icon/reset         { id }
  POST /api/icon/fetch         { id?, force? }  look up site icons in the background (fetch-icons.ps1)
  POST /api/settings           { appearance?, greetings?, openAtLogon? }   the look, the greetings, start at logon
  POST /api/open-data          open the data folder in Explorer
  POST /api/pick               { kind: file|folder }  native Windows picker
  Every POST needs "X-AppLauncher: 1" and a same-origin Origin, so other websites cannot trigger them.
#>
param([string]$Root = $PSScriptRoot)

# started from PowerShell 7, Windows PowerShell inherits its module path and may load PowerShell 7's modules by mistake
if ($env:PSModulePath -match '\\PowerShell\\7|\\Documents\\PowerShell\\') { $env:PSModulePath = (($env:PSModulePath -split ';') | Where-Object { $_ -and $_ -notmatch '\\PowerShell\\7|\\Documents\\PowerShell\\' }) -join ';' }

$ErrorActionPreference = 'Stop'
$Version = '0.2.5'
. (Join-Path $Root 'lib\paths.ps1')
$Data       = Initialize-LauncherData $Root
$cfgPath    = Join-Path $Data 'config.json'
$tilesPath  = Join-Path $Data 'tiles.json'
$layoutPath = Join-Path $Data 'layout.json'
$ghPath     = Join-Path $Data 'github.json'
$iconDir    = Join-Path $Data 'icons'
$logFile    = Join-Path $Data 'logs\server.log'
$www        = Join-Path $Root 'www'
$utf8       = New-Object System.Text.UTF8Encoding $false
$cfg        = [IO.File]::ReadAllText($cfgPath) | ConvertFrom-Json
$port       = [int]$cfg.port
if (-not $port) { $port = 8791 }

function Write-Log([string]$msg) {
  try {
    if ((Test-Path $logFile) -and (Get-Item $logFile).Length -gt 1MB) { Move-Item $logFile "$logFile.1" -Force }
    [IO.File]::AppendAllText($logFile, ('{0}  {1}{2}' -f (Get-Date).ToString('yyyy-MM-dd HH:mm:ss'), $msg, [Environment]::NewLine), $utf8)
  } catch { }
}

$mutex = New-Object System.Threading.Mutex($false, "Local\AppLauncherServer-$port")
if (-not $mutex.WaitOne(0)) { exit 0 }

# ---------------------------------------------------------------- daily backup (14 kept)
try {
  $today = Join-Path $Data ('backups\' + (Get-Date).ToString('yyyy-MM-dd'))
  if (-not (Test-Path $today)) {
    New-Item -ItemType Directory -Force $today | Out-Null
    foreach ($f in 'config.json', 'tiles.json', 'layout.json') { $p = Join-Path $Data $f; if (Test-Path $p) { Copy-Item -LiteralPath $p -Destination $today } }
    Get-ChildItem (Join-Path $Data 'backups') -Directory | Sort-Object Name -Descending | Select-Object -Skip 14 | Remove-Item -Recurse -Force
  }
} catch { Write-Log "Backup failed: $($_.Exception.Message)" }

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://127.0.0.1:$port/")
$listener.Prefixes.Add("http://localhost:$port/")
try { $listener.Start() } catch { Write-Log "Cannot listen on port ${port}: $($_.Exception.Message)"; exit 1 }
Write-Log "AppLauncher $Version listening on http://localhost:$port/ (pid $PID), data in $Data"

$mime = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'
           '.json' = 'application/json; charset=utf-8'; '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.webp' = 'image/webp'
           '.svg' = 'image/svg+xml'; '.ico' = 'image/x-icon'; '.gif' = 'image/gif'; '.webmanifest' = 'application/manifest+json; charset=utf-8' }
$allowedHosts   = @("127.0.0.1:$port", "localhost:$port")
$allowedOrigins = @("http://127.0.0.1:$port", "http://localhost:$port")
$sizes          = @('1x1', '2x1', '1x2', '2x2', '3x2', '4x2')
$imageKinds     = @{ icon = ''; thumb = '.thumb'; rest = '.rest' }   # icon chip, hover background, resting image
$idPattern      = '^[A-Za-z0-9_-]{1,64}$'
$iconExts       = @('.png', '.jpg', '.webp', '.ico', '.svg', '.gif')

# ---------------------------------------------------------------- http helpers
function Send($ctx, [int]$code, [byte[]]$body, [string]$type) {
  $r = $ctx.Response
  $r.StatusCode = $code
  $r.ContentType = $type
  $r.Headers['Cache-Control'] = 'no-cache'
  $r.Headers['X-Content-Type-Options'] = 'nosniff'
  $r.ContentLength64 = $body.Length
  $r.OutputStream.Write($body, 0, $body.Length)
  $r.OutputStream.Close()
}
function Send-Json($ctx, [int]$code, [string]$json) { Send $ctx $code ($utf8.GetBytes($json)) 'application/json; charset=utf-8' }
function Send-Obj($ctx, [int]$code, $obj) { Send-Json $ctx $code (ConvertTo-Json -InputObject $obj -Depth 8 -Compress) }
function Send-Error($ctx, [int]$code, [string]$msg) { Send-Obj $ctx $code ([ordered]@{ error = $msg }) }
function Send-File($ctx, [string]$baseDir, [string]$rel) {
  $base = [IO.Path]::GetFullPath($baseDir).TrimEnd('\') + '\'
  $full = [IO.Path]::GetFullPath((Join-Path $baseDir $rel))
  if (-not $full.StartsWith($base, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $full -PathType Leaf)) { Send-Error $ctx 404 'Not found'; return }
  $type = $mime[[IO.Path]::GetExtension($full).ToLowerInvariant()]
  if (-not $type) { $type = 'application/octet-stream' }
  if ($type -eq 'image/svg+xml') { $ctx.Response.Headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'" }
  Send $ctx 200 ([IO.File]::ReadAllBytes($full)) $type
}
function Read-Bytes($req, [int64]$max) {
  $ms = New-Object IO.MemoryStream
  $buf = New-Object byte[] 65536
  while (($n = $req.InputStream.Read($buf, 0, $buf.Length)) -gt 0) { $ms.Write($buf, 0, $n); if ($ms.Length -gt $max) { return $null } }
  return $ms.ToArray()
}
function Read-Body($req) {
  $b = Read-Bytes $req 1MB
  if ($null -eq $b) { return $null }
  $t = $utf8.GetString($b)
  if (-not $t) { return [pscustomobject]@{} }
  try { return ($t | ConvertFrom-Json) } catch { return $null }
}

# ---------------------------------------------------------------- data helpers
function Write-JsonFile([string]$path, $obj) {
  $tmp = "$path.tmp"
  [IO.File]::WriteAllText($tmp, (ConvertTo-Json -InputObject $obj -Depth 8), $utf8)
  Move-Item -LiteralPath $tmp -Destination $path -Force
}
function Get-Tiles {
  $j = [IO.File]::ReadAllText($tilesPath) | ConvertFrom-Json
  return [pscustomobject]@{ sections = @($j.sections | Where-Object { $_ }); tiles = @($j.tiles | Where-Object { $_ }) }
}
function Save-Tiles($t) { Write-JsonFile $tilesPath ([ordered]@{ sections = @($t.sections); tiles = @($t.tiles) }) }
function Get-Layout {
  if (Test-Path $layoutPath) { try { return ([IO.File]::ReadAllText($layoutPath) | ConvertFrom-Json) } catch { Write-Log "layout.json unreadable: $($_.Exception.Message)" } }
  return [pscustomobject]@{ sections = @(); order = [pscustomobject]@{}; sizes = [pscustomobject]@{}; styles = [pscustomobject]@{} }
}
function Find-Tile($t, [string]$id) { return ($t.tiles | Where-Object { $_.id -eq $id } | Select-Object -First 1) }
function Get-Prop($o, [string]$name) { if ($null -eq $o) { return $null }; $p = $o.PSObject.Properties[$name]; if ($p) { return $p.Value }; return $null }
function Get-IconMap {
  $map = [ordered]@{}
  foreach ($f in @(Get-ChildItem -LiteralPath $iconDir -File -ErrorAction SilentlyContinue)) {
    if ($iconExts -contains $f.Extension.ToLowerInvariant()) { $map[$f.BaseName] = $f.Name + '?v=' + $f.LastWriteTimeUtc.Ticks }
  }
  return $map
}
function Test-WebUrl([string]$u) { return ($u -and $u -match '^https?://[^\s"<>]+$') }

# Runs an executable and returns its output, or $null when it fails or takes longer than $ms.
function Invoke-Quiet([string]$exe, [string]$arguments, [int]$ms) {
  try {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $exe; $psi.Arguments = $arguments
    $psi.UseShellExecute = $false; $psi.CreateNoWindow = $true
    $psi.RedirectStandardOutput = $true; $psi.RedirectStandardError = $true
    $psi.StandardOutputEncoding = $utf8
    $p = [System.Diagnostics.Process]::Start($psi)
    $out = $p.StandardOutput.ReadToEndAsync()
    if (-not $p.WaitForExit($ms)) { try { $p.Kill() } catch { }; return $null }
    if ($p.ExitCode -ne 0) { return $null }
    return $out.Result
  } catch { return $null }
}
function Find-Exe([string]$name) { $c = Get-Command $name -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1; if ($c) { return $c.Source }; return $null }

# ---------------------------------------------------------------- launching
function Start-Script([string]$path, [string]$arguments) {
  if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "File not found: $path" }
  $dir = Split-Path -Parent $path
  $ext = [IO.Path]::GetExtension($path).ToLowerInvariant()
  if ($ext -eq '.ps1') {
    $a = '-NoProfile -ExecutionPolicy Bypass -File "' + $path + '"'
    if ($arguments) { $a += ' ' + $arguments }
    Start-Process -FilePath 'powershell.exe' -ArgumentList $a -WorkingDirectory $dir
  }
  elseif ($arguments) { Start-Process -FilePath $path -ArgumentList $arguments -WorkingDirectory $dir }
  else { Start-Process -FilePath $path -WorkingDirectory $dir }
}
function Open-Url([string]$u) { if (-not (Test-WebUrl $u)) { throw "Not a web address: $u" }; Start-Process $u }
function Open-Folder([string]$f) {
  if (-not $f -or -not (Test-Path -LiteralPath $f -PathType Container)) { throw "Folder not found: $f" }
  Start-Process -FilePath 'explorer.exe' -ArgumentList ('"' + $f + '"')
}
function Open-InCode([string]$f) {
  if (-not $f -or -not (Test-Path -LiteralPath $f)) { throw "Folder not found: $f" }
  $code = Find-Exe 'code.cmd'
  if (-not $code) { throw 'VS Code (code) is not on PATH' }
  Start-Process -FilePath $code -ArgumentList ('"' + $f + '"') -WindowStyle Hidden
}

# What a click does: the page passes `up` (does the tile's address answer right now?)
function Invoke-Launch($tile, [string]$action, [bool]$up) {
  $url = Get-Prop $tile 'url'; $script = Get-Prop $tile 'script'; $folder = Get-Prop $tile 'folder'
  $repo = Get-Prop $tile 'repo'; $public = Get-Prop $tile 'publicUrl'; $container = Get-Prop $tile 'container'
  switch ($action) {
    'url'    { Open-Url $url; return @{ opened = $url } }
    'public' { Open-Url $public; return @{ opened = $public } }
    'folder' { Open-Folder $folder; return @{ opened = $folder } }
    'code'   { Open-InCode $folder; return @{ opened = $folder } }
    'repo'   { if ($repo -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') { throw 'No GitHub repo on this tile' }; Open-Url "https://github.com/$repo"; return @{ opened = $repo } }
    'script' { Start-Script $script (Get-Prop $tile 'args'); return @{ started = $true } }
  }
  # main action
  if ($url -and $up) { Open-Url $url; return @{ opened = $url } }
  if ($script) {
    Start-Script $script (Get-Prop $tile 'args')
    if ($url) { return @{ started = $true; waitFor = $url } }
    return @{ started = $true }
  }
  if ($url -and $container) {
    $state = (Get-DockerStates).states[$container]
    if ($state -and $state -ne 'running') { return @{ needsStart = $container; state = $state } }
  }
  if ($url) { Open-Url $url; return @{ opened = $url } }
  if ($public) { Open-Url $public; return @{ opened = $public } }
  if ($folder) { Open-Folder $folder; return @{ opened = $folder } }
  if ($repo) { Open-Url "https://github.com/$repo"; return @{ opened = $repo } }
  throw 'This tile has nothing to open yet. Edit it and add a link, a script or a folder.'
}

# ---------------------------------------------------------------- docker
function Get-DockerStates {
  $docker = Find-Exe 'docker.exe'
  if (-not $docker) { return @{ available = $false; states = @{} } }
  $out = Invoke-Quiet $docker 'ps -a --format "{{.Names}}|{{.State}}"' 5000
  if ($null -eq $out) { return @{ available = $false; states = @{} } }
  $states = @{}
  foreach ($line in ($out -split "`r?`n")) { $p = $line.Split('|'); if ($p.Count -eq 2 -and $p[0]) { $states[$p[0]] = $p[1] } }
  return @{ available = $true; states = $states }
}

# ---------------------------------------------------------------- github
function Get-GitHubRepos([string]$user, [bool]$refresh) {
  if ($user -notmatch '^[A-Za-z0-9-]{1,39}$') { throw 'Set a GitHub user name on the GitHub section' }
  if (-not $refresh -and (Test-Path $ghPath)) {
    try {
      $c = [IO.File]::ReadAllText($ghPath) | ConvertFrom-Json
      if ($c.user -eq $user -and ([datetime]::UtcNow - [datetime]::Parse($c.fetchedAt).ToUniversalTime()).TotalHours -lt 6) { return $c }
    } catch { }
  }
  $repos = $null
  $gh = Find-Exe 'gh.exe'
  if ($gh) {
    # gh, when signed in as this user, also lists private repos
    $out = Invoke-Quiet $gh "repo list $user --limit 200 --json name,description,url,isPrivate,isFork,isArchived,primaryLanguage,pushedAt,stargazerCount,homepageUrl" 20000
    if ($out) {
      # Windows PowerShell's ConvertFrom-Json hands a JSON array down the pipe as ONE object: loop over it instead
      $list = $out | ConvertFrom-Json
      $repos = @(foreach ($x in $list) {
        [ordered]@{ name = $x.name; description = $x.description; url = $x.url; private = [bool]$x.isPrivate; fork = [bool]$x.isFork
                    archived = [bool]$x.isArchived; language = $(if ($x.primaryLanguage) { $x.primaryLanguage.name } else { $null })
                    pushedAt = $x.pushedAt; stars = $x.stargazerCount; homepage = $x.homepageUrl } })
    }
  }
  if ($null -eq $repos) {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $r = Invoke-RestMethod -Uri "https://api.github.com/users/$user/repos?per_page=100&sort=pushed" -Headers @{ 'User-Agent' = 'AppLauncher' } -TimeoutSec 20
    $repos = @(foreach ($x in $r) {
      [ordered]@{ name = $x.name; description = $x.description; url = $x.html_url; private = [bool]$x.private; fork = [bool]$x.fork
                  archived = [bool]$x.archived; language = $x.language; pushedAt = $x.pushed_at; stars = $x.stargazers_count; homepage = $x.homepage } })
  }
  $c = [ordered]@{ user = $user; fetchedAt = [datetime]::UtcNow.ToString('o'); repos = @($repos | Sort-Object { $_.pushedAt } -Descending) }
  Write-JsonFile $ghPath $c
  return ([IO.File]::ReadAllText($ghPath) | ConvertFrom-Json)
}

# ---------------------------------------------------------------- tiles and sections
$tileFields = @('name', 'desc', 'section', 'size', 'url', 'publicUrl', 'script', 'args', 'container', 'folder', 'repo', 'icon')
function New-Id([string]$name, $existing) {
  $base = ($name.ToLowerInvariant() -replace '[^a-z0-9]+', '-').Trim('-')
  if (-not $base) { $base = 'tile' }
  if ($base.Length -gt 40) { $base = $base.Substring(0, 40) }
  $id = $base; $n = 2
  while ($existing -contains $id) { $id = "$base-$n"; $n++ }
  return $id
}
function Save-Tile($body) {
  $t = Get-Tiles
  $in = $body.tile
  if (-not $in) { throw 'No tile sent' }
  $name = ([string](Get-Prop $in 'name')).Trim()
  if (-not $name) { throw 'Give the tile a name' }
  $section = [string](Get-Prop $in 'section')
  if (-not ($t.sections | Where-Object { $_.id -eq $section -and $_.kind -ne 'github' })) { throw 'Choose a section' }
  foreach ($k in 'url', 'publicUrl') { $v = [string](Get-Prop $in $k); if ($v -and -not (Test-WebUrl $v)) { throw "Not a web address: $v" } }
  $script = [string](Get-Prop $in 'script')
  if ($script -and -not [IO.Path]::IsPathRooted($script)) { throw 'The script must be a full path, like C:\Tools\start.bat' }
  $repo = [string](Get-Prop $in 'repo')
  if ($repo -and $repo -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') { throw 'Write the repo as owner/name' }
  $size = [string](Get-Prop $in 'size'); if ($sizes -notcontains $size) { $size = '1x1' }
  $id = [string](Get-Prop $in 'id')
  $tile = if ($id) { Find-Tile $t $id } else { $null }
  if (-not $tile) {
    $id = New-Id $name @($t.tiles | ForEach-Object { $_.id })
    $tile = [pscustomobject]@{ id = $id }
    $t.tiles = @($t.tiles) + $tile
  }
  foreach ($k in $tileFields) {
    $v = Get-Prop $in $k
    if ($k -eq 'size') { $v = $size }
    if ($k -eq 'name') { $v = $name }
    if ($v -is [string]) { $v = $v.Trim() }
    if ($null -eq $v -or $v -eq '') { $tile.PSObject.Properties.Remove($k) }
    else { $tile | Add-Member -NotePropertyName $k -NotePropertyValue $v -Force }
  }
  Save-Tiles $t
  return $tile
}
function Save-Section($body) {
  $t = Get-Tiles
  $name = ([string]$body.name).Trim()
  if (-not $name) { throw 'Give the section a name' }
  $id = [string]$body.id
  $s = if ($id) { $t.sections | Where-Object { $_.id -eq $id } | Select-Object -First 1 } else { $null }
  if (-not $s) {
    $kind = if ($body.kind -eq 'github') { 'github' } else { 'tiles' }
    $s = [pscustomobject]@{ id = (New-Id $name @($t.sections | ForEach-Object { $_.id })); name = $name; kind = $kind }
    $t.sections = @($t.sections) + $s
  }
  $s | Add-Member -NotePropertyName name -NotePropertyValue $name -Force
  if ($s.kind -eq 'github') {
    $u = ([string]$body.user).Trim()
    if ($u -and $u -notmatch '^[A-Za-z0-9-]{1,39}$') { throw 'Not a GitHub user name' }
    if ($u) { $s | Add-Member -NotePropertyName user -NotePropertyValue $u -Force }
    foreach ($k in 'showForks', 'showArchived') { if ($null -ne (Get-Prop $body $k)) { $s | Add-Member -NotePropertyName $k -NotePropertyValue ([bool](Get-Prop $body $k)) -Force } }
  }
  Save-Tiles $t
  return $s
}

# ---------------------------------------------------------------- icons
function Get-ImageExt([byte[]]$b) {
  if ($b.Length -lt 12) { return $null }
  if ($b[0] -eq 0x89 -and $b[1] -eq 0x50 -and $b[2] -eq 0x4E -and $b[3] -eq 0x47) { return '.png' }
  if ($b[0] -eq 0xFF -and $b[1] -eq 0xD8) { return '.jpg' }
  if ($b[0] -eq 0x52 -and $b[1] -eq 0x49 -and $b[8] -eq 0x57 -and $b[9] -eq 0x45) { return '.webp' }
  if ($b[0] -eq 0x47 -and $b[1] -eq 0x49 -and $b[2] -eq 0x46) { return '.gif' }
  if ($b[0] -eq 0 -and $b[1] -eq 0 -and $b[2] -eq 1 -and $b[3] -eq 0) { return '.ico' }
  $head = $utf8.GetString($b, 0, [Math]::Min($b.Length, 512))
  if ($head -match '<svg[\s>]') { return '.svg' }
  return $null
}
function Remove-Icon([string]$id) { foreach ($e in $iconExts) { $p = Join-Path $iconDir ($id + $e); if (Test-Path -LiteralPath $p) { Remove-Item -LiteralPath $p -Force } } }

# ---------------------------------------------------------------- settings
# The look of the page. Every value is checked against a list or a range, so config.json never holds anything else.
$appearanceSpec = [ordered]@{
  theme = @('system', 'light', 'dark'); hover = @('zoom', 'fade', 'off'); glass = @('frosted', 'plain')
  billboard = @('random', 'hover', 'custom', 'off'); density = @('compact', 'cozy', 'roomy'); layout = @('boxed', 'full')
  radius = @(0, 24); gap = @(4, 28); iconSize = @(24, 72); bbHeight = @(30, 90); bbOpacity = @(10, 100); bbBlur = @(0, 40)
  showDesc = 'bool'; showDots = 'bool'; showGreeting = 'bool'; showChips = 'bool'
}
function ConvertTo-Appearance($in) {
  $out = [ordered]@{}
  foreach ($k in $appearanceSpec.Keys) {
    $v = Get-Prop $in $k
    if ($null -eq $v) { continue }
    $spec = $appearanceSpec[$k]
    if ($spec -eq 'bool') { $out[$k] = [bool]$v }
    elseif ($spec[0] -is [int]) { $n = 0; if ([double]::TryParse([string]$v, [ref]$n)) { $out[$k] = [int][Math]::Max($spec[0], [Math]::Min($spec[1], $n)) } }
    elseif ($spec -contains [string]$v) { $out[$k] = [string]$v }
  }
  return $out
}
$startupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'AppLauncher.lnk'
function Set-Startup([bool]$on) {
  if ($on) { . (Join-Path $Root 'lib\shortcuts.ps1'); [void](New-LauncherShortcut $Root $startupLnk 'open-launcher.ps1' 'Starts AppLauncher at logon') }
  else { Remove-Item -LiteralPath $startupLnk -Force -ErrorAction SilentlyContinue }
}

# ---------------------------------------------------------------- native picker
function Show-Picker([string]$kind) {
  Add-Type -AssemblyName System.Windows.Forms
  $owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; WindowState = 'Minimized' }
  try {
    if ($kind -eq 'folder') {
      $d = New-Object System.Windows.Forms.FolderBrowserDialog
      if ($d.ShowDialog($owner) -eq 'OK') { return $d.SelectedPath }
    } else {
      $d = New-Object System.Windows.Forms.OpenFileDialog
      $d.Filter = 'Programs and scripts|*.exe;*.bat;*.cmd;*.ps1;*.vbs;*.lnk|All files|*.*'
      if ($d.ShowDialog($owner) -eq 'OK') { return $d.FileName }
    }
  } finally { $owner.Dispose() }
  return $null
}

# ---------------------------------------------------------------- request loop
while ($listener.IsListening) {
  try { $ctx = $listener.GetContext() } catch { break }
  $req = $ctx.Request
  try {
    if ($allowedHosts -notcontains $req.Headers['Host']) { Send-Error $ctx 403 'Wrong host'; continue }
    $path = $req.Url.AbsolutePath
    $method = $req.HttpMethod

    if ($method -eq 'POST') {
      if ($req.Headers['X-AppLauncher'] -ne '1') { Send-Error $ctx 403 'Missing X-AppLauncher header'; continue }
      $origin = $req.Headers['Origin']
      if ($origin -and ($allowedOrigins -notcontains $origin)) { Send-Error $ctx 403 'Cross-origin request refused'; continue }
    }

    if ($method -eq 'GET') {
      if ($path -eq '/') { Send-File $ctx $www 'index.html'; continue }
      if ($path -like '/icons/*') { Send-File $ctx $iconDir ([Uri]::UnescapeDataString($path.Substring(7))); continue }
      if ($path -eq '/api/ping') { Send-Obj $ctx 200 ([ordered]@{ ok = $true; version = $Version }); continue }
      if ($path -eq '/api/data') {
        $t = Get-Tiles
        $c = [IO.File]::ReadAllText($cfgPath) | ConvertFrom-Json
        $about = $null; try { $about = [IO.File]::ReadAllText((Join-Path $www 'brand\about.json')) | ConvertFrom-Json } catch { }
        Send-Obj $ctx 200 ([ordered]@{ version = $Version; config = $c; sections = @($t.sections); tiles = @($t.tiles); layout = (Get-Layout); icons = (Get-IconMap)
                                       startup = (Test-Path -LiteralPath $startupLnk); about = $about })
        continue
      }
      if ($path -eq '/api/docker') { Send-Obj $ctx 200 (Get-DockerStates); continue }
      if ($path -eq '/api/github') {
        $t = Get-Tiles
        $s = $t.sections | Where-Object { $_.kind -eq 'github' } | Select-Object -First 1
        if (-not $s) { Send-Obj $ctx 200 ([ordered]@{ repos = @() }); continue }
        Send-Obj $ctx 200 (Get-GitHubRepos ([string]$s.user) ($req.QueryString['refresh'] -eq '1'))
        continue
      }
      Send-File $ctx $www ([Uri]::UnescapeDataString($path.TrimStart('/')))
      continue
    }

    if ($method -ne 'POST') { Send-Error $ctx 405 'Method not allowed'; continue }

    if ($path -eq '/api/icon') {
      $id = [string]$req.QueryString['id']
      if ($id -notmatch $idPattern) { Send-Error $ctx 400 'Bad tile id'; continue }
      $kind = [string]$req.QueryString['kind']; if (-not $kind) { $kind = 'icon' }
      if (-not $imageKinds.ContainsKey($kind)) { Send-Error $ctx 400 'Unknown image kind'; continue }
      $id += $imageKinds[$kind]
      $bytes = Read-Bytes $req 5MB
      if ($null -eq $bytes) { Send-Error $ctx 413 'Image is larger than 5 MB'; continue }
      $ext = Get-ImageExt $bytes
      if (-not $ext) { Send-Error $ctx 400 'Only PNG, JPEG, WebP, GIF, ICO or SVG images'; continue }
      Remove-Icon $id
      [IO.File]::WriteAllBytes((Join-Path $iconDir ($id + $ext)), $bytes)
      Send-Obj $ctx 200 ([ordered]@{ ok = $true; icons = (Get-IconMap) })
      continue
    }

    $body = Read-Body $req
    if ($null -eq $body) { Send-Error $ctx 400 'Bad JSON'; continue }

    switch ($path) {
      '/api/launch' {
        $id = [string]$body.id
        $tile = $null
        if ($id -like 'gh-*') {
          $repoName = $id.Substring(3)
          $s = (Get-Tiles).sections | Where-Object { $_.kind -eq 'github' } | Select-Object -First 1
          $r = if ($s) { (Get-GitHubRepos ([string]$s.user) $false).repos | Where-Object { $_.name -eq $repoName } | Select-Object -First 1 } else { $null }
          if (-not $r) { Send-Error $ctx 404 'Unknown repo'; break }
          $tile = [pscustomobject]@{ id = $id; url = $r.url; publicUrl = $r.homepage }
        } else { $tile = Find-Tile (Get-Tiles) $id }
        if (-not $tile) { Send-Error $ctx 404 'Unknown tile'; break }
        $action = if ($body.action) { [string]$body.action } else { 'main' }
        $res = Invoke-Launch $tile $action ([bool]$body.up)
        Write-Log "Launch $id ($action)"
        Send-Obj $ctx 200 $res
      }
      '/api/docker/start' {
        $tile = Find-Tile (Get-Tiles) ([string]$body.id)
        $name = Get-Prop $tile 'container'
        if (-not $name) { Send-Error $ctx 404 'This tile has no container'; break }
        $docker = Find-Exe 'docker.exe'
        if (-not $docker) { Send-Error $ctx 500 'Docker is not installed or not on PATH'; break }
        $out = Invoke-Quiet $docker ('start "' + $name + '"') 60000
        if ($null -eq $out) { Send-Error $ctx 500 "Docker could not start $name"; break }
        Write-Log "docker start $name"
        Send-Obj $ctx 200 ([ordered]@{ started = $name })
      }
      '/api/layout' {
        $t = Get-Tiles
        $known = @($t.sections | ForEach-Object { $_.id })
        $lay = [ordered]@{ sections = @(@($body.sections) | Where-Object { $known -contains $_ }); order = [ordered]@{}; sizes = [ordered]@{}; styles = [ordered]@{} }
        if ($body.order) { foreach ($p in $body.order.PSObject.Properties) { if ($known -contains $p.Name) { $lay.order[$p.Name] = @(@($p.Value) | Where-Object { $_ -match $idPattern }) } } }
        if ($body.sizes) { foreach ($p in $body.sizes.PSObject.Properties) { if ($p.Name -match $idPattern -and $sizes -contains $p.Value) { $lay.sizes[$p.Name] = $p.Value } } }
        # per-tile look: a colour for the tile at rest (#rrggbb), nothing else is kept
        if ($body.styles) {
          foreach ($p in $body.styles.PSObject.Properties) {
            if ($p.Name -notmatch $idPattern) { continue }
            $s = [ordered]@{}
            $c = [string](Get-Prop $p.Value 'color'); if ($c -match '^#[0-9a-fA-F]{6}$') { $s.color = $c }
            $l = ([string](Get-Prop $p.Value 'label')).Trim(); if ($l) { $s.label = if ($l.Length -gt 60) { $l.Substring(0, 60) } else { $l } }
            $y = [string](Get-Prop $p.Value 'layout'); if (@('center', 'icon') -contains $y) { $s.layout = $y }
            if ($s.Count) { $lay.styles[$p.Name] = $s }
          }
        }
        Write-JsonFile $layoutPath $lay
        Send-Obj $ctx 200 ([ordered]@{ ok = $true })
      }
      '/api/tile/save' { $tile = Save-Tile $body; Write-Log "Saved tile $($tile.id)"; Send-Obj $ctx 200 ([ordered]@{ tile = $tile }) }
      '/api/tile/delete' {
        $t = Get-Tiles
        $id = [string]$body.id
        $t.tiles = @($t.tiles | Where-Object { $_.id -ne $id })
        Save-Tiles $t
        if ($id -match $idPattern) { foreach ($k in $imageKinds.Values) { Remove-Icon ($id + $k) } }
        Write-Log "Deleted tile $id"
        Send-Obj $ctx 200 ([ordered]@{ ok = $true })
      }
      '/api/section/save' { $s = Save-Section $body; Send-Obj $ctx 200 ([ordered]@{ section = $s }) }
      '/api/section/delete' {
        $t = Get-Tiles
        $id = [string]$body.id
        if ($t.tiles | Where-Object { $_.section -eq $id }) { Send-Error $ctx 400 'Move or delete the tiles in this section first'; break }
        $t.sections = @($t.sections | Where-Object { $_.id -ne $id })
        Save-Tiles $t
        Send-Obj $ctx 200 ([ordered]@{ ok = $true })
      }
      '/api/icon/reset' { $id = [string]$body.id; $kind = [string]$body.kind; if (-not $kind) { $kind = 'icon' }; if ($id -match $idPattern -and $imageKinds.ContainsKey($kind)) { Remove-Icon ($id + $imageKinds[$kind]) }; Send-Obj $ctx 200 ([ordered]@{ ok = $true; icons = (Get-IconMap) }) }
      '/api/icon/fetch' {
        $a = '-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $Root 'fetch-icons.ps1') + '"'
        if ($body.id -and [string]$body.id -match $idPattern) { $a += ' -Id ' + $body.id }
        if ($body.force) { $a += ' -Force' }
        if ($body.thumbs) { $a += ' -Thumbs' }
        Start-Process -FilePath 'powershell.exe' -ArgumentList $a -WindowStyle Hidden
        Send-Obj $ctx 200 ([ordered]@{ started = $true })
      }
      '/api/settings' {
        $c = [IO.File]::ReadAllText($cfgPath) | ConvertFrom-Json
        if ($null -ne (Get-Prop $body 'greetings')) {
          $g = @(@($body.greetings) | ForEach-Object { ([string]$_).Trim() } | Where-Object { $_ } | ForEach-Object { if ($_.Length -gt 140) { $_.Substring(0, 140) } else { $_ } } | Select-Object -First 200)
          $c | Add-Member -NotePropertyName greetings -NotePropertyValue $g -Force
        }
        if ($null -ne (Get-Prop $body 'appearance')) { $c | Add-Member -NotePropertyName appearance -NotePropertyValue (ConvertTo-Appearance $body.appearance) -Force }
        if ($null -ne (Get-Prop $body 'openAtLogon')) {
          $on = [bool]$body.openAtLogon
          $c | Add-Member -NotePropertyName openAtLogon -NotePropertyValue $on -Force
          Set-Startup $on
        }
        Write-JsonFile $cfgPath $c
        Send-Obj $ctx 200 ([ordered]@{ config = $c; startup = (Test-Path -LiteralPath $startupLnk) })
      }
      '/api/open-data' { Open-Folder $Data; Send-Obj $ctx 200 ([ordered]@{ ok = $true }) }
      '/api/pick' { Send-Obj $ctx 200 ([ordered]@{ path = (Show-Picker ([string]$body.kind)) }) }
      default { Send-Error $ctx 404 'Not found' }
    }
  }
  catch {
    Write-Log "Error on $($req.HttpMethod) $($req.Url.AbsolutePath): $($_.Exception.Message)"
    try { Send-Error $ctx 400 $_.Exception.Message } catch { }
  }
}
