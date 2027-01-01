# Usage: .\scripts\deploy.ps1 -Image ghcr.io/<owner>/parallax@sha256:<digest> -Release <commit>
param([Parameter(Mandatory=$true)][string]$Image, [Parameter(Mandatory=$true)][string]$Release)
$running = docker compose ps -q api1
$previousImage = if ($running) { docker inspect $running --format '{{.Config.Image}}' } else { $null }
$env:APP_IMAGE = $Image; $env:RELEASE_ID = $Release
function Rollback {
  Write-Warning "Release failed; restoring $previousImage"
  if ($previousImage) { $env:APP_IMAGE = $previousImage; $env:RELEASE_ID = "rollback"; docker compose up -d --no-build --wait }
  exit 1
}
docker pull $Image; if ($LASTEXITCODE) { Rollback }
docker compose up -d --no-build --wait; if ($LASTEXITCODE) { Rollback }
$port = if ($env:HTTP_PORT) { $env:HTTP_PORT } else { '8080' }
$env:BASE_URL = "http://localhost:$port"
$ready = Invoke-RestMethod "$env:BASE_URL/ready"
if ($ready.release -ne $Release) { Rollback }
npx tsx scripts/rehearse.ts data/premiere.json "release-$($Release.Substring(0,[Math]::Min(7,$Release.Length)))-$(Get-Random)"
if ($LASTEXITCODE) { Rollback }
Write-Host "Deployed $Image ($Release)"
