@echo off
chcp 65001 >nul
title COPIA DE SEGURANCA (nao feche)
where node >nul 2>nul || (echo O Node.js nao esta instalado. Avise o Claude. & pause & exit /b 1)
if not exist "%~dp0copia\node_modules\mongodb" call npm ci --prefix "%~dp0copia" --no-fund --no-audit
node "%~dp0copia\copiar.mjs"
echo.
pause
