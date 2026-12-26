@echo off
call "%~dp0Start-Last-Warning.cmd" --room %*
exit /b %errorlevel%
