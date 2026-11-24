@echo off
title MMTB Smeta - Yashirin Avto-Ishga Tushirish O'rnatuvchisi
cd /d "%~dp0"

echo ============================================================
echo   MMTB Smeta - Yashirin fonda va avto-ishga tushirish
echo ============================================================
echo.

echo [1/3] Eski server jarayonlari to'xtatilmoqda...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$dir = (Get-Location).Path; $pf = Join-Path $dir '.data\server-pids.json'; if (Test-Path $pf) { try { $d = Get-Content $pf -Raw | ConvertFrom-Json; if ($d.nodePid -gt 0) { taskkill /PID $d.nodePid /T /F 2>$null | Out-Null }; if ($d.runnerPid -gt 0) { taskkill /PID $d.runnerPid /T /F 2>$null | Out-Null } } catch {}; Remove-Item $pf -Force -ErrorAction SilentlyContinue }; $conns = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue; foreach ($c in $conns) { taskkill /PID $c.OwningProcess /T /F 2>$null | Out-Null }"

echo [2/3] Windows yoqilganda avtomatik ishga tushish ulanmoqda...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$dir = (Get-Location).Path; $q = [char]34; $ws = New-Object -ComObject WScript.Shell; $startup = [Environment]::GetFolderPath('Startup'); $lnk = $ws.CreateShortcut((Join-Path $startup 'MMTB_Smeta_Server.lnk')); $lnk.TargetPath = 'wscript.exe'; $lnk.Arguments = $q + (Join-Path $dir 'START_HIDDEN.vbs') + $q; $lnk.WorkingDirectory = $dir; $lnk.Description = 'MMTB Smeta Server (Yashirin + GitHub Avto-Yangilash)'; $lnk.Save()"

if errorlevel 1 (
  echo XATOLIK: Startup yorlig'ini yaratib bo'lmadi.
  pause
  exit /b 1
)

echo [3/3] Server yashirin fonda ishga tushirilmoqda...
wscript.exe "%~dp0START_HIDDEN.vbs"

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ok = $false; for ($i = 0; $i -lt 24; $i++) { Start-Sleep -Milliseconds 500; try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://localhost:3000/api/auth/status' -TimeoutSec 2; if ($r.StatusCode -eq 200) { $ok = $true; break } } catch {} }; if ($ok) { Write-Host ''; Write-Host 'TAYYOR! Server http://localhost:3000 da yashirin fonda ishlayapti.' -ForegroundColor Green; Write-Host 'Noutbuk o''chib-yonganda ham qora oynasiz o''zi avtomatik ishga tushadi!' -ForegroundColor Green } else { Write-Host ''; Write-Host 'Server fonda ishga tushmoqda. 10 soniyadan keyin http://localhost:3000 ni ochib tekshiring.' -ForegroundColor Yellow }"

echo.
echo Endi bu oynani bemalol yopishingiz mumkin.
echo Serverni to'xtatish kerak bo'lsa STOP_SERVER.bat ni bosing.
echo.
pause
