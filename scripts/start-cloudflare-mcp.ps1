param(
    [int]$Port = 4310,
    [string]$Token = $env:PMS_MCP_TOKEN
)

$ErrorActionPreference = "Stop"

$cfBin = Join-Path $env:USERPROFILE ".pms\bin\cloudflared.exe"
$pmsBin = (Resolve-Path (Join-Path $PSScriptRoot "..\target\release\pms.exe")).Path
$tokenFile = Join-Path $env:USERPROFILE ".pms\mcp_token.txt"

if (-not (Test-Path $cfBin)) {
    throw "cloudflared.exe not found at $cfBin. Install with: winget install Cloudflare.cloudflared"
}

if (-not $Token) {
    if (Test-Path $tokenFile) {
        $Token = (Get-Content $tokenFile -Raw).Trim()
    } else {
        $bytes = New-Object byte[] 24
        [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
        $Token = [System.BitConverter]::ToString($bytes).Replace("-", "").ToLowerInvariant()
        New-Item -ItemType Directory -Force -Path (Split-Path $tokenFile) | Out-Null
        Set-Content -Path $tokenFile -Value $Token -NoNewline
    }
}

Write-Host "Using persistent MCP token from $tokenFile" -ForegroundColor Cyan
Write-Host "Dashboard (localhost only): http://127.0.0.1:$Port" -ForegroundColor Green
Write-Host "When Cloudflare prints https://xxxx.trycloudflare.com, use this URL in ChatGPT:" -ForegroundColor Yellow
Write-Host "  https://<subdomain>.trycloudflare.com/mcp?token=$Token`n" -ForegroundColor White

# Restart pms serve with token guard if not already running with it
Get-Process -Name "pms" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Process -FilePath $pmsBin -ArgumentList @("serve", "--port", "$Port", "--mcp-token", $Token) -WindowStyle Hidden
Start-Sleep -Milliseconds 600

& $cfBin tunnel --url "http://127.0.0.1:$Port"
