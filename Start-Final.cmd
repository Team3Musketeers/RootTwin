@echo off
call "%~dp0Start-Last-Warning.cmd" --futures %*
exit /b %errorlevel%
