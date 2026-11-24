@echo off
title MMTB Smeta - Serverni To'xtatish
cd /d "%~dp0"

echo MMTB Smeta yashirin serveri to'xtatilmoqda...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$dir = (Get-Location).Path; $pf = Join-Path $dir '.data\server-pids.json'; if (Test-Path $pf) { try { $d = Get-Content $pf -Raw | ConvertFrom-Json; if ($d.nodePid -gt 0) { taskkill /PID $d.nodePid /T /F 2>$null | Out-Null }; if ($d.runnerPid -gt 0) { taskkill /PID $d.runnerPid /T /F 2>$null | Out-Null } } catch {}; Remove-Item $pf -Force -ErrorAction SilentlyContinue }; $conns = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue; foreach ($c in $conns) { taskkill /PID $c.OwningProcess /T /F 2>$null | Out-Null }"

echo Server to'xtatildi.
timeout /t 2 >nul
