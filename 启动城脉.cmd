@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
title PULSE - Local Service
if not exist "dist\index.html" goto :missing
if not exist "build\pulse-engine.exe" goto :missing
set "PULSE_NODE=node.exe"
if exist "runtime\node.exe" set "PULSE_NODE=%~dp0runtime\node.exe"
set "OPEN=--open"
if "%PULSE_HEADLESS%"=="1" set "OPEN="
"%PULSE_NODE%" "server\start.mjs" %OPEN%
if errorlevel 1 pause
exit /b
:missing
echo The build is missing. Extract the full PULSE package or run npm ci and npm run build in the source folder.
pause
exit /b 1
