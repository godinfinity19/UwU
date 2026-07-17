# Watch app/ and push every saved file to the dev container within ~1s.
#   powershell -File scripts/dev-watch.ps1
# Ctrl+C to stop. Requires scripts/dev-up.ps1 to have run once.
#
# WHY a pusher instead of editing on the server: the source of truth stays here,
# in git. This only mirrors saves outward — nothing is ever authored on the VPS,
# so the dev box can't drift into a state that isn't committed.
#
# Next's dev server (WATCHPACK_POLLING=1) notices the changed file and hot-reloads
# the browser. Deleting a file is not mirrored — those are rare, and a stale file
# on the dev box is far cheaper than a script that can rm -rf over SSH.

$ErrorActionPreference = 'Stop'

$Repo = Split-Path -Parent $PSScriptRoot
$AppDir = Join-Path $Repo 'app'
$Key = Join-Path $env:USERPROFILE '.ssh\rf_deploy'
$Target = 'root@srv1818288.hstgr.cloud'
$RemoteApp = '/root/reels/app-dev'

if (-not (Test-Path $Key)) { throw "deploy key not found at $Key" }

# One shared SSH connection for every push — a fresh TCP+TLS handshake per file
# would cost more than the edit itself.
$CtlPath = Join-Path $env:TEMP ('rf-dev-ctl-' + [guid]::NewGuid().ToString('N').Substring(0, 6))
$sshOpts = @('-i', $Key, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ControlMaster=auto', '-o', "ControlPath=$CtlPath", '-o', 'ControlPersist=300')

Write-Host "==> watching $AppDir -> https://dev.uwumat9.com  (Ctrl+C to stop)" -ForegroundColor Cyan

$watcher = New-Object System.IO.FileSystemWatcher $AppDir, '*.*'
$watcher.IncludeSubdirectories = $true
$watcher.EnableRaisingEvents = $true

# Editors write a file several times per save; collapse the burst.
$lastPush = @{}

function Push-One([string]$FullPath) {
  $rel = $FullPath.Substring($AppDir.Length).TrimStart('\', '/')
  if ($rel -match '^(node_modules|\.next)[\\/]' -or $rel -match '\.(tsbuildinfo|swp|tmp)$' -or $rel -match '~$') { return }
  if ($rel -like '.env.local*') { return }  # secrets never leave this machine

  $now = Get-Date
  if ($lastPush.ContainsKey($rel) -and ($now - $lastPush[$rel]).TotalMilliseconds -lt 300) { return }
  $lastPush[$rel] = $now

  $remoteRel = $rel -replace '\\', '/'
  $remoteDir = Split-Path $remoteRel -Parent
  $mkdir = if ($remoteDir) { "mkdir -p '$RemoteApp/$($remoteDir -replace '\\', '/')'" } else { 'true' }
  & ssh @sshOpts $Target $mkdir 2>$null
  & scp @sshOpts $FullPath "${Target}:$RemoteApp/$remoteRel" 2>$null
  $stamp = (Get-Date).ToString('HH:mm:ss')
  if ($LASTEXITCODE -eq 0) { Write-Host "  [$stamp] -> $remoteRel" -ForegroundColor DarkGray }
  else { Write-Host "  [$stamp] FAILED $remoteRel" -ForegroundColor Red }
}

try {
  while ($true) {
    $r = $watcher.WaitForChanged([System.IO.WatcherChangeTypes]::Changed -bor [System.IO.WatcherChangeTypes]::Created -bor [System.IO.WatcherChangeTypes]::Renamed, 1000)
    if ($r.TimedOut) { continue }
    $full = Join-Path $AppDir $r.Name
    if (Test-Path $full -PathType Leaf) { Push-One $full }
  }
}
finally {
  $watcher.EnableRaisingEvents = $false
  $watcher.Dispose()
  & ssh @sshOpts -O exit $Target 2>$null
}
