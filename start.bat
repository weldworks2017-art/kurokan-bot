@echo off
cd /d "%~dp0"
echo ======================================
echo  くろかん Discord Bot 起動中...
echo  停止するには Ctrl+C を押してください
echo ======================================
:loop
node bot.mjs
echo.
echo Bot が停止しました。3秒後に再起動します...
timeout /t 3 /nobreak
goto loop
