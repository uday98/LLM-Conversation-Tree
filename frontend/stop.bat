@echo off
for /f "tokens=5" %%a in ('netstat -ano ^| findstr "127.0.0.1:5173" ^| findstr "LISTENING"') do (
    echo Killing PID %%a on port 5173
    taskkill /PID %%a /F
    exit /b
)
echo No server found on port 5173
