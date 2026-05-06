@echo off
for /f "tokens=5" %%a in ('netstat -ano ^| findstr "127.0.0.1:8000" ^| findstr "LISTENING"') do (
    echo Killing PID %%a on port 8000
    taskkill /PID %%a /F
    exit /b
)
echo No server found on port 8000
