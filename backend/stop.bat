@echo off
setlocal enabledelayedexpansion
set found=0
for /f "tokens=5" %%a in ('netstat -ano ^| findstr "LISTENING" ^| findstr ":8000 "') do (
    if not "!seen_%%a!"=="1" (
        set seen_%%a=1
        set found=1
        echo Killing PID %%a on port 8000
        taskkill /PID %%a /F
    )
)
if !found!==0 echo No server found on port 8000
