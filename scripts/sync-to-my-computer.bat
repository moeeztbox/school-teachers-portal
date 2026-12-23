@echo off
rem Run once by double-clicking. Copies the GitHub code into the folder below
rem and then fetches new changes every 5 minutes while you are signed in to Windows.
set "DIR=D:\WORK\SCHOOL TEACHERS PORTAL"
set "REPO=https://github.com/moeeztbox/school-teachers-portal.git"

where git >nul 2>nul || goto nogit
if not exist "%DIR%" mkdir "%DIR%" || goto failed
cd /d "%DIR%" || goto failed
if exist ".git" goto update

git init -q || goto failed
git remote add origin "%REPO%" || goto failed

:update
git fetch -q origin main || goto failed
git rev-parse -q --verify HEAD >nul 2>nul && goto pull
rem First run: create missing files only. Files already in the folder are not overwritten.
git symbolic-ref HEAD refs/heads/main || goto failed
git reset -q origin/main || goto failed
git checkout-index -a -q 2>nul
git branch -q --set-upstream-to=origin/main main || goto failed

:pull
git pull -q --ff-only || goto failed
> ".git\sync.vbs" echo CreateObject("WScript.Shell").Run "git -C ""%DIR%"" pull -q --ff-only", 0, False
schtasks /create /f /sc minute /mo 5 /tn "SchoolPortalSync" /tr "wscript.exe \"%DIR%\.git\sync.vbs\"" || goto failed
echo.
echo Done. "%DIR%" now updates from GitHub every 5 minutes.
pause
exit /b 0

:nogit
echo Git is not installed. Install it from https://git-scm.com and run this file again.
pause
exit /b 1

:failed
echo.
echo Something went wrong. Copy the message above and send it to Claude.
pause
exit /b 1
