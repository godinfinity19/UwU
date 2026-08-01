# One-command deploy of the dashboard (and optionally the unified n8n workflow)
# to the VPS. Run from anywhere:  pwsh scripts/deploy.ps1
#
# WHY this exists: the dashboard is a server app on a VPS behind Traefik, so
# "deploy" = ship the source, rebuild the image, recreate the container. Doing
# that by hand (zip -> File Manager -> unzip -> compose) is slow and error-prone;
# this does the whole thing over SSH in one step.
#
# It ships SOURCE ONLY — node_modules/.next are rebuilt inside Docker, and
# .env.local never leaves the machine (the server has its own /root/reels/.env).
#
# Requires: the ed25519 deploy key at ~/.ssh/rf_deploy (see the memory note).

param(
  # Skip reinstalling the n8n workflow (dashboard-only deploy).
  [switch]$SkipWorkflow,
  # Verify + build locally before shipping. On by default: never deploy red code.
  [switch]$NoVerify
)

$ErrorActionPreference = 'Stop'

$Repo = Split-Path -Parent $PSScriptRoot
$AppDir = Join-Path $Repo 'app'
$Key = Join-Path $env:USERPROFILE '.ssh\rf_deploy'
$Host_ = 'root@srv1818288.hstgr.cloud'
$Remote = '/root/reels'

if (-not (Test-Path $Key)) { throw "deploy key not found at $Key" }

# ---- 1. verify -------------------------------------------------------------
if (-not $NoVerify) {
  Write-Host '==> typecheck + lint + build' -ForegroundColor Cyan
  Set-Location $AppDir
  npm run typecheck; if ($LASTEXITCODE -ne 0) { throw 'typecheck failed — not deploying' }
  npm run lint;      if ($LASTEXITCODE -ne 0) { throw 'lint failed — not deploying' }
  npm run build;     if ($LASTEXITCODE -ne 0) { throw 'build failed — not deploying' }
  Set-Location $Repo
  # The build is green and the CSS can still be wrong. `check-bloom` reads the
  # EMITTED stylesheet, which is the only place a config-level scale collision
  # becomes visible — a persimmon shadow shipped four times while typecheck,
  # lint and build all passed.
  Write-Host '==> bloom + scale-collision gate' -ForegroundColor Cyan
  node (Join-Path $Repo 'scripts\check-bloom.mjs')
  if ($LASTEXITCODE -ne 0) { throw 'bloom gate failed — not deploying' }
}

# ---- 2. package source ------------------------------------------------------
Write-Host '==> packaging app/ (source only)' -ForegroundColor Cyan
$Stage = Join-Path $env:TEMP ('rf-deploy-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
$null = New-Item -ItemType Directory -Force -Path $Stage
robocopy $AppDir (Join-Path $Stage 'app') /E /XD node_modules .next /XF .env.local .env.*.local *.tsbuildinfo | Out-Null
if ($LASTEXITCODE -gt 7) { throw "robocopy failed ($LASTEXITCODE)" }
$Zip = Join-Path $Stage 'app.zip'
Compress-Archive -Path (Join-Path $Stage 'app') -DestinationPath $Zip -Force
Write-Host ("    {0:N1} MB" -f ((Get-Item $Zip).Length / 1MB))

# ---- 3. ship ----------------------------------------------------------------
Write-Host '==> uploading' -ForegroundColor Cyan
$toCopy = @($Zip, (Join-Path $PSScriptRoot 'remote-deploy.sh'))
if (-not $SkipWorkflow) {
  # getkey.mjs must ship too — remote-deploy.sh skips the workflow install without it.
  $toCopy += (Join-Path $Repo 'n8n\workflows\build-unified.mjs')
  $toCopy += (Join-Path $PSScriptRoot 'getkey.mjs')
}
& scp -i $Key -o StrictHostKeyChecking=accept-new @toCopy "${Host_}:${Remote}/"
if ($LASTEXITCODE -ne 0) { throw 'scp failed' }

# ---- 4. rebuild + install ---------------------------------------------------
Write-Host '==> rebuilding on the VPS (~1 min)' -ForegroundColor Cyan
$flag = if ($SkipWorkflow) { 'skip-workflow' } else { 'with-workflow' }
& ssh -i $Key $Host_ "sed -i 's/\r$//' $Remote/remote-deploy.sh; sh $Remote/remote-deploy.sh $flag"
if ($LASTEXITCODE -ne 0) { throw 'remote deploy failed' }

Remove-Item -Recurse -Force $Stage -ErrorAction SilentlyContinue
Write-Host '==> live at https://dashboard.uwumat9.com' -ForegroundColor Green
