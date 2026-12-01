@echo off
cd /d "%~dp0"
chcp 65001 >nul
title PF2E VTT Server
node scripts\launcher.js
if errorlevel 1 pause
