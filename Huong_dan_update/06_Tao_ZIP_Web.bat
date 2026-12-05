@echo off
setlocal
cd /d "%~dp0.."
if not exist "website\index.html" goto :fail
powershell -NoProfile -Command "$ErrorActionPreference='Stop'; Compress-Archive -Path 'website\*' -DestinationPath 'Website_Deploy.zip' -Force"
if errorlevel 1 goto :fail
echo Created Website_Deploy.zip. Upload only this ZIP to Cloudflare Pages.
pause
exit /b 0
:fail
echo Could not create ZIP. Check website folder and permissions.
pause
exit /b 1
