<#
.SYNOPSIS
  MMTB Smeta - Windows Server & GitHub Auto-Update Script.
  Supports visible console mode (START_SERVER.bat) and completely hidden background mode
  (START_HIDDEN.vbs / INSTALL_AUTOSTART.bat).
  Pure 7-bit ASCII file so Windows PowerShell 5.1 (any locale) parses it cleanly.
#>

param(
  [int]$CheckIntervalSeconds = 60,
  [string]$Branch = "",
  [switch]$Silent,
  [int]$StartupDelaySeconds = 0
)

if ($StartupDelaySeconds -gt 0) {
  Start-Sleep -Seconds $StartupDelaySeconds
}

$ErrorActionPreference = "Stop"
$ProjectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $ProjectRoot

$DataDir = Join-Path $ProjectRoot ".data"
if (-not (Test-Path $DataDir)) {
  New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
}
$LogFile = Join-Path $DataDir "server-runner.log"
$PidFile = Join-Path $DataDir "server-pids.json"

function Write-Log {
  param([string]$Message, [string]$Level = "INFO")
  $ts = Get-Date -Format "dd.MM.yyyy HH:mm:ss"
  $line = "[$ts] [$Level] $Message"
  try {
    if ((Test-Path $LogFile) -and ((Get-Item $LogFile).Length -gt 1048576)) {
      Clear-Content $LogFile -ErrorAction SilentlyContinue
    }
    Add-Content -Path $LogFile -Value $line -Encoding ASCII -ErrorAction SilentlyContinue
  } catch {}
  if (-not $Silent) {
    $color = switch ($Level) {
      "OK"    { "Green" }
      "WARN"  { "Yellow" }
      "ERROR" { "Red" }
      default { "Cyan" }
    }
    Write-Host $line -ForegroundColor $color
  }
}

# Single-instance guard so reboot or double-click never starts two runners on port 3000
$createdNew = $false
$script:Mutex = New-Object System.Threading.Mutex($true, "Local\MMTB_Smeta_Server_Runner_v1", [ref]$createdNew)
if (-not $createdNew) {
  Write-Log "MMTB Smeta server allaqachon fonda ishlab turibdi (ikkinchi nusxa yopildi)." "WARN"
  exit 0
}

function Save-PidFile {
  param([int]$NodePid = 0)
  try {
    $json = "{`"runnerPid`":$PID,`"nodePid`":$NodePid,`"updatedAt`":`"$(Get-Date -Format 'o')`"}"
    Set-Content -Path $PidFile -Value $json -Encoding ASCII -ErrorAction SilentlyContinue
  } catch {}
}

function Get-ExtensionVersionLabel {
  $vFile = Join-Path $ProjectRoot "MMTB_UzASBO_Extension\version.json"
  if (Test-Path $vFile) {
    try {
      $obj = Get-Content $vFile -Raw -ErrorAction SilentlyContinue | ConvertFrom-Json
      if ($obj -and $obj.version) { return "v$($obj.version)" }
    } catch {}
  }
  return ""
}

function Show-WindowsNotice {
  param(
    [string]$Title,
    [string]$Message,
    [ValidateSet("Info", "Warning", "Error")]
    [string]$Icon = "Info"
  )
  try {
    $safeTitle = ($Title -replace "'", "''")
    $safeMsg = ($Message -replace "'", "''")
    $sysIcon = if ($Icon -eq "Error") { "Error" } elseif ($Icon -eq "Warning") { "Warning" } else { "Information" }
    $psCmd = "Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; " +
      "`$n = New-Object System.Windows.Forms.NotifyIcon; " +
      "`$n.Icon = [System.Drawing.SystemIcons]::$sysIcon; " +
      "`$n.BalloonTipIcon = [System.Windows.Forms.ToolTipIcon]::$Icon; " +
      "`$n.BalloonTipTitle = '$safeTitle'; " +
      "`$n.BalloonTipText = '$safeMsg'; " +
      "`$n.Visible = `$true; " +
      "`$n.ShowBalloonTip(8000); " +
      "Start-Sleep -Seconds 9; " +
      "`$n.Visible = `$false; " +
      "`$n.Dispose()"
    $encoded = [Convert]::ToBase64String([System.Text.Encoding]::Unicode.GetBytes($psCmd))
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = "powershell.exe"
    $psi.Arguments = "-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand $encoded"
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true
    [System.Diagnostics.Process]::Start($psi) | Out-Null
  } catch {}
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

function Run-HiddenCmd {
  param([string]$FileName, [string]$Arguments)
  $cmdLog = Join-Path $DataDir "last-cmd.log"
  $fullCmd = if ([string]::IsNullOrWhiteSpace($Arguments)) { $FileName } else { "$FileName $Arguments" }
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = "cmd.exe"
  $psi.Arguments = "/d /s /c `"$fullCmd > `"$cmdLog`" 2>&1`""
  $psi.WorkingDirectory = $ProjectRoot
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $p = [System.Diagnostics.Process]::Start($psi)
  $p.WaitForExit()
  $exitCode = $p.ExitCode
  if ($exitCode -ne 0 -and (Test-Path $cmdLog)) {
    try {
      $tail = (Get-Content $cmdLog -Tail 8 -ErrorAction SilentlyContinue) -join " | "
      if (-not [string]::IsNullOrWhiteSpace($tail)) {
        Write-Log "Buyruq xatosi ($FileName, kod $exitCode): $tail" "ERROR"
      }
    } catch {}
  }
  return $exitCode
}

$BuiltCommitFile = Join-Path $DataDir "last-built-commit.txt"

function Get-LastBuiltCommit {
  if (Test-Path $BuiltCommitFile) {
    try { return (Get-Content $BuiltCommitFile -Raw -ErrorAction SilentlyContinue).Trim() } catch {}
  }
  return ""
}

function Save-LastBuiltCommit {
  param([string]$CommitHash)
  if (-not [string]::IsNullOrWhiteSpace($CommitHash)) {
    try { Set-Content -Path $BuiltCommitFile -Value $CommitHash -Encoding ASCII -ErrorAction SilentlyContinue } catch {}
  }
}

function Sync-UnpackedExtension {
  try {
    $tsxCli = Join-Path $ProjectRoot "node_modules\tsx\dist\cli.mjs"
    if (Test-Path $tsxCli) {
      $code = Run-HiddenCmd "node" "`"$tsxCli`" scripts\export-extension.ts"
    } else {
      $code = Run-HiddenCmd "npx" "--yes tsx scripts\export-extension.ts"
    }
    if ($code -eq 0) {
      Write-Log "Chrome/Edge kengaytmasi yangilandi: $ProjectRoot\MMTB_UzASBO_Extension" "OK"
      return $true
    } else {
      Write-Log "Kengaytma eksporti xato bilan tugadi (kod: $code)." "ERROR"
      return $false
    }
  } catch {
    Write-Log "Kengaytma eksportida ogohlantirish: $($_.Exception.Message)" "WARN"
    return $false
  }
}

$script:ServerProc = $null

function Start-MmtbServer {
  Load-DotEnv
  if (-not $env:PORT) { $env:PORT = "3000" }
  $env:NODE_ENV = "production"

  $tsxCli = Join-Path $ProjectRoot "node_modules\tsx\dist\cli.mjs"
  if (Test-Path $tsxCli) {
    $file = "node.exe"
    $args = "`"$tsxCli`" server.ts"
  } else {
    $file = "node.exe"
    $args = "server.ts"
  }

  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $file
  $psi.Arguments = $args
  $psi.WorkingDirectory = $ProjectRoot
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $script:ServerProc = [System.Diagnostics.Process]::Start($psi)
  Save-PidFile -NodePid $script:ServerProc.Id
  Write-Log "Server ishga tushdi (PID: $($script:ServerProc.Id)) - http://localhost:$($env:PORT)" "OK"
}

function Stop-MmtbServer {
  if ($null -ne $script:ServerProc -and -not $script:ServerProc.HasExited) {
    $procId = $script:ServerProc.Id
    Write-Log "Server to'xtatilmoqda (PID: $procId)..." "WARN"
    try {
      Run-HiddenCmd "taskkill.exe" "/PID $procId /T /F" | Out-Null
      $script:ServerProc.WaitForExit(5000) | Out-Null
    } catch {
      try { Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue } catch {}
    }
  }
  $script:ServerProc = $null
  Save-PidFile -NodePid 0
}

$script:LastFailedRemoteHash = ""

function Check-And-UpdateFromGitHub {
  if (-not $HasGit) { return }
  try {
    $fetchCode = Run-HiddenCmd "git" "fetch origin $Branch --quiet"
    if ($fetchCode -ne 0) { return }

    $localHash = (& git rev-parse HEAD 2>$null).Trim()
    $remoteHash = (& git rev-parse "origin/$Branch" 2>$null).Trim()
    $lastBuilt = Get-LastBuiltCommit

    if ([string]::IsNullOrWhiteSpace($remoteHash)) { return }
    $hasRemoteUpdate = ($localHash -ne $remoteHash)
    $needsRebuild = (-not [string]::IsNullOrWhiteSpace($lastBuilt) -and $lastBuilt -ne $localHash)

    if (-not $hasRemoteUpdate -and -not $needsRebuild) {
      return
    }

    $needsInstall = $false
    $scriptChanged = $false
    if ($hasRemoteUpdate) {
      Write-Log "GitHub'da yangi versiya aniqlandi ($($localHash.Substring(0,7)) -> $($remoteHash.Substring(0,7))). Yangilanmoqda..." "WARN"
      $changedFiles = (& git diff --name-only "$localHash..$remoteHash" 2>$null) -join "`n"
      $needsInstall = $changedFiles -match "(^|`n)package(-lock)?\.json(`n|$)"
      $scriptChanged = $changedFiles -match "(^|`n)scripts/start-windows-server\.ps1(`n|$)"

      $pullCode = Run-HiddenCmd "git" "pull --ff-only origin $Branch"
      if ($pullCode -ne 0) {
        Write-Log "git pull --ff-only bajarilmadi - origin/$Branch ga xavfsiz sinxron qilinmoqda (.data va .env saqlanadi)..." "WARN"
        $resetCode = Run-HiddenCmd "git" "reset --hard origin/$Branch"
        if ($resetCode -ne 0) {
          Write-Log "git reset --hard origin/$Branch ham bajarilmadi. Eski server ishlashda davom etadi." "ERROR"
          if ($script:LastFailedRemoteHash -ne $remoteHash) {
            $script:LastFailedRemoteHash = $remoteHash
            Show-WindowsNotice -Title "MMTB Smeta yangilanmadi" -Message "Git sinxronlash xatolik berdi (.data/server-runner.log ni ko'ring). Eski server ishlashda davom etmoqda." -Icon "Error"
          }
          return
        }
        Write-Log "GitHub versiyasiga xavfsiz o'tildi (origin/$Branch)." "OK"
      }
      $script:LastFailedRemoteHash = ""
      $localHash = (& git rev-parse HEAD 2>$null).Trim()
    } else {
      Write-Log "Oldingi yig'ish yakunlanmagan edi ($($localHash.Substring(0,7))). Qayta yig'ilmoqda..." "WARN"
    }

    if ($needsInstall) {
      Write-Log "package.json o'zgargan. npm install bajarilmoqda..." "INFO"
      $instCode = Run-HiddenCmd "npm" "install"
      if ($instCode -ne 0) {
        Write-Log "npm install xatolik berdi. Restart bekor qilindi." "ERROR"
        if ($script:LastFailedRemoteHash -ne $remoteHash) {
          $script:LastFailedRemoteHash = $remoteHash
          Show-WindowsNotice -Title "MMTB Smeta yangilanmadi" -Message "npm install xatolik berdi. Eski server ishlashda davom etmoqda." -Icon "Error"
        }
        return
      }
    }

    Write-Log "Yangi versiya yig'ilmoqda (npm run build)..." "INFO"
    $buildCode = Run-HiddenCmd "npm" "run build"
    if ($buildCode -ne 0) {
      Write-Log "npm run build xatolik berdi. Eski server ishlashda davom etadi." "ERROR"
      if ($script:LastFailedRemoteHash -ne $remoteHash) {
        $script:LastFailedRemoteHash = $remoteHash
        Show-WindowsNotice -Title "MMTB Smeta yangilanmadi" -Message "npm run build xatolik berdi. Eski server ishlashda davom etmoqda." -Icon "Error"
      }
      return
    }

    $extOk = Sync-UnpackedExtension
    if ($extOk) {
      Save-LastBuiltCommit $localHash
    }

    $shortHash = if ($localHash.Length -ge 7) { $localHash.Substring(0, 7) } else { $localHash }
    $extVer = Get-ExtensionVersionLabel
    $extNote = if ($extVer) { ", kengaytma $extVer" } else { "" }

    Write-Log "Yangilash muvaffaqiyatli tugadi! Server qayta ishga tushirilmoqda..." "OK"
    Stop-MmtbServer
    Start-Sleep -Seconds 1

    if ($scriptChanged) {
      Write-Log "Runner skripti ham yangilandi - yangi nusxa ishga tushirilmoqda..." "INFO"
      Show-WindowsNotice -Title "MMTB Smeta yangilandi!" -Message "Yangi versiya ($shortHash$extNote) yuklandi va tizim qayta ishga tushdi." -Icon "Info"
      if ($null -ne $script:Mutex) {
        try { $script:Mutex.ReleaseMutex() } catch {}
        try { $script:Mutex.Dispose() } catch {}
        $script:Mutex = $null
      }
      $relaunchArgs = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`" -CheckIntervalSeconds $CheckIntervalSeconds -StartupDelaySeconds 2"
      if ($Silent) { $relaunchArgs += " -Silent" }
      if (-not [string]::IsNullOrWhiteSpace($Branch)) { $relaunchArgs += " -Branch `"$Branch`"" }
      $rpsi = New-Object System.Diagnostics.ProcessStartInfo
      $rpsi.FileName = "powershell.exe"
      $rpsi.Arguments = $relaunchArgs
      $rpsi.WorkingDirectory = $ProjectRoot
      $rpsi.UseShellExecute = $false
      $rpsi.CreateNoWindow = $true
      [System.Diagnostics.Process]::Start($rpsi) | Out-Null
      exit 0
    }

    Start-MmtbServer
    Show-WindowsNotice -Title "MMTB Smeta yangilandi!" -Message "Yangi versiya ($shortHash$extNote) muvaffaqiyatli o'rnatildi va server qayta ishga tushdi." -Icon "Info"
  } catch {
    Write-Log "GitHub tekshiruvida xatolik: $($_.Exception.Message)" "WARN"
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
  Write-Log "Git ombori topilmadi - server oddiy rejimda ishlaydi (avto-yangilashsiz)." "WARN"
}
if (-not $Silent) {
  Write-Log "To'xtatish uchun Ctrl+C bosing." "INFO"
}
Write-Log "============================================================" "INFO"

if (-not (Test-Path (Join-Path $ProjectRoot "node_modules"))) {
  Write-Log "node_modules topilmadi. npm install bajarilmoqda..." "WARN"
  if ((Run-HiddenCmd "npm" "install") -ne 0) {
    Write-Log "npm install xatolik bilan tugadi." "ERROR"
    exit 1
  }
}

$startupHead = if ($HasGit) { (& git rev-parse HEAD 2>$null).Trim() } else { "" }
$startupLastBuilt = Get-LastBuiltCommit
$needsInitialBuild = (-not (Test-Path (Join-Path $ProjectRoot "dist\index.html"))) -or (-not [string]::IsNullOrWhiteSpace($startupHead) -and $startupHead -ne $startupLastBuilt)

if ($needsInitialBuild) {
  Write-Log "Ilova yig'ilmoqda (npm run build)..." "INFO"
  if ((Run-HiddenCmd "npm" "run build") -ne 0) {
    Write-Log "npm run build xatolik bilan tugadi." "ERROR"
    exit 1
  }
}

$startupExtOk = Sync-UnpackedExtension
if ($startupExtOk -and -not [string]::IsNullOrWhiteSpace($startupHead)) {
  Save-LastBuiltCommit $startupHead
}

try {
  Start-MmtbServer
  if ($needsInitialBuild) {
    $shortStart = if ($startupHead.Length -ge 7) { $startupHead.Substring(0, 7) } else { "lokal" }
    $startExtVer = Get-ExtensionVersionLabel
    $startExtNote = if ($startExtVer) { ", kengaytma $startExtVer" } else { "" }
    Show-WindowsNotice -Title "MMTB Smeta yangilandi!" -Message "Yangi versiya ($shortStart$startExtNote) tayyor va server fonda ishga tushdi." -Icon "Info"
  }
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
  if ($null -ne $script:Mutex) {
    try { $script:Mutex.ReleaseMutex() } catch {}
    try { $script:Mutex.Dispose() } catch {}
  }
}
