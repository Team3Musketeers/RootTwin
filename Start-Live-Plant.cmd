@echo off
call "%~dp0Start-Last-Warning.cmd" --live %*
exit /b %errorlevel%
