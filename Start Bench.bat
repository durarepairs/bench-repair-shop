@echo off
title Bench - Repair Shop Manager
cd /d "%~dp0"

echo Starting Bench server...
echo (Keep this window open while you use the app. Closing it stops the server.)
echo.

start "" /min powershell -Command "Start-Sleep -Seconds 2; Start-Process 'http://localhost:3000'"

node server.js

echo.
echo The server stopped. If you saw an error above, copy it and send it back.
pause
