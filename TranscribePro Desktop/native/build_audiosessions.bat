@echo off
call "C:\Program Files (x86)\Microsoft Visual Studio\2019\BuildTools\VC\Auxiliary\Build\vcvars64.bat" || exit /b 1
cd /d "%~dp0"
if exist AudioSessions_new.exe del /F /Q AudioSessions_new.exe
cl /nologo /EHsc /O2 /Fe:AudioSessions_new.exe AudioSessions.cpp ole32.lib oleaut32.lib
if errorlevel 1 exit /b 1
echo BUILD_OK
dir AudioSessions_new.exe
exit /b 0
