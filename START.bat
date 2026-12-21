@echo off
title MultiMart marketplace
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org and open this file again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo Installing, please wait...
  call npm install
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
echo When you see "MultiMart marketplace is running", open http://localhost:4000 in Chrome.
echo Keep this window open. Press Ctrl+C to stop.
call npm start
pause
