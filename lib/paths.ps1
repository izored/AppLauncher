# Where AppLauncher keeps your data, apart from the program:
#   config.json    your settings (port, window size, GitHub user)
#   tiles.json     your sections and tiles: names, links, scripts, folders
#   layout.json    the order and size of every tile, written when you drag or resize
#   icons\         tile icons and thumbnails, one file per tile id
#   backups\       a daily copy of the three JSON files
#   logs\          what the server did
#
# The program folder holds nothing personal, so it can be a public git clone.
# The data folder is chosen in this order:
#   1. APPLAUNCHER_DATA   an environment variable naming the data folder
#   2. data-path.txt      a file next to server.ps1 whose first line is the data folder
#                         (ignored by git, so your path never reaches the repo)
#   3. portable.txt       an empty file next to server.ps1 keeps the data in the program folder
#   4. %LOCALAPPDATA%\AppLauncher

function Get-LauncherDataRoot([string]$AppRoot) {
  if ($env:APPLAUNCHER_DATA) { return [IO.Path]::GetFullPath($env:APPLAUNCHER_DATA).TrimEnd('\') }
  $pointer = Join-Path $AppRoot 'data-path.txt'
  if (Test-Path -LiteralPath $pointer) {
    $line = @([IO.File]::ReadAllLines($pointer) | Where-Object { $_.Trim() -and -not $_.Trim().StartsWith('#') } | Select-Object -First 1)
    if ($line.Count) { return [IO.Path]::GetFullPath([Environment]::ExpandEnvironmentVariables($line[0].Trim())).TrimEnd('\') }
  }
  if (Test-Path -LiteralPath (Join-Path $AppRoot 'portable.txt')) { return [IO.Path]::GetFullPath($AppRoot).TrimEnd('\') }
  return (Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'AppLauncher')
}

# Returns the data folder, ready to use. On the first run it copies the example config and tiles.
function Initialize-LauncherData([string]$AppRoot) {
  $data = Get-LauncherDataRoot $AppRoot
  New-Item -ItemType Directory -Force -Path $data, (Join-Path $data 'icons'), (Join-Path $data 'logs'), (Join-Path $data 'backups') | Out-Null
  foreach ($pair in @(@('config.example.json', 'config.json'), @('tiles.example.json', 'tiles.json'))) {
    $dst = Join-Path $data $pair[1]
    if (-not (Test-Path -LiteralPath $dst)) { Copy-Item -LiteralPath (Join-Path $AppRoot $pair[0]) -Destination $dst }
  }
  return $data
}
