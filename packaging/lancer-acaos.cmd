@echo off
rem Lanceur d'acaOS pour Windows. Fichier en CRLF et UTF-8.
rem Pas de bloc entre parentheses : des chemins avec ( ) les casseraient.
chcp 65001 >nul
setlocal
rem VS Code exporte ELECTRON_RUN_AS_NODE=1 : sans ce nettoyage, aucune fenetre.
set "ELECTRON_RUN_AS_NODE="
rem Le point final est requis : "%~dp0" seul finit par \" et casse l'argument.
set "ACAOS_ROOT=%~dp0."
set "RT=%~dp0runtime"
set "MANQUE="
if not exist "%RT%\python\python.exe" set "MANQUE=%MANQUE% [Python 3.12 : runtime\python\python.exe]"
if not exist "%RT%\node\node.exe" set "MANQUE=%MANQUE% [Node.js 22 : runtime\node\node.exe]"
if not exist "%RT%\acaos\acaOS.exe" set "MANQUE=%MANQUE% [application acaOS : runtime\acaos\acaOS.exe]"
if defined MANQUE goto manque
"%RT%\python\python.exe" --version >nul 2>&1
if errorlevel 1 goto python_muet
"%RT%\node\node.exe" --version >nul 2>&1
if errorlevel 1 goto node_muet
rem Le Python embarque s'enregistre lui-meme dans .acaos\python-path : aucun chemin en argument.
"%RT%\python\python.exe" "%ACAOS_ROOT%\lib\acaos\interpreter.py" record >nul 2>&1
if errorlevel 1 goto enregistrement
rem Les outils embarques passent avant ceux de l'ordinateur.
set "PATH=%RT%\python;%RT%\node;%PATH%"
rem Connexion a Claude au premier lancement. La detection ne lit pas le jeton et
rem ne touche pas le reseau : presence de .credentials.json (runtime\acp\connexion.cjs).
rem Sinon, une fenetre a part (Ctrl+C n'y arrete pas ce lanceur) : SDK puis connexion.
"%RT%\node\node.exe" "%RT%\acp\connexion.cjs" etat
if errorlevel 1 start "Connexion à Claude" /wait "%RT%\node\node.exe" "%RT%\acp\connexion.cjs" connexion
set "SANS_CLAUDE="
"%RT%\node\node.exe" "%RT%\acp\connexion.cjs" etat
if errorlevel 1 set "SANS_CLAUDE=1"
rem acaOS demarre dans tous les cas, avec le meme moteur.
start "" "%RT%\acaos\acaOS.exe"
if not defined SANS_CLAUDE exit /b 0
echo.
echo   Claude n'est pas connecté : acaOS s'ouvre quand même, et aucun autre assistant
echo   n'est lancé à sa place. Pour te connecter, relance « Lancer acaOS ».
echo.
pause
exit /b 0

:manque
echo.
echo   acaOS ne peut pas démarrer : il manque des éléments du dossier.
echo   Manquant :%MANQUE%
echo.
echo   Relance acaOS-Setup.exe pour réparer l'installation : tes données sont gardées.
echo.
pause
exit /b 1

:python_muet
echo.
echo   acaOS ne peut pas démarrer : Python 3.12 (runtime\python\python.exe) ne répond pas.
echo   Relance acaOS-Setup.exe pour réparer l'installation : tes données sont gardées.
echo.
pause
exit /b 1

:node_muet
echo.
echo   acaOS ne peut pas démarrer : Node.js 22 (runtime\node\node.exe) ne répond pas.
echo   Relance acaOS-Setup.exe pour réparer l'installation : tes données sont gardées.
echo.
pause
exit /b 1

:enregistrement
echo.
echo   acaOS ne peut pas démarrer : impossible d'écrire .acaos\python-path
echo   dans le dossier d'installation.
echo   Relance acaOS-Setup.exe pour réparer l'installation : tes données sont gardées.
echo.
pause
exit /b 1
