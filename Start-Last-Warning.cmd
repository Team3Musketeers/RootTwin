@echo off
setlocal
cd /d "%~dp0"
py -3.11 -V >nul 2>&1
if not errorlevel 1 (
  py -3.11 demo.py %*
) else (
  py -3 -V >nul 2>&1
  if not errorlevel 1 (
    py -3 demo.py %*
  ) else (
    python demo.py %*
  )
)
if errorlevel 1 (
  echo Check Python 3.11 and Node.js 22 or 24. See docs\LAST_WARNING.md.
  pause
  exit /b 1
)
exit /b 0
