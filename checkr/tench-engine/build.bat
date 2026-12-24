@echo off
setlocal
cd /d "%~dp0"
if not exist "..\client\public\engine" mkdir "..\client\public\engine"
emcc src\tench.cpp -std=c++17 -O3 -sWASM=1 -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createTenchModule -sALLOW_MEMORY_GROWTH=1 -sENVIRONMENT=web,worker --no-entry --bind -o ..\client\public\engine\tench.js
if errorlevel 1 exit /b %errorlevel%
echo Built client\public\engine\tench.js and tench.wasm
