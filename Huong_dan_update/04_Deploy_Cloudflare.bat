@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0.."
if not exist "website\index.html" goto :missing
where npx >nul 2>&1
if errorlevel 1 goto :node
call npx wrangler login
if errorlevel 1 goto :fail
call npx wrangler pages project list
if errorlevel 1 goto :fail
set "PROJECT="
set "BRANCH="
set /p "PROJECT=Existing Pages project name: "
set /p "BRANCH=Production branch name: "
if not defined PROJECT goto :fail
if not defined BRANCH goto :fail
rem Validate input without expanding untrusted shell characters into a command.
powershell -NoProfile -Command "if ($env:PROJECT -notmatch '^[a-z0-9][a-z0-9-]*$' -or $env:BRANCH -notmatch '^[A-Za-z0-9][A-Za-z0-9._/-]*$') { exit 1 }"
if errorlevel 1 goto :fail
echo Deploy website/ to %PROJECT% branch %BRANCH%
choice /C YN /M "Confirm production deployment"
if errorlevel 2 goto :cancel
call npx wrangler pages deploy website --project-name "%PROJECT%" --branch "%BRANCH%"
if errorlevel 1 goto :fail
echo Deployment command completed. Verify the URL and test the website.
pause
exit /b 0
:missing
echo Missing website\index.html.
goto :fail
:node
echo Install Node.js LTS first: https://nodejs.org/
goto :fail
:cancel
echo Cancelled.
pause
exit /b 0
:fail
echo Deployment stopped or failed. Check the messages above.
pause
exit /b 1
