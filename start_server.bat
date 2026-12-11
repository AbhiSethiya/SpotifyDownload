@echo off
title SpotDL Extension Server
echo.
echo  ========================================
echo   SpotDL Chrome Extension Server
echo   Starting on http://localhost:8765 ...
echo  ========================================
echo.
cd /d "%~dp0"
python server.py
pause
