# Starts the game server and a public Cloudflare link for friends.
# Run from this folder:  powershell -ExecutionPolicy Bypass -File .\play-online.ps1
# Keep this window open while you play. Close it (or Ctrl+C) to take the game offline.

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$cf = @(
  "C:\Program Files (x86)\cloudflared\cloudflared.exe",
  "C:\Program Files\cloudflared\cloudflared.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $cf) { Write-Host "cloudflared is not installed. Run: winget install --id Cloudflare.cloudflared -e"; exit 1 }

# Start the game server in the background unless one is already running on port 3000.
$running = $false
try { $null = Invoke-WebRequest http://localhost:3000 -UseBasicParsing -TimeoutSec 2; $running = $true } catch {}
$server = $null
if (-not $running) {
  $server = Start-Process node -ArgumentList 'server.js' -PassThru -WindowStyle Hidden
  Start-Sleep -Seconds 1
}

Write-Host ""
Write-Host "Starting the public link... look for the line ending in .trycloudflare.com below." -ForegroundColor Yellow
Write-Host "Send that link to your friends. It changes every time you run this script." -ForegroundColor Yellow
Write-Host ""

try {
  # http2 instead of the default QUIC, because some networks block QUIC (UDP).
  & $cf tunnel --no-autoupdate --protocol http2 --url http://localhost:3000
} finally {
  if ($server) { Stop-Process -Id $server.Id -ErrorAction SilentlyContinue }
}
