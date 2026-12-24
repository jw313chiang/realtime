import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = PKG.version;

function loadSvg(filename) {
  return fs
    .readFileSync(path.join(ROOT, 'docs', 'images', filename), 'utf8')
    .replace(/^\s*<\?xml[\s\S]*?\?>\s*/i, '')
    .trim();
}

const svg01 = loadSvg('01-install-steps.svg');
const svg02 = loadSvg('02-popup-capture.svg');
const svg03 = loadSvg('03-sidepanel-bulletin.svg');
const svg04 = loadSvg('04-attachments-autofill.svg');
const svg05 = loadSvg('05-calendar-export.svg');

const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>南新公佈欄與行事曆小幫手 — 完整圖文操作安裝說明書（v${VERSION}）</title>
  <style>
    :root {
      --bg: #f4f7fb;
      --card: #ffffff;
      --border: #dce5f0;
      --text: #162436;
      --muted: #52657d;
      --primary: #1d5fd1;
      --accent: #0f8a5f;
      --warn-bg: #fffbeb;
      --warn-bd: #fcd34d;
      --info-bg: #eff6ff;
      --info-bd: #bfdbfe;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Noto Sans TC", "Microsoft JhengHei", "PingFang TC", -apple-system, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.7;
      font-size: clamp(14px, 1.05vw, 15.5px);
    }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 30;
      background: rgba(255, 255, 255, 0.96);
      backdrop-filter: blur(8px);
      border-top: 3px solid var(--primary);
      border-bottom: 1px solid var(--border);
      padding: 11px 20px;
    }
    .topbar-inner {
      max-width: 1040px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .brand { font-weight: 800; font-size: clamp(14.5px, 1.25vw, 16.5px); color: var(--primary); }
    .nav-links { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
    .nav-links a {
      color: var(--muted);
      text-decoration: none;
      font-size: 13px;
      font-weight: 600;
      padding: 5px 9px;
      border-radius: 6px;
    }
    .nav-links a:hover { background: var(--info-bg); color: var(--primary); }
    .btn-print {
      border: none;
      background: var(--accent);
      color: #fff;
      font-family: inherit;
      font-size: 13px;
      font-weight: 700;
      padding: 7px 14px;
      border-radius: 8px;
      cursor: pointer;
    }
    .btn-print:hover { background: #0b704c; }
    .container {
      max-width: 1040px;
      margin: 24px auto 48px;
      padding: 0 18px;
      display: flex;
      flex-direction: column;
      gap: 22px;
    }
    .hero {
      background: linear-gradient(135deg, #1d5fd1 0%, #0f8a5f 100%);
      color: #ffffff;
      border-radius: 16px;
      padding: 28px 30px;
    }
    .hero h1 { margin: 0 0 8px; font-size: clamp(20px, 2.2vw, 27px); line-height: 1.3; }
    .hero p { margin: 0 0 14px; opacity: 0.95; font-size: clamp(14px, 1.1vw, 15.5px); }
    .badges { display: flex; gap: 8px; flex-wrap: wrap; }
    .badge {
      background: rgba(255, 255, 255, 0.18);
      border: 1px solid rgba(255, 255, 255, 0.35);
      padding: 4px 11px;
      border-radius: 999px;
      font-size: 12.5px;
      font-weight: 700;
    }
    .section {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 24px 26px;
      box-shadow: 0 2px 6px rgba(15, 23, 42, 0.04);
      scroll-margin-top: 76px;
    }
    .section h2 {
      margin: 0 0 14px;
      font-size: clamp(17.5px, 1.6vw, 21px);
      padding-bottom: 10px;
      border-bottom: 2px solid #edf2f7;
      color: var(--text);
    }
    .section h3 { margin: 18px 0 8px; font-size: 16px; color: var(--primary); }
    .diagram-box {
      margin: 14px 0 18px;
      border: 1px solid var(--border);
      border-radius: 12px;
      overflow-x: auto;
      background: #f8fafc;
      padding: 8px;
    }
    .diagram-box svg { display: block; width: 100%; height: auto; min-width: 640px; }
    .callout {
      padding: 12px 15px;
      border-radius: 10px;
      margin: 12px 0;
      font-size: 14px;
    }
    .callout.info { background: var(--info-bg); border: 1px solid var(--info-bd); color: #1e3a8a; }
    .callout.warn { background: var(--warn-bg); border: 1px solid var(--warn-bd); color: #854d0e; }
    .callout.safe { background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; }
    .table-wrap { overflow-x: auto; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin: 12px 0;
      font-size: 14px;
    }
    th, td {
      border: 1px solid var(--border);
      padding: 9px 12px;
      text-align: left;
      vertical-align: top;
    }
    th { background: #f1f5f9; font-weight: 700; }
    ol, ul { padding-left: 22px; margin: 8px 0; }
    li { margin-bottom: 6px; }
    code {
      background: #edf2f7;
      padding: 2px 6px;
      border-radius: 5px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 13px;
      color: #0f3d8a;
    }
    details {
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 10px 14px;
      margin-bottom: 10px;
      background: #fafcff;
    }
    summary { cursor: pointer; font-weight: 700; color: var(--text); }
    details p { margin: 8px 0 2px; color: var(--muted); }
    footer {
      text-align: center;
      color: var(--muted);
      font-size: 13px;
      padding: 14px;
      font-weight: 600;
    }
    @media print {
      @page { margin: 14mm; }
      body { background: #ffffff; font-size: 12px; line-height: 1.6; }
      .topbar { display: none !important; }
      .container { margin: 0; max-width: 100%; padding: 0; gap: 12px; }
      .section { box-shadow: none; break-inside: avoid; page-break-inside: avoid; padding: 14px 16px; }
      .diagram-box svg { min-width: 0; }
      details { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand">📢 南新公佈欄與行事曆小幫手 v${VERSION}</div>
      <nav class="nav-links">
        <a href="#editions">版本選擇</a>
        <a href="#portable">免安裝版</a>
        <a href="#install">擴充功能安裝</a>
        <a href="#popup">彈出視窗</a>
        <a href="#bulletin">公佈欄轉貼</a>
        <a href="#attachments">附件下載</a>
        <a href="#calendar">個人行事曆</a>
        <a href="#faq">FAQ</a>
        <button class="btn-print" onclick="window.print()">🖨️ 列印／另存 PDF</button>
      </nav>
    </div>
  </header>

  <main class="container">
    <section class="hero">
      <h1>南新公佈欄與行事曆小幫手 — 完整圖文操作安裝說明書</h1>
      <p>專為嘉義縣太保市南新國民小學（www.nsps.cyc.edu.tw）各處室承辦人與教職員設計：提供「免安裝跨平台版」與「Chrome / Edge 擴充功能版」，100% 本機離線整理公文、下載 Future 文書處理附件、轉貼校網公佈欄並匯入個人行事曆。</p>
      <div class="badges">
        <span class="badge">統一版本 v${VERSION}</span>
        <span class="badge">開發設計：嘉義縣南新國小 江文政</span>
        <span class="badge">100% 本機離線・零外部 CDN</span>
        <span class="badge">僅預填・絕不自動送出</span>
      </div>
    </section>

    <section id="editions" class="section">
      <h2>1. 版本選擇：免安裝跨平台版 vs. Chrome / Edge 擴充功能版</h2>
      <p>兩個版本共用同一套通過自動化測試的核心解析引擎，請依您的裝置與使用習慣選用：</p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>比較項目</th>
              <th>🌐 免安裝跨平台版（單一 HTML 檔）</th>
              <th>🧩 Chrome / Edge 擴充功能版</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>檔案位置</strong></td>
              <td><code>web/南新公佈欄小幫手_免安裝版.html</code>（同步於根目錄 <code>index.html</code>）</td>
              <td>專案內的 <code>extension/</code> 資料夾</td>
            </tr>
            <tr>
              <td><strong>支援裝置</strong></td>
              <td>Windows、macOS、iPhone、iPad、Android、Chromebook（任意瀏覽器）</td>
              <td>Windows / macOS / Chromebook 桌面版 Chrome 或 Edge</td>
            </tr>
            <tr>
              <td><strong>安裝方式</strong></td>
              <td><strong>完全免安裝</strong>，雙擊開啟或透過 LINE／Email 直接分享即可用</td>
              <td>於瀏覽器開啟「開發人員模式」載入 <code>extension</code> 資料夾</td>
            </tr>
            <tr>
              <td><strong>輸入來源</strong></td>
              <td>拖曳 <code>.pdf</code>（本文pdf）/ <code>.di</code> / <code>.odt</code> / <code>.docx</code> / <code>.html</code> / <code>.txt</code>、剪貼簿貼上、公文頁內擷取書籤／F12 指令</td>
              <td>一鍵擷取當前分頁、右鍵選單、<code>Alt+Shift+N</code>、跨視窗選 <code>🪟 [彈出視窗]</code></td>
            </tr>
            <tr>
              <td><strong>Future 文書處理附件</strong></td>
              <td>內建「<strong>⚡ 南新公文擷取＆附件下載</strong>」書籤／F12 指令，穿透公文 <code>iframe</code> 並批次點擊下載文稿總管附件</td>
              <td><strong>原生掃描「文稿總管」附件樹並一鍵批次下載</strong>（<code>附件1</code>、<code>本文pdf</code>）</td>
            </tr>
            <tr>
              <td><strong>公佈欄與列印</strong></td>
              <td>固定底部操作列「📑 複製含排版」＋ <strong>🖨️ 標楷體列印</strong></td>
              <td><strong>一鍵自動跨分頁預填南新 <code>tadnews</code> 標題、標籤、CKEditor 與附件</strong></td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="callout safe">
        🔒 <strong>資安與隱私保證</strong>：雙版本皆為 <strong>100% 本機離線運算、零外部 CDN 連線</strong>，公文與行政資料絕不上傳任何外部伺服器，絕不儲存帳密，預設隱藏承辦人個資與內網網址。
      </div>
    </section>

    <section id="portable" class="section">
      <h2>2. 免安裝跨平台版：如何取用 Future 公文系統與附件？</h2>
      <p>由於瀏覽器資安沙盒限制，一般獨立網頁無法自動跨視窗偷讀隔壁已登入的公文系統；免安裝版特別內建 <strong>3 種免安裝公文與附件取用路徑</strong>：</p>
      <ol>
        <li><strong>方法 A｜直接下載公文檔拖入虛線框（最簡單、免設定）</strong>：
          <ul>
            <li>在公文右側「<strong>文稿總管</strong>」點一下 <code>本文pdf</code>（或匯出 <code>.di</code> / <code>.odt</code> / <code>.docx</code>）與 <code>附件1</code> 下載到電腦。</li>
            <li>把 <code>本文pdf</code> 直接拖進免安裝版左側 📂 虛線框，即自動在本機拆解主旨、說明與民國年日期；下載好的附件等一下直接拖到南新公佈欄上傳！</li>
          </ul>
        </li>
        <li><strong>方法 B｜免安裝「公文頁內擷取＆批次下載附件」小工具（穿透 iframe + 自動點附件）</strong>：
          <ul>
            <li><strong>有書籤列的一般視窗</strong>：把免安裝版頁面上的 <strong>「⚡ 南新公文擷取＆附件下載」</strong> 拖到書籤列，在公文頁點一下該書籤，公文右上角即會跳出迷你面板，一鍵穿透 <code>iframe</code> 抓出公文全文並批次點擊下載文稿總管附件！</li>
            <li><strong>無工具列的公文彈出視窗</strong>：點免安裝版上的 <strong>「📋 複製公文擷取指令」</strong> → 切到公文彈出視窗按鍵盤 <code>F12</code>（切到 Console／主控台）貼上按 Enter，同樣會跳出全文複製與附件批次下載面板。</li>
          </ul>
        </li>
        <li><strong>方法 C｜滑鼠點進「公文內文區」再全選複製</strong>：
          <ul>
            <li>因為公文內文包在獨立 <code>iframe</code> 框架裡，請先<strong>在公文正中央「主旨／說明」文字上點一下滑鼠左鍵</strong>，再按 <code>Ctrl+A</code> → <code>Ctrl+C</code>，回免安裝版點「📋 從剪貼簿一鍵貼上並解析」。</li>
          </ul>
        </li>
      </ol>
      <div class="callout info">
        💡 <strong>日常大量處理公文推薦</strong>：若電腦可載入 Chrome / Edge 擴充功能，安裝同專案 <code>extension/</code> 版即可在無工具列公文彈出視窗按滑鼠右鍵或 <code>Alt+Shift+N</code> 全自動擷取、批次下載附件並自動預填南新公佈欄！
      </div>
    </section>

    <section id="install" class="section">
      <h2>3. Chrome / Edge 擴充功能版四步驟安裝與日後更新</h2>
      <div class="diagram-box">${svg01}</div>
      <h3>步驟 1｜下載並解壓縮檔案</h3>
      <ol>
        <li>開啟專案網址：<code>https://github.com/jw313chiang/realtime</code>，點右上角 <strong><code>&lt;&gt; Code</code> → <code>Download ZIP</code></strong>。</li>
        <li>將 <code>realtime-main.zip</code> <strong>完整解壓縮</strong>至固定資料夾（例如 <code>文件\\南新公佈欄小幫手\\</code>）。</li>
      </ol>
      <div class="callout warn">
        ⚠️ <strong>新手防呆提醒</strong>：請勿直接點進未解壓縮的 <code>.zip</code> 檔，安裝後也請勿刪除或移動該資料夾，否則擴充功能會無法載入。
      </div>
      <h3>步驟 2｜開啟「開發人員模式」並載入 <code>extension</code> 子資料夾</h3>
      <ol>
        <li>Chrome 輸入 <code>chrome://extensions/</code>（Edge 輸入 <code>edge://extensions/</code>），打開 <strong>「開發人員模式」</strong>。</li>
        <li>點擊 <strong>「載入未封裝項目」</strong>，點進解壓縮後的 <code>realtime-main</code>，選擇裡面的 <strong><code>extension</code></strong> 子資料夾。</li>
        <li>確認畫面上出現 <strong>「南新公佈欄與行事曆小幫手 v${VERSION}」</strong> 卡片且無錯誤訊息。</li>
        <li>點擊瀏覽器右上角拼圖（🧩）將小幫手 <strong>釘選（📌）</strong> 到工具列。</li>
      </ol>
      <h3>日後更新版本（偏好設定自動保留）</h3>
      <p>重新下載 ZIP 覆蓋原資料夾（或執行 <code>git pull</code>），再到 <code>chrome://extensions/</code> 按卡片右下角的 <strong>重新載入（🔄）</strong> 即可更新至 <code>v${VERSION}</code>，既有的排版與隱私偏好設定會自動保留不重置。</p>
    </section>

    <section id="popup" class="section">
      <h2>4. 公文「無工具列彈出視窗」三種擷取攻略</h2>
      <div class="diagram-box">${svg02}</div>
      <p>台灣公文系統（如 Future 文書處理）點開公文時常彈出沒有工具列的新視窗，請任選以下三種方式之一：</p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>方式</th>
              <th>操作步驟</th>
              <th>適用情境</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td><strong>方式一（最推薦）</strong></td>
              <td>在公文彈出視窗內 <strong>按滑鼠右鍵</strong> → 點選 <strong>「擷取整頁內容 → 南新公佈欄／行事曆小幫手」</strong>（或先反白再選「擷取選取文字」）</td>
              <td>最直覺，會自動彈出獨立小幫手視窗並直接完成解析</td>
            </tr>
            <tr>
              <td><strong>方式二（快捷鍵）</strong></td>
              <td>在公文彈出視窗內直接按 <code>Alt + Shift + N</code></td>
              <td>網頁禁用右鍵或連續處理多份公文</td>
            </tr>
            <tr>
              <td><strong>方式三（跨視窗挑選）</strong></td>
              <td>保持公文視窗開啟，回到主視窗側邊欄於上方「來源：」下拉選單挑選 <code>🪟 [彈出視窗]</code> 再按「⚡ 擷取選定分頁／視窗」</td>
              <td>雙螢幕或並排作業（預設「自動」會追蹤最新切換分頁）</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="callout info">
        📄 <strong>遇到內嵌 PDF 公文？</strong> 在 PDF 內按 <code>Ctrl+A</code> → <code>Ctrl+C</code>，點小幫手上方 <strong>「貼上」</strong> 按鈕貼入解析，一樣 100% 本機處理。
      </div>
    </section>

    <section id="bulletin" class="section">
      <h2>5. 「📢 公佈欄轉貼」介面導覽、排版與資安防護</h2>
      <div class="diagram-box">${svg03}</div>
      <p>頂部 <strong>① 擷取公文 → ② 公佈欄排版 → ③ 匯入行事曆</strong> 三步驟進度條會隨進度自動打勾，系統亦會自動推薦南新國小 <code>tadnews</code> 分類標籤與承辦處室。</p>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>開關項目</th>
              <th>預設</th>
              <th>功能說明</th>
            </tr>
          </thead>
          <tbody>
            <tr><td><strong>精簡主旨套語</strong></td><td>開啟 ✅</td><td>自動移除「函轉／檢送／有關…請查照」等公文套語</td></tr>
            <tr><td><strong>顯示發文機關</strong></td><td>開啟 ✅</td><td>於內文頂部列出發文機關</td></tr>
            <tr><td><strong>顯示發文字號</strong></td><td>關閉 ⬜</td><td>視需要勾選顯示發文字號與發文日期</td></tr>
            <tr><td><strong>內文含時間摘要</strong></td><td>開啟 ✅</td><td>自動將勾選的重要活動日期整理為「重要時間提醒」</td></tr>
            <tr><td><strong>顯示附件提醒</strong></td><td>開啟 ✅</td><td>於內文提示附件清單，提醒點選下方下載</td></tr>
            <tr><td><strong>附上來源網址</strong></td><td>自動判斷</td><td>外部公開頁自動開啟；<strong>內網／公文系統網址預設自動關閉</strong></td></tr>
            <tr><td><strong>顯示承辦個資</strong></td><td>關閉 ⬜</td><td><strong>預設隱藏</strong>承辦人姓名、電話、Email 與地址，保護個資</td></tr>
          </tbody>
        </table>
      </div>
      <p>提供 <strong>校網標準／簡潔轉知／完整原文</strong> 三種範本，標題與預覽區皆可直接點選微調字句。</p>
    </section>

    <section id="attachments" class="section">
      <h2>6. Future 文書處理附件下載與自動帶入上傳欄</h2>
      <div class="diagram-box">${svg04}</div>
      <p>針對 <strong>Future 文書處理系統</strong> 深度整合：自動掃描右側「<strong>文稿總管</strong>」（<code>RadTreeView_Manage</code>）的附件樹狀節點（<code>附件1</code>、<code>參考附件</code>、<code>本文pdf</code>），同時自動過濾系統頂部的「操作手冊／跨平台元件」雜訊。</p>
      <ol>
        <li><strong>批次下載附件</strong>：在附件卡片勾選項目後點 <strong>「📥 下載已勾選附件」</strong>，已觸發項目會顯示 <code>✓ 已下載</code>；網址型附件自動歸類至 <code>下載/南新公佈欄附件/&lt;公告簡稱&gt;/</code>，文稿總管節點則在原公文頁以原生點擊觸發下載。</li>
        <li><strong>一鍵預填南新公佈欄</strong>：先點右上角 <strong>「南新發文頁 ↗」</strong> 登入 <code>tadnews/post.php</code>，再點底部固定操作列綠色 <strong>「✨ 一鍵填入南新公佈欄」</strong>，自動跨分頁填入標題、標籤、CKEditor 排版內文與（網址型）附件。</li>
        <li><strong>人工確認送出</strong>：最後由承辦人確認處室與附件無誤後親自發布，工具絕不自動送出。</li>
      </ol>
      <div class="callout info">
        🔍 <strong>內建去敏診斷工具</strong>：若日後公文系統改版造成附件偵測異常，附件卡片內建 <strong>「複製去敏結構」</strong> 按鈕，僅擷取 DOM 骨架並自動過濾機密內文，方便開發者快速定位修補。
      </div>
    </section>

    <section id="calendar" class="section">
      <h2>7. 「📅 加入行事曆」民國年日期偵測與匯入教學</h2>
      <div class="diagram-box">${svg05}</div>
      <ul>
        <li><strong>台灣公務日期全支援</strong>：自動辨識民國年（如 <code>115年12月30日</code>、<code>115.12.30</code>、全形數字 <code>１１５年</code>）、西元年、日期區間、上下午／24 小時制與地點，並自動取消「發文日期」的預設勾選。</li>
        <li><strong>兩種個人行事曆匯入</strong>：底部固定操作列提供 <strong>「📥 下載 .ics 檔」</strong>（含 <code>Asia/Taipei</code> 時區，Apple／Outlook／Google 通用）與 <strong>「📅 開啟 Google 日曆」</strong> 預填視窗。</li>
      </ul>
    </section>

    <section id="faq" class="section">
      <h2>8. 常見問題排查（FAQ）</h2>
      <details>
        <summary>Q1：載入未封裝項目時顯示「遺失 manifest.json」？</summary>
        <p>請點進解壓縮後的 <code>realtime-main</code> 資料夾裡面，選擇包含 <code>manifest.json</code> 的 <strong><code>extension</code></strong> 子資料夾即可。</p>
      </details>
      <details>
        <summary>Q2：彈出的公文視窗看不到工具列上的小幫手圖示？</summary>
        <p>請在公文視窗內直接按右鍵選擇「擷取整頁內容 → 南新公佈欄／行事曆小幫手」，或按快捷鍵 <code>Alt + Shift + N</code>，系統會自動彈出獨立小幫手視窗。</p>
      </details>
      <details>
        <summary>Q3：為什麼公文附件一直偵測到操作手冊或沒反應？</summary>
        <p>請確認已更新至 <strong>v${VERSION}</strong>，且下載時<strong>尚未關閉原公文彈出視窗</strong>；若瀏覽器提示「是否允許下載多個檔案」，請點選「允許」。</p>
      </details>
      <details>
        <summary>Q4：無法安裝外掛的電腦或手機怎麼使用？</summary>
        <p>請改用 <code>web/南新公佈欄小幫手_免安裝版.html</code> 單檔免安裝版，支援剪貼簿貼上與拖曳 <code>.docx</code>／<code>.html</code>／<code>.txt</code>，免安裝且 100% 離線運作。</p>
      </details>
      <details>
        <summary>Q5：這套工具會把校內公文上傳到外部雲端嗎？</summary>
        <p>完全不會。兩個版本皆為 100% 本機瀏覽器離線解析、零外部 CDN，且不儲存任何帳號密碼。</p>
      </details>
    </section>
  </main>

  <footer>
    開發設計：嘉義縣南新國小 江文政 ｜ 南新公佈欄與行事曆小幫手 v${VERSION}（100% 本機離線・離線可列印圖文說明書）
  </footer>
</body>
</html>
`;

const outPath = path.join(ROOT, 'docs', '操作安裝說明書.html');
fs.writeFileSync(outPath, html, 'utf8');
console.log(`Built standalone printable manual v${VERSION}:`);
console.log(` - ${outPath} (${html.length} bytes)`);
