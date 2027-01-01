# Healthy run, then the same seed with api1 stopped for 20 s in the middle. Needs the stack running.
$ErrorActionPreference = 'Stop'
$env:PACE_SECONDS = '60'
npm run load -- healthy
$job = Start-Job -ArgumentList (Get-Location).Path { param($dir) Set-Location $dir; $env:PACE_SECONDS = '60'; npm run load -- one-replica }
Start-Sleep 20
"api1 stopped  $(Get-Date -Format o)" | Tee-Object docs/evidence/lost-replica-times.txt
docker compose stop api1
Start-Sleep 20
docker compose start api1
"api1 restarted $(Get-Date -Format o)" | Tee-Object docs/evidence/lost-replica-times.txt -Append
Receive-Job $job -Wait -AutoRemoveJob
Write-Host 'Compare byInstance, errors and perInstanceWindowMs in docs/evidence/load-healthy.json and load-one-replica.json'
