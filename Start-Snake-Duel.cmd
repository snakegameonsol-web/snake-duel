@echo off
setlocal EnableExtensions
set "ROOT=%~dp0"
if not exist "%ROOT%server\server.js" set "ROOT=%~dp0Snake-Duel-Test\"
if not exist "%ROOT%index.html" goto missing
if not exist "%ROOT%game.js" goto missing
if not exist "%ROOT%supabase-config.js" goto missing
pushd "%ROOT%server" || goto missing
if not exist "server.js" goto missing
if not exist "package.json" goto missing
if not exist "package-lock.json" goto missing
node -e "if(require('./package.json').name!=='snake-duel-match-server')process.exit(1); require('node:sqlite')" --no-warnings || goto invalid
for %%M in (otpauth geoip-lite qrcode) do if not exist "node_modules\%%M\package.json" goto install
if not exist "node_modules\ws\package.json" goto install
if exist "node_modules\@supabase\supabase-js\dist\umd\supabase.js" goto run
:install
echo Installing Snake Duel dependencies...
call npm ci --prefix "%CD%" --omit=dev --ignore-scripts --no-audit --no-fund
if errorlevel 1 goto failed
:run
set "PORT=10000"
set "SNAKE_LOCAL=1"
echo Keep this window open while playing. Press Ctrl+C to stop.
node --disable-warning=ExperimentalWarning "%CD%\server.js"
if errorlevel 1 goto failed
popd
exit /b 0
:missing
echo Extract the entire ZIP, then run Start-Snake-Duel.cmd inside the extracted folder.
goto failed
:invalid
echo Check the project folder and install Node.js 22.19 or newer.
:failed
echo Snake Duel could not start. See the error above.
pause
exit /b 1
