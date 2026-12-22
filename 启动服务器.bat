@echo off
rem Keep this file pure ASCII: cmd parses it with the system code page (GBK on Chinese Windows).
rem All checks and Chinese messages are in scripts\launch.mjs.
title BigWalk Online
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Please install version 22.18 or later: https://nodejs.org
  pause
  exit /b 1
)

node scripts\launch.mjs
if errorlevel 1 pause
