@echo off
setlocal

if "%~1"=="" (
    powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0build-appcreator24.ps1"
) else (
    powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0build-appcreator24.ps1" -AssetBaseUrl "%~1"
)

exit /b %ERRORLEVEL%
