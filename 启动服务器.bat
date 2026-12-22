@echo off
chcp 65001 >nul
title BigWalk Online
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo 没有找到 Node.js，请先安装 22.18 以上版本：https://nodejs.org
  pause
  exit /b 1
)

rem 版本、依赖、端口检查和启动都在这个脚本里
node scripts\launch.mjs
if errorlevel 1 pause
