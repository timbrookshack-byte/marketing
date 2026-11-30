@echo off
rem ---------------------------------------------------------------------------
rem  Puts the latest version LIVE at shack360marketing.app.
rem
rem  update-portal.cmd rebuilds this machine's copy only. Nothing it does
rem  reaches the live site, which is a distinction that cost a day: the portal
rem  was syncing with an older version of itself for weeks, and the data it was
rem  supposed to be storing was being dropped because the deployed code did not
rem  know about it yet. Run this one when a change should go live.
rem ---------------------------------------------------------------------------
setlocal
cd /d "%~dp0"

rem  npm install rewrites package-lock.json with entries for this machine's
rem  platform, which then blocks the next pull as a local change nobody made on
rem  purpose. Discarding that one file is safe: the next install rewrites it.
git checkout -- package-lock.json 2>nul

echo Fetching the latest version...
git pull origin claude/adoring-lamport-eqxudu || goto :conflict

echo.
echo Installing any new dependencies...
call npm install || goto :failed

echo.
echo ===========================================================================
echo  Updating the database, then deploying. This takes a few minutes.
echo ===========================================================================
echo.

rem  Order matters. The schema creates whole tables and cannot add a column to
rem  a table that already exists; the migrations do only that. Schema first, so
rem  a new table arrives complete and an old one then gets what it is missing.
call npm run cf:push || goto :failed

echo.
echo ===========================================================================
echo  Live at https://shack360marketing.app
echo.
echo  Open the portal and press Sync now. The sync is what fills the new
echo  tables; deploying alone does not backfill anything.
echo ===========================================================================
echo.
pause
goto :eof

:conflict
echo.
echo The pull stopped because files here differ from the repository. The message
echo above names them. If they are files you did not deliberately change, run:
echo.
echo     git checkout -- ^<filename^>
echo.
echo and try again. If you did change them on purpose, say so before discarding.
echo.
pause
goto :eof

:failed
echo.
echo That step failed - the message above says why. Nothing was deployed.
echo.
pause
