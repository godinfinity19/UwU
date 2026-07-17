# Start (or rebuild) the live-edit dashboard at https://dev.uwumat9.com.
#   powershell -File scripts/dev-up.ps1
#
# One-time prerequisite: a DNS A record `dev` -> 76.13.3.213, proxy OFF
# (grey cloud) so Traefik can complete the ACME challenge.
#
# After this, run scripts/dev-watch.ps1 and every file you save is on the site in
# about a second. Production (dashboard.uwumat9.com) is untouched by all of it.

$ErrorActionPreference = 'Stop'

$Repo = Split-Path -Parent $PSScriptRoot
$Key = Join-Path $env:USERPROFILE '.ssh\rf_deploy'
$Target = 'root@srv1818288.hstgr.cloud'
$Remote = '/root/reels'

if (-not (Test-Path $Key)) { throw "deploy key not found at $Key" }

Write-Host '==> shipping the dev source + compose file' -ForegroundColor Cyan
$Stage = Join-Path $env:TEMP ('rf-dev-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$null = New-Item -ItemType Directory -Force -Path $Stage
robocopy (Join-Path $Repo 'app') (Join-Path $Stage 'app') /E /XD node_modules .next /XF .env.local .env.*.local *.tsbuildinfo | Out-Null
if ($LASTEXITCODE -gt 7) { throw "robocopy failed ($LASTEXITCODE)" }
$Zip = Join-Path $Stage 'app-dev.zip'
Compress-Archive -Path (Join-Path $Stage 'app') -DestinationPath $Zip -Force

& scp -i $Key -o StrictHostKeyChecking=accept-new $Zip (Join-Path $Repo 'docker-compose.dev.yml') "${Target}:${Remote}/"
if ($LASTEXITCODE -ne 0) { throw 'scp failed' }

Write-Host '==> building + starting the dev container (first run ~2 min)' -ForegroundColor Cyan
# `app-dev` is the dev tree; the production `app/` dir is never touched.
$remoteCmd = @(
  "cd $Remote",
  'rm -rf app-dev && mkdir -p app-dev',
  'unzip -q -o app-dev.zip -d app-dev-tmp 2>/dev/null; true',
  'mv app-dev-tmp/app/* app-dev/ && mv app-dev-tmp/app/.[!.]* app-dev/ 2>/dev/null; true',
  'rm -rf app-dev-tmp',
  '[ -d app-dev/src ] || { echo "EXTRACT FAILED"; exit 1; }',
  "sed -i 's#context: ./app#context: ./app-dev#' docker-compose.dev.yml",
  "sed -i 's#- ./app:/app#- ./app-dev:/app#' docker-compose.dev.yml",
  'docker compose -f docker-compose.dev.yml up -d --build 2>&1 | tail -3',
  'sleep 8',
  # No --format here: Go template braces do not survive the trip through ssh.
  'docker ps --filter name=reels-factory-dev'
) -join '; '
& ssh -i $Key $Target $remoteCmd
if ($LASTEXITCODE -ne 0) { throw 'dev container failed to start' }

Remove-Item -Recurse -Force $Stage -ErrorAction SilentlyContinue
Write-Host '==> live at https://dev.uwumat9.com — now run: powershell -File scripts/dev-watch.ps1' -ForegroundColor Green
