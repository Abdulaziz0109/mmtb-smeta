<#
.SYNOPSIS
  MMTB Smeta — Windows Server & GitHub Avto-Yangilash skripti.
  Kompyuterda ilovani 3000-portda production rejimida ishlatadi va har 60 soniyada
  GitHub omborini tekshirib, yangi o'zgarishlar bo'lsa avtomatik pull + build + restart qiladi.
  Muhim: .data/ (baza/arxiv) va .env fayllari .gitignore ichida bo'lgani uchun hech qachon o'chmaydi.
#>

param(
  [int]$CheckIntervalSeconds = 60,
  [string]$Branch = ""
)

$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $ProjectRoot

function Write-Log {
  param([string]$Message, [string]$Level = "INFO")
  $ts = Get-Date -Format "dd.MM.yyyy HH:mm:ss"
  $color = switch ($Level) {
    "OK"    { "Green" }
    "WARN"  { "Yellow" }
    "ERROR" { "Red" }
    default { "Cyan" }
  }
  Write-Host "[$ts] [$Level] $Message" -ForegroundColor $color
}

function Load-DotEnv {
  $envPath = Join-Path $ProjectRoot ".env"
  if (-not (Test-Path $envPath)) {
    return
  }
  Get-Content $envPath | ForEach-Object {
    $line = $_.Trim()
    if ($line -eq "" -or $line.StartsWith("#")) { return }
    $idx = $line.IndexOf("=")
    if ($idx -lt 1) { return }
    $key = $line.Substring(0, $idx).Trim()
    $val = $line.Substring($idx + 1).Trim()
    if (($val.StartsWith('"') -and $val.EndsWith('"')) -or ($val.StartsWith("'") -and $val.EndsWith("'"))) {
      $val = $val.Substring(1, $val.Length - 2)
    }
    [System.Environment]::SetEnvironmentVariable($key, $val, "Process")
  }
}

function Assert-Tool {
  param([string]$Name, [string]$Hint)
  if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
    Write-Log "$Name topilmadi. $Hint" "ERROR"
    exit 1
  }
}

Assert-Tool "node" "Node.js (v20+) ni https://nodejs.org saytidan o'rnating."
Assert-Tool "npm"  "Node.js bilan birga npm o'rnatilishi kerak."

$HasGit = [bool](Get-Command "git" -ErrorAction SilentlyContinue) -and (Test-Path (Join-Path $ProjectRoot ".git"))
if ($HasGit -and [string]::IsNullOrWhiteSpace($Branch)) {
  try {
    $Branch = (& git rev-parse --abbrev-ref HEAD 2>$null).Trim()
  } catch {
    $Branch = "main"
  }
  if ([string]::IsNullOrWhiteSpace($Branch) -or $Branch -eq "HEAD") {
    $Branch = "main"
  }
}

Load-DotEnv
if (-not $env:PORT) { $env:PORT = "3000" }
$env:NODE_ENV = "production"

Write-Log "============================================================" "INFO"
Write-Log "MMTB Smeta Server ishga tushirilmoqda: $ProjectRoot" "INFO"
Write-Log "Manzil: http://localhost:$($env:PORT)" "OK"
if ($HasGit) {
  Write-Log "GitHub avto-yangilash FAOL (branch: $Branch, har $CheckIntervalSeconds soniyada)." "OK"
} else {
  Write-Log "Git ombori topilmadi — server oddiy rejimda ishlaydi (avto-yangilashsiz)." "WARN"
}
Write-Log "To'xtatish uchun Ctrl+C bosing." "INFO"
Write-Log "============================================================" "INFO"

if (-not (Test-Path (Join-Path $ProjectRoot "node_modules"))) {
  Write-Log "node_modules topilmadi. npm install bajarilmoqda..." "WARN"
  & npm.cmd install
  if ($LASTEXITCODE -ne 0) {
    Write-Log "npm install xatolik bilan tugadi." "ERROR"
    exit 1
  }
}

if (-not (Test-Path (Join-Path $ProjectRoot "dist\index.html"))) {
  Write-Log "dist/ topilmadi. Ilova yig'ilmoqda (npm run build)..." "WARN"
  & npm.cmd run build
  if ($LASTEXITCODE -ne 0) {
    Write-Log "npm run build xatolik bilan tugadi." "ERROR"
    exit 1
  }
}

function Sync-UnpackedExtension {
  try {
    $tsxCmd = Join-Path $ProjectRoot "node_modules\.bin\tsx.cmd"
    if (Test-Path $tsxCmd) {
      & $tsxCmd "scripts\export-extension.ts"
    } else {
      & npx.cmd tsx "scripts\export-extension.ts"
    }
    if ($LASTEXITCODE -eq 0) {
      Write-Log "Chrome/Edge kengaytmasi yangilandi: $ProjectRoot\MMTB_UzASBO_Extension" "OK"
    }
  } catch {
    Write-Log "Kengaytma eksportida ogohlantirish: $($_.Exception.Message)" "WARN"
  }
}

Sync-UnpackedExtension

$script:ServerProc = $null

function Start-MmtbServer {
  Load-DotEnv
  if (-not $env:PORT) { $env:PORT = "3000" }
  $env:NODE_ENV = "production"

  $tsxCmd = Join-Path $ProjectRoot "node_modules\.bin\tsx.cmd"
  if (Test-Path $tsxCmd) {
    $file = $tsxCmd
    $args = "server.ts"
  } else {
    $file = "npx.cmd"
    $args = "tsx server.ts"
  }

  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $file
  $psi.Arguments = $args
  $psi.WorkingDirectory = $ProjectRoot
  $psi.UseShellExecute = $false
  $script:ServerProc = [System.Diagnostics.Process]::Start($psi)
  Write-Log "Server ishga tushdi (PID: $($script:ServerProc.Id)) — http://localhost:$($env:PORT)" "OK"
}

function Stop-MmtbServer {
  if ($null -ne $script:ServerProc -and -not $script:ServerProc.HasExited) {
    $procId = $script:ServerProc.Id
    Write-Log "Server to'xtatilmoqda (PID: $procId)..." "WARN"
    try {
      & taskkill /PID $procId /T /F 2>$null | Out-Null
      $script:ServerProc.WaitForExit(5000) | Out-Null
    } catch {
      try { Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue } catch {}
    }
  }
  $script:ServerProc = $null
}

function Check-And-UpdateFromGitHub {
  if (-not $HasGit) { return }
  try {
    & git fetch origin $Branch --quiet 2>$null
    if ($LASTEXITCODE -ne 0) { return }

    $localHash = (& git rev-parse HEAD 2>$null).Trim()
    $remoteHash = (& git rev-parse "origin/$Branch" 2>$null).Trim()
    if ([string]::IsNullOrWhiteSpace($remoteHash) -or $localHash -eq $remoteHash) {
      return
    }

    Write-Log "GitHub'da yangi versiya aniqlandi ($($localHash.Substring(0,7)) -> $($remoteHash.Substring(0,7))). Yangilanmoqda..." "WARN"

    $changedFiles = (& git diff --name-only "$localHash..$remoteHash" 2>$null) -join "`n"
    $needsInstall = $changedFiles -match "(^|`n)package(-lock)?\.json(`n|$)"

    & git pull --ff-only origin $Branch
    if ($LASTEXITCODE -ne 0) {
      Write-Log "git pull --ff-only bajarilmadi (mahalliy o'zgarishlar bo'lishi mumkin). Eski server ishlashda davom etadi." "ERROR"
      return
    }

    if ($needsInstall) {
      Write-Log "package.json o'zgargan. npm install bajarilmoqda..." "INFO"
      & npm.cmd install
      if ($LASTEXITCODE -ne 0) {
        Write-Log "npm install xatolik berdi. Restart bekor qilindi." "ERROR"
        return
      }
    }

    Write-Log "Yangi versiya yig'ilmoqda (npm run build)..." "INFO"
    & npm.cmd run build
    if ($LASTEXITCODE -ne 0) {
      Write-Log "npm run build xatolik berdi. Eski server ishlashda davom etadi." "ERROR"
      return
    }

    Sync-UnpackedExtension

    Write-Log "Yangilash muvaffaqiyatli tugadi! Server qayta ishga tushirilmoqda..." "OK"
    Stop-MmtbServer
    Start-Sleep -Seconds 1
    Start-MmtbServer
  } catch {
    Write-Log "GitHub tekshiruvida xatolik: $($_.Exception.Message)" "WARN"
  }
}

try {
  Start-MmtbServer
  $lastCheck = Get-Date

  while ($true) {
    Start-Sleep -Seconds 5

    if ($null -eq $script:ServerProc -or $script:ServerProc.HasExited) {
      Write-Log "Server kutilmaganda to'xtadi. 3 soniyadan keyin qayta ishga tushiriladi..." "WARN"
      Start-Sleep -Seconds 3
      Start-MmtbServer
    }

    if ($HasGit -and ((Get-Date) - $lastCheck).TotalSeconds -ge $CheckIntervalSeconds) {
      $lastCheck = Get-Date
      Check-And-UpdateFromGitHub
    }
  }
} finally {
  Stop-MmtbServer
  Write-Log "MMTB Smeta serveri to'xtatildi." "INFO"
}
