@echo off
setlocal
cd /d "%~dp0"
title Lohnkonto Service

echo.
echo  ============================================
echo   Lohnkonto Service
echo  ============================================
echo.

REM --- Pruefen, ob Node.js installiert ist ---
where node >nul 2>nul
if errorlevel 1 (
    echo  [FEHLER] Node.js wurde nicht gefunden.
    echo.
    echo  Bitte installiere Node.js ^(Version 18 oder neuer^):
    echo  https://nodejs.org/
    echo.
    pause
    exit /b 1
)

REM --- Abhaengigkeiten installieren, falls noch nicht vorhanden ---
if not exist "node_modules" (
    echo  Erste Ausfuehrung: Abhaengigkeiten werden installiert...
    echo  ^(dauert einen Moment^)
    echo.
    call npm install
    if errorlevel 1 (
        echo.
        echo  [FEHLER] npm install ist fehlgeschlagen.
        pause
        exit /b 1
    )
    echo.
)

echo  Server startet auf http://localhost:3000
echo  Beenden mit Strg+C oder dieses Fenster schliessen.
echo.

REM --- Browser nach 2 Sekunden automatisch oeffnen ---
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:3000"

REM --- Server starten ---
node server.js

pause
