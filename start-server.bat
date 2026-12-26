@echo off
rem One-click launcher for the Ninja Arena local / LAN server.
rem Double-click this file: starts the server on a free port and opens your browser.
setlocal
title Ninja Arena Server
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto :no_node

node "server\start.mjs" %*
if "%errorlevel%"=="1" (
  echo.
  echo Server failed to start. See the message above.
  pause
)
exit /b 0

:no_node
echo.
echo [ERROR] Node.js was not found on this computer.
echo         Please install Node.js 18 or newer from https://nodejs.org/
echo         Then double-click start-server.bat again.
echo.
pause
exit /b 1
