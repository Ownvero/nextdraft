@echo off
rem Windows entry point for Nextdraft setup (see scripts\setup.mjs).
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 24 LTS is needed. Install it from https://nodejs.org, then run setup again.
  pause
  exit /b 1
)
node scripts\setup.mjs %*
pause
