param(
    [string]$HostAddr = "0.0.0.0",
    [int]$Port = 4310,
    [string]$BackupDir = "",
    [switch]$TrustProxy,
    [switch]$Uninstall
)

$ErrorActionPreference = "Stop"

$taskName = "PulsePM"
$pmsDir = Join-Path $env:USERPROFILE ".pms"
$binDir = Join-Path $pmsDir "bin"
$targetBin = Join-Path $binDir "pms.exe"
$secretsFile = Join-Path $pmsDir "secrets.env"

if ($Uninstall) {
    Write-Host "Stopping running pms processes..." -ForegroundColor Yellow
    Get-Process -Name "pms" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue

    $existingTask = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
    if ($existingTask) {
        Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
        Write-Host "Unregistered Scheduled Task '$taskName'." -ForegroundColor Green
    } else {
        Write-Host "Scheduled Task '$taskName' was not registered." -ForegroundColor DarkGray
    }

    Write-Host "Uninstall complete. Data and secrets in '$pmsDir' were preserved." -ForegroundColor Cyan
    exit 0
}

$sourceBinCandidate = Join-Path $PSScriptRoot "..\target\release\pms.exe"
if (-not (Test-Path $sourceBinCandidate)) {
    throw "Release binary not found at '$sourceBinCandidate'. Run 'cargo build --release' first."
}
$sourceBin = (Resolve-Path $sourceBinCandidate).Path

New-Item -ItemType Directory -Force -Path $binDir | Out-Null

# Stop running instance so pms.exe can be overwritten cleanly
Get-Process -Name "pms" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 300

Copy-Item -Path $sourceBin -Destination $targetBin -Force
Write-Host "Installed binary to: $targetBin" -ForegroundColor Green

if (-not (Test-Path $secretsFile)) {
    $genOutput = & $targetBin gen-secrets
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to run '$targetBin gen-secrets'."
    }

    $lines = @()
    foreach ($line in $genOutput) {
        $trimmed = "$line".Trim()
        if ($trimmed) {
            $lines += $trimmed
        }
    }
    if ($BackupDir -and $BackupDir.Trim()) {
        $lines += "PMS_BACKUP_DIR=$($BackupDir.Trim())"
    }

    [System.IO.File]::WriteAllLines($secretsFile, $lines, [System.Text.UTF8Encoding]::new($false))

    & icacls "$secretsFile" /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to lock permissions on '$secretsFile' with icacls."
    }

    Write-Host "Created secrets file (locked to $env:USERNAME): $secretsFile" -ForegroundColor Cyan
    Write-Host "Open '$secretsFile' to view your generated PMS_APP_PASSWORD and PMS_MCP_TOKEN." -ForegroundColor Yellow
} else {
    if ($BackupDir -and $BackupDir.Trim()) {
        $existingContent = Get-Content -Path $secretsFile -Raw
        if ($existingContent -notmatch "(?m)^PMS_BACKUP_DIR=") {
            Add-Content -Path $secretsFile -Value "PMS_BACKUP_DIR=$($BackupDir.Trim())"
        }
    }
    Write-Host "Using existing secrets file: $secretsFile" -ForegroundColor Cyan
}

$taskArgList = @("serve", "--host", $HostAddr, "--port", "$Port")
if ($TrustProxy) {
    $taskArgList += "--trust-proxy"
}
$taskArgs = $taskArgList -join " "

$action = New-ScheduledTaskAction -Execute $targetBin -Argument $taskArgs -WorkingDirectory $pmsDir
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet `
    -AllowStartIfOnBatteries `
    -DontStopIfGoingOnBatteries `
    -StartWhenAvailable `
    -RestartCount 3 `
    -RestartInterval (New-TimeSpan -Minutes 1) `
    -ExecutionTimeLimit (New-TimeSpan -Seconds 0)

Register-ScheduledTask `
    -TaskName $taskName `
    -Action $action `
    -Trigger $trigger `
    -Principal $principal `
    -Settings $settings `
    -Description "PulsePM local-first project management dashboard and multi-agent MCP hub" `
    -Force | Out-Null

Start-ScheduledTask -TaskName $taskName

Write-Host ""
Write-Host "Scheduled Task '$taskName' registered and started." -ForegroundColor Green
Write-Host "  Arguments   : $taskArgs"
Write-Host "  Secrets file: $secretsFile"
Write-Host "  Dashboard   : http://127.0.0.1:$Port"
Write-Host "  Uninstall   : .\scripts\install-home-pc.ps1 -Uninstall" -ForegroundColor DarkGray
