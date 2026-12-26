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
const svg06 = loadSvg('06-v4-scenario-tabs.svg');
const svg07 = loadSvg('07-v4-step-guide.svg');
const svg08 = loadSvg('08-v4-decision-opinions.svg');

const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>校務快轉 — 完整圖文操作安裝說明書（v${VERSION}）</title>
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
      <div class="brand">📢 校務快轉 v${VERSION}</div>
      <nav class="nav-links">
        <a href="#install">四步驟安裝</a>
        <a href="#pin">最上層置頂</a>
        <a href="#popup">彈出視窗</a>
        <a href="#bulletin">公佈欄轉貼</a>
        <a href="#attachments">附件下載</a>
        <a href="#calendar">個人行事曆</a>
        <a href="#sign-template">簽辦範本</a>
        <a href="#batch-archive">批次歸檔</a>
        <a href="#wcag-email">無障礙／轉寄</a>
        <a href="#selector-health">健康檢查</a>
        <a href="#v4-features">v4.0 新功能</a>
        <a href="#faq">FAQ</a>
        <button class="btn-print" onclick="window.print()">🖨️ 列印／另存 PDF</button>
      </nav>
    </div>
  </header>

  <main class="container">
    <section class="hero">
      <h1>校務快轉 — 完整圖文操作安裝說明書</h1>
      <p>專為嘉義縣太保市南新國民小學（www.nsps.cyc.edu.tw）各處室承辦人與教職員設計的 Chrome / Edge 擴充功能：支援<strong>全視窗最上層置頂浮動</strong>，100% 本機離線擷取 Future 公文與附件、一鍵預填校網公佈欄並匯入個人行事曆。</p>
      <div class="badges">
        <span class="badge">版本 v${VERSION}</span>
        <span class="badge">開發設計：嘉義縣南新國小 江文政</span>
        <span class="badge">📌 全視窗最上層置頂浮動</span>
        <span class="badge">100% 本機離線・零外部 CDN</span>
        <span class="badge">僅預填・絕不自動送出</span>
      </div>
    </section>

    <section id="install" class="section">
      <h2>1. Chrome / Edge 擴充功能四步驟安裝與日後更新</h2>
      <div class="diagram-box">${svg01}</div>
      <h3>步驟 1｜一鍵下載最新版本（兩種方式任選）</h3>
      <ol>
        <li><strong>方式 A（Windows 一鍵自動更新，最推薦）</strong>：下載 <code>一鍵更新擴充功能.bat</code> 放進固定資料夾（如 <code>文件\\南新公佈欄小幫手\\</code>）並<strong>雙擊執行</strong>，即自動從 GitHub Release 下載並更新 <code>extension\\</code> 資料夾。</li>
        <li><strong>方式 B（直接下載乾淨擴充包 ZIP）</strong>：點擊固定最新版直連網址 <code>https://github.com/jw313chiang/realtime/releases/latest/download/nsps-assistant-extension.zip</code>，解壓縮至固定資料夾。</li>
      </ol>
      <div class="callout warn">
        ⚠️ <strong>新手防呆提醒</strong>：請勿直接點進未解壓縮的 <code>.zip</code> 檔，安裝後也請勿刪除或移動該資料夾，否則擴充功能會無法載入。
      </div>
      <h3>步驟 2｜開啟「開發人員模式」並載入 <code>extension</code> 資料夾</h3>
      <ol>
        <li>Chrome 輸入 <code>chrome://extensions/</code>（Edge 輸入 <code>edge://extensions/</code>），打開 <strong>「開發人員模式」</strong>。</li>
        <li>點擊 <strong>「載入未封裝項目」</strong>，選擇剛剛建立或解壓縮的 <strong><code>extension</code></strong> 資料夾。</li>
        <li>確認畫面上出現 <strong>「校務快轉 v${VERSION}」</strong> 卡片且無錯誤訊息。</li>
        <li>點擊瀏覽器右上角拼圖（🧩）將小幫手 <strong>釘選（📌）</strong> 到工具列。</li>
      </ol>
      <h3>日後一鍵更新版本（偏好設定自動保留）</h3>
      <p>直接雙擊 <code>一鍵更新擴充功能.bat</code>（或重新下載 <code>nsps-assistant-extension.zip</code> 覆蓋），再到 <code>chrome://extensions/</code> 按卡片右下角的 <strong>重新載入（🔄）</strong> 即可更新至 <code>v${VERSION}</code>，既有的排版與隱私偏好設定會自動保留不重置。</p>
    </section>

    <section id="pin" class="section">
      <h2>2. 📌 全視窗「最上層置頂浮動」操作教學</h2>
      <p>為了讓承辦人在 <strong>公文無工具列彈出視窗</strong>、<strong>南新國小發文頁</strong>、<strong>下載資料夾</strong> 與 <strong>Google 日曆</strong> 之間切換時不會被蓋住，新版內建 <strong>Document Picture-in-Picture 作業系統層級最上層置頂模式</strong>：</p>
      <ol>
        <li><strong>一鍵啟動置頂</strong>：點工具列小幫手圖示開啟後，點右上角 <strong>「📌 置頂」</strong>（或上方黃色一鍵置頂提示條）。</li>
        <li><strong>常駐所有視窗最上方</strong>：啟動後無論點選公文彈出視窗、校網發文頁或檔案總管，小幫手都會穩穩留在最上方，且不搶走打字焦點。</li>
        <li><strong>保留背景啟動視窗</strong>：背景啟動視窗會自動縮小至工作列，<strong>請勿手動關閉</strong>（關閉會一併結束置頂視窗）。</li>
        <li><strong>收回原視窗</strong>：再按一次「📌 已置頂」或關閉置頂視窗的 <code>✕</code>，即可安全收回原視窗並保留所有內容。</li>
      </ol>
      <div class="callout info">
        💡 <strong>相容性與側邊欄備選</strong>：原生最上層置頂適用 Chrome / Edge 116+ 桌面版；舊版瀏覽器會自動降級為「相容置頂模式」（下載動作後自動拉回前置，按 <code>Alt+Shift+N</code> 亦可隨時叫出）。若偏好傳統側邊欄，在工具列圖示按右鍵可選擇「改以瀏覽器側邊欄開啟」。
      </div>
      <div class="callout safe">
        🔒 <strong>資安與隱私保證</strong>：100% 本機離線運算、零外部 CDN 連線，公文與行政資料絕不上傳任何外部伺服器，絕不儲存帳密，預設隱藏承辦人個資與內網網址。
      </div>
    </section>

    <section id="popup" class="section">
      <h2>3. 公文「無工具列彈出視窗」三種擷取攻略</h2>
      <div class="diagram-box">${svg02}</div>
      <p>台灣公文系統（如 Future 文書處理）點開公文時常彈出沒有工具列的新視窗，搭配「📌 置頂」模式，請任選以下三種方式之一：</p>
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
              <td>先點小幫手 <strong>「📌 置頂」</strong>，再點一下公文視窗 → 直接在置頂小幫手按 <strong>「⚡ 擷取目前公文／網頁」</strong></td>
              <td>連續處理多份公文、下載附件與貼文一氣呵成</td>
            </tr>
            <tr>
              <td><strong>方式二（右鍵／快捷鍵）</strong></td>
              <td>在公文彈出視窗內按右鍵選 <strong>「擷取整頁內容 → 校務快轉」</strong>，或直接按 <code>Alt + Shift + N</code></td>
              <td>尚未開啟小幫手時，一鍵喚醒並直接完成解析</td>
            </tr>
            <tr>
              <td><strong>方式三（跨視窗挑選）</strong></td>
              <td>在小幫手上方「來源」下拉選單挑選 <code>🪟 [彈出視窗]</code> 再按「⚡ 擷取目前公文／網頁」</td>
              <td>同時開了多份公文視窗、需要精準指定其中一份時</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="callout info">
        📄 <strong>遇到內嵌 PDF 公文？</strong> 在 PDF 內按 <code>Ctrl+A</code> → <code>Ctrl+C</code>，點小幫手上方 <strong>「📋 貼上」</strong> 按鈕貼入解析，一樣 100% 本機處理。
      </div>
    </section>

    <section id="bulletin" class="section">
      <h2>4. 「📢 公佈欄轉貼」介面導覽、排版與資安防護</h2>
      <div class="diagram-box">${svg03}</div>
      <p>頂部 <strong>① 擷取內容 → ② 填表與下載附件 → ③ 加入行事曆</strong> 三步驟進度條會隨進度自動打勾，系統亦會自動推薦南新國小 <code>tadnews</code> 分類標籤與承辦處室。</p>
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
      <h2>5. Future 文書處理附件下載與一鍵預填南新公佈欄</h2>
      <div class="diagram-box">${svg04}</div>
      <p>針對 <strong>Future 文書處理系統</strong> 深度整合：自動掃描右側「<strong>文稿總管</strong>」（<code>RadTreeView_Manage</code>）的附件樹狀節點（<code>附件1</code>、<code>參考附件</code>、<code>本文pdf</code>），同時自動過濾系統頂部的「操作手冊／跨平台元件」雜訊。</p>
      <ol>
        <li><strong>批次下載附件</strong>：在附件卡片勾選項目後點 <strong>「📥 批次下載已勾選附件」</strong>，已觸發項目會顯示 <code>✓ 已下載</code>；網址型附件自動歸類至 <code>下載/南新公佈欄附件/&lt;公告簡稱&gt;/</code>，文稿總管節點則在原公文頁以原生點擊觸發下載。</li>
        <li><strong>一鍵預填南新公佈欄</strong>：先點右上角 <strong>「發文頁 ↗」</strong> 登入 <code>tadnews/post.php</code>，再點底部固定操作列綠色 <strong>「✨ 一鍵填入公佈欄」</strong>，自動跨分頁填入標題、標籤、CKEditor 排版內文與（網址型）附件。</li>
        <li><strong>人工確認送出</strong>：小幫手常駐最上方方便對照附件清單上傳檔案，最後由承辦人確認無誤後親自發布，工具絕不自動送出。</li>
      </ol>
      <div class="callout info">
        🔍 <strong>內建去敏診斷工具</strong>：若日後公文系統改版造成附件偵測異常，頁尾內建 <strong>「🔍 診斷」</strong> 按鈕，僅擷取 DOM 骨架並自動過濾機密內文，方便開發者快速定位修補。
      </div>
    </section>

    <section id="calendar" class="section">
      <h2>6. 「📅 加入行事曆」民國年日期偵測與匯入教學</h2>
      <div class="diagram-box">${svg05}</div>
      <ul>
        <li><strong>台灣公務日期全支援</strong>：自動辨識民國年（如 <code>115年12月30日</code>、<code>115.12.30</code>、全形數字 <code>１１５年</code>）、西元年、日期區間、上下午／24 小時制與地點，並自動取消「發文日期」的預設勾選。</li>
        <li><strong>兩種個人行事曆匯入</strong>：底部固定操作列提供 <strong>「📥 下載 .ics（多平台）」</strong>（含 <code>Asia/Taipei</code> 時區，Apple／Outlook／Google 通用）與 <strong>「📅 加入 Google 日曆」</strong> 預填視窗（於主瀏覽器視窗開啟，不遮擋置頂小幫手）。</li>
      </ul>
    </section>

    <section id="sign-template" class="section">
      <h2>7. ✍ 簽辦範本、會辦敬會、個人檔號預填與編輯器自動填入（只填不送）</h2>
      <ol>
        <li><strong>側邊欄管理範本</strong>：小幫手「<strong>✍ 簽辦範本</strong>」分頁內建 6 種白話常用簽辦範本（例：陳核一般「本案擬依來文辦理，陳請核示。」、會辦「本案擬敬會{單位}表示意見後，再陳請核示。」、存查「本案擬存查備參。」等），支援 <code>{主旨}</code>、<code>{日期}</code>、<code>{單位}</code> 自動替換與自訂範本（儲存於本機 <code>chrome.storage.local</code>）。</li>
        <li><strong>會辦敬會快速勾選</strong>：在嘉義縣公文編輯器左下角面板勾選處室（可點「⚙ 自訂處室」自訂存本機），即時預覽並代入「敬會教務處、會計室」等文字；<strong>不操作系統會辦選單</strong>。</li>
        <li><strong>個人檔號對照表</strong>：於面板展開「🗂 個人檔號對照表」設定各範本對應的檔號分類與保存年限（存本機），套用範本時自動帶入；找不到欄位會顯示對照值並附一鍵複製按鈕。</li>
        <li><strong>自動填入頂層 <code>#擬辦</code> 與原地推薦／送校網（v${VERSION}）</strong>：依 <code>div#主旨</code> 比對本機關鍵字規則自動置頂推薦範本並支援「✨ 一鍵套用推薦」，底部提供「📢 送校網」捷徑直接喚醒預填校網；寫入 <code>#擬辦</code> 保留原有格式節點，已有內容先跳「覆蓋／附加／取消」確認，絕不誤寫唯讀 FKEditor 檢視器。</li>
      </ol>
      <div class="callout warn">
        🛡️ <strong>只填不送原則</strong>：編輯器面板僅協助填寫欄位，絕不自動按儲存、傳送、簽章，亦絕不碰自然人憑證 PIN。
      </div>
    </section>

    <section id="batch-archive" class="section">
      <h2>8. 📦 決行公文批次歸檔核對（三道安全機制）</h2>
      <ol>
        <li><strong>表格內嵌快捷膠囊（v${VERSION}）</strong>：於主辦／受會／會核／決行清單的 <code>FKI_GRID1</code> 每列文號下方直接提供 <strong>送校網</strong>、<strong>轉寄</strong>、<strong>簽辦</strong>（開啟該列編輯器並自動帶出推薦範本），<strong>存檔</strong> 僅於決行頁顯示；查詢列旁附 <strong>🙈 隱藏</strong>、<strong>⚙ 設定</strong>、<strong>目 精簡</strong>、<strong>📋 複製清單</strong> 工具條。</li>
        <li><strong>僅於決行清單頁顯示批次歸檔</strong>：進入嘉義縣公文系統決行分頁（<code>odiscloud.cyhg.gov.tw/USER/USER_LIST_WORK_Commit.aspx</code>）時，右下角顯示 <strong>「📦 批次歸檔核對」</strong>，專讀 <code>FKI_GRID1</code> 主清單表格（主辦／受會／會核分頁不顯示）。</li>
        <li><strong>預設全不勾選 ＋ 即時搜尋 ＋ 只勾如擬</strong>：開啟核對視窗一律不勾選，支援即時搜尋文號／主旨／決行日期；「<strong>只勾如擬</strong>」僅勾選目前顯示列中結案方式／決行結果整句為「如擬」者（子字串不算，若無該欄位則自動停用）。</li>
        <li><strong>二次確認 ＋ 逐件送出不重送</strong>：送出前必經二次確認視窗列出件數與完整文號；確認後逐件點擊對應 <code>FKI_GRID1_ibtnNext</code> 並等待成功回報，逾時未回報列「待確認」絕不自動重送，中途可按停止且已送出不回滾。</li>
      </ol>
      <div class="callout info">
        💡 簽辦範本與批次歸檔架構參考開源專案 <code>cagoooo/tw-school-gongwen-autofill</code>（MIT License），並針對嘉義縣公文系統改寫實作。
      </div>
    </section>

    <section id="wcag-email" class="section">
      <h2>9. ♿ WCAG 無障礙公告 HTML 與 ✉️ 純本機轉寄 Email</h2>
      <ol>
        <li><strong>♿ 複製無障礙 HTML（只複製不發布）</strong>：底部操作列點 <strong>「♿ 複製無障礙 HTML」</strong>，自動產出語意標籤（<code>&lt;article&gt;</code>、<code>&lt;section&gt;</code>、<code>&lt;ul class="list-unstyled"&gt;</code>），附件連結含檔案類型與大小說明，並自動偵測缺少 <code>alt</code> 的圖片補上提醒。</li>
        <li><strong>✉️ 純本機轉寄 Email</strong>：點 <strong>「✉️ 轉寄 Email」</strong> 產生 <code>mailto:</code> 草稿（主旨含文號、速件自動加 <strong>【速件】</strong>，內文含主旨／說明摘要／限辦日期）；可於本機 <code>chrome.storage.local</code> 自訂收件群組，不連網、不自動寄送，由承辦人於信箱確認後親自送出。</li>
      </ol>
    </section>

    <section id="selector-health" class="section">
      <h2>10. 🩺 選擇器健康檢查與改版預警（v${VERSION} 新功能）</h2>
      <ol>
        <li><strong>自動唯讀檢測</strong>：開啟嘉義縣公文編輯器（<code>DocEditorHome</code>）或清單頁（<code>USER_LIST_WORK_*</code>）後，自動唯讀檢查 <code>div#擬辦</code>、<code>div#主旨</code>、<code>FKI_GRID1</code> 表格、<code>ibtnNext</code> 按鈕與簽辦／歸檔面板按鈕，不點擊、不送出、不修改頁面。</li>
        <li><strong>側邊欄三色燈號</strong>：頁尾即時顯示 <strong>🟢 正常</strong>、<strong>🟡 部分失效</strong>、<strong>🔴 主要功能失效</strong> 與上次檢查時間；失效時提示「公文系統可能改版」並可一鍵複製去敏診斷報告（不含文號、主旨、姓名與 Token）回報維修。</li>
      </ol>
    </section>

    <section id="v4-features" class="section">
      <h2>11. ✨ v4.0 新功能（四情境範本、官方步驟引導、批示意見本機快取、主任會辦）</h2>

      <h3>11.1 四情境簽辦範本與關鍵字推薦情境</h3>
      <div class="diagram-box">${svg06}</div>
      <ul>
        <li><strong>四情境分組頁籤</strong>：編輯器簽辦面板依嘉義縣承辦實務分為 <strong>來文存查</strong>、<strong>來文函復</strong>、<strong>紙本來文</strong>、<strong>自創簽稿</strong> 四大情境（共 12 個白話範本），完整保留既有範本與自訂範本不覆蓋。</li>
        <li><strong>關鍵字推薦情境</strong>：依 <code>div#主旨</code> 比對本機關鍵字規則，自動推薦對應範本與所屬情境（含紙本來文與自創簽稿），並支援一鍵帶入個人檔號對照表。</li>
      </ul>

      <h3>11.2 官方步驟引導與 5 項例外引導卡</h3>
      <div class="diagram-box">${svg07}</div>
      <ul>
        <li><strong>編輯器官方 6 步驟進度條</strong>：顯示 <code>簽 → 繕打 → 儲存 → 傳送 → 憑證 PIN → 確定</code>，僅提示目前步驟與下一步，絕不代按任何按鈕，PIN 永遠手動。</li>
        <li><strong>清單頁引導膠囊</strong>：主辦／受會／會核頁提示「開啟公文 → 簽辦」，決行頁提示「傳送至下一關 → 看批示 → 傳送歸檔 → PIN（手動）」，可隨時點 <code>×</code> 暫時隱藏。</li>
        <li><strong>5 項例外引導卡</strong>：內建 <strong>取回作業</strong>（<code>作業 &gt; 傳送取回作業</code>）、<strong>取消決行</strong>、<strong>分類號修正</strong>（文稿點檔號重選）、<strong>檔管退件處理</strong>、<strong>查詢歸檔後公文</strong>（<code>查詢 &gt; 承辦公文查詢</code>）。</li>
      </ul>

      <h3>11.3 批示意見本機快取（決行清單批示與背景預讀）</h3>
      <div class="diagram-box">${svg08}</div>
      <ul>
        <li><strong>最高決策者與各級批示</strong>：決行公文核對視窗以各級簽辦職稱（如 <code>校長：如擬</code>、<code>會計主任：…</code>）呈現批示並自動剝除姓名個資。</li>
        <li><strong>預讀本頁批示與清空重抓</strong>：背景靜默預讀目前頁面尚未快取的決行公文，讀完本頁自動停止，嚴格排除歸檔按鈕。</li>
        <li><strong>「只勾如擬」嚴格比對</strong>：嚴格比對整句為「如擬」；若同件公文任一處室另有額外實質指示，會保守不自動勾選，保留給承辦人親自核對。</li>
      </ul>
      <div class="callout info">
        🔒 <strong>資安聲明補充</strong>：文號與批示意見<strong>僅存於個人瀏覽器本機 <code>chrome.storage.local</code>（上限 200 筆、30 天自動過期）、絕不外傳任何伺服器，且隨時可透過「🗑 清空重抓」清除</strong>。
      </div>

      <h3>11.4 🏛 主任會辦（會辦／核稿兩組範本＋受會頁會辦按鈕）</h3>
      <ul>
        <li><strong>6 項白話主任常用意見</strong>：編輯器簽辦面板新增 <strong>「🏛 主任會辦／核稿」</strong> 頁籤，分 <strong>會辦組</strong>（同意辦理、請依規定辦理、請會相關處室）與 <strong>核稿組</strong>（如擬、陳核後辦理、存查），支援面板自訂增刪並存於本機 <code>chrome.storage.local</code>。</li>
        <li><strong>受會公文頁專屬「會辦」按鈕</strong>：僅於受會公文分頁（<code>USER_LIST_WORK_Support.aspx</code>）列內顯示紫色「會辦」膠囊，點擊開啟編輯頁並自動帶出主任意見頁籤。</li>
        <li><strong>只填不送</strong>：填入意見後絕不自動送出，不提供「填入後自動傳送」選項，傳送與憑證 PIN 永遠由本人手動執行。</li>
      </ul>
    </section>

    <section id="faq" class="section">
      <h2>12. 常見問題排查（FAQ）</h2>
      <details>
        <summary>Q1：為什麼開啟小幫手後還要點一下「📌 置頂」才能浮在最上方？</summary>
        <p>瀏覽器基於防彈窗安全規範，規定作業系統層級的置頂視窗（Document Picture-in-Picture API）必須由使用者實際點擊一次按鈕才能啟動；啟動後即可全程保持在所有視窗最上方。</p>
      </details>
      <details>
        <summary>Q2：為什麼把縮小在工作列的啟動視窗關掉後，置頂小幫手也消失了？</summary>
        <p>這是瀏覽器原生機制：置頂視窗依附於原啟動視窗運作。啟動置頂後背景視窗會自動縮小，請保留在工作列上不要關閉即可。</p>
      </details>
      <details>
        <summary>Q3：載入未封裝項目時顯示「遺失 manifest.json」？</summary>
        <p>請點進解壓縮後的 <code>realtime-main</code> 資料夾裡面，選擇包含 <code>manifest.json</code> 的 <strong><code>extension</code></strong> 子資料夾即可。</p>
      </details>
      <details>
        <summary>Q4：按「批次下載已勾選附件」時，公文附件沒反應？</summary>
        <p>請確認已更新至 <strong>v${VERSION}</strong>，且下載時<strong>尚未關閉原公文彈出視窗</strong>；若瀏覽器提示「是否允許下載多個檔案」，請點選「允許」。</p>
      </details>
      <details>
        <summary>Q5：這套工具會把校內公文上傳到外部雲端嗎？</summary>
        <p>完全不會。本擴充功能為 100% 本機瀏覽器離線解析、零外部 CDN，且不儲存任何帳號密碼。</p>
      </details>
    </section>
  </main>

  <footer>
    開發設計：嘉義縣南新國小 江文政 ｜ 校務快轉 v${VERSION}（100% 本機離線・離線可列印圖文說明書）
  </footer>
</body>
</html>
`;

const outPath = path.join(ROOT, 'docs', '操作安裝說明書.html');
fs.writeFileSync(outPath, html, 'utf8');
console.log(`Built standalone printable manual v${VERSION}:`);
console.log(` - ${outPath} (${html.length} bytes)`);
