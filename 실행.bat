@echo off
chcp 65001 >nul
cd /d "%~dp0"
start "" "http://127.0.0.1:8765/"
python -m http.server 8765
if errorlevel 1 (
  echo Python이 없어 브라우저로 HTML을 직접 엽니다.
  start "" "%~dp0index.html"
  pause
)
