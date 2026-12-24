@echo off
chcp 65001 >nul
setlocal

echo ========================================================
echo   南新公佈欄與行事曆小幫手 — 一鍵下載／更新工具
echo   開發設計：嘉義縣南新國小 江文政
echo ========================================================
echo.

set "BASE_DIR=%~dp0"
set "TARGET_DIR=%BASE_DIR%extension"

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ErrorActionPreference = 'Stop';" ^
  "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12;" ^
  "$releaseUrl = 'https://github.com/jw313chiang/realtime/releases/latest/download/nsps-assistant-extension.zip';" ^
  "$mainUrl = 'https://github.com/jw313chiang/realtime/archive/refs/heads/main.zip';" ^
  "$tmpZip = Join-Path $env:TEMP ('nsps_assistant_' + [Guid]::NewGuid().ToString('N') + '.zip');" ^
  "$tmpExtract = Join-Path $env:TEMP ('nsps_assistant_' + [Guid]::NewGuid().ToString('N'));" ^
  "$targetDir = '%TARGET_DIR%';" ^
  "try {" ^
  "  Write-Host '[1/3] 正在從 GitHub 下載最新版擴充功能...' -ForegroundColor Cyan;" ^
  "  $fromRelease = $true;" ^
  "  try {" ^
  "    Invoke-WebRequest -Uri $releaseUrl -OutFile $tmpZip -UseBasicParsing;" ^
  "  } catch {" ^
  "    Write-Host '      找不到 Release 檔案，自動改用 main 分支下載...' -ForegroundColor Yellow;" ^
  "    $fromRelease = $false;" ^
  "    Invoke-WebRequest -Uri $mainUrl -OutFile $tmpZip -UseBasicParsing;" ^
  "  }" ^
  "  Write-Host '[2/3] 正在解壓縮檔案...' -ForegroundColor Cyan;" ^
  "  Expand-Archive -Path $tmpZip -DestinationPath $tmpExtract -Force;" ^
  "  if ($fromRelease) {" ^
  "    $srcDir = $tmpExtract;" ^
  "  } else {" ^
  "    $srcDir = Join-Path $tmpExtract 'realtime-main\extension';" ^
  "  }" ^
  "  if (-not (Test-Path (Join-Path $srcDir 'manifest.json'))) {" ^
  "    throw '下載的壓縮檔中找不到 manifest.json，請稍後重試。';" ^
  "  }" ^
  "  Write-Host ('[3/3] 正在同步更新至資料夾：' + $targetDir) -ForegroundColor Cyan;" ^
  "  if (-not (Test-Path $targetDir)) { New-Item -ItemType Directory -Path $targetDir -Force | Out-Null }" ^
  "  Copy-Item -Path (Join-Path $srcDir '*') -Destination $targetDir -Recurse -Force;" ^
  "  $manifest = Get-Content (Join-Path $targetDir 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json;" ^
  "  Write-Host '';" ^
  "  Write-Host ('完成！目前已更新為最新版本：v' + $manifest.version) -ForegroundColor Green;" ^
  "  Write-Host ('擴充功能資料夾位置：' + $targetDir) -ForegroundColor White;" ^
  "} finally {" ^
  "  if (Test-Path $tmpZip) { Remove-Item $tmpZip -Force -ErrorAction SilentlyContinue }" ^
  "  if (Test-Path $tmpExtract) { Remove-Item $tmpExtract -Recurse -Force -ErrorAction SilentlyContinue }" ^
  "}"

if errorlevel 1 (
  echo.
  echo [錯誤] 下載或更新失敗，請檢查網路連線是否可連上 github.com。
  echo.
  pause
  exit /b 1
)

echo.
echo 下一步：
echo  - 首次安裝：開啟 chrome://extensions/ 開啟「開發人員模式」→「載入未封裝項目」→ 選擇上方的 extension 資料夾
echo  - 日後更新：開啟 chrome://extensions/ → 點擊本擴充功能卡片右下角的「重新載入（🔄）」即可！
echo.
pause
