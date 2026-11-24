@echo off
title MMTB Smeta Server (GitHub Avto-Yangilash)
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-windows-server.ps1"
pause
