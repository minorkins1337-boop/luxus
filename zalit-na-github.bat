@echo off
title Upload to GitHub
cd /d "%~dp0"
where git >nul 2>nul
if errorlevel 1 (
  echo Git is not installed. Download it from https://git-scm.com/download/win and run this file again.
  pause
  exit /b 1
)
if not exist .git git init
git add -A
git commit -m "Luxurus Client" 
git branch -M main
git remote remove origin >nul 2>nul
git remote add origin https://github.com/minorkins1337-boop/luxus.git
echo.
echo Pushing to GitHub. A browser window may open to sign in - confirm it.
git push -u origin main
if errorlevel 1 (
  echo.
  echo Push failed. Check that you are signed in to GitHub, then run this file again.
  pause
  exit /b 1
)
echo.
echo Done: https://github.com/minorkins1337-boop/luxus
pause
