import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = PKG.version;

function stripModuleSyntax(code) {
  return code
    .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, '')
    .replace(/^\s*export\s+(?=(?:async\s+)?function|const|let|var|class)/gm, '');
}

const parsersCode = stripModuleSyntax(
  fs.readFileSync(path.join(ROOT, 'extension/lib/parsers.js'), 'utf8')
);
const calendarCode = stripModuleSyntax(
  fs.readFileSync(path.join(ROOT, 'extension/lib/calendar.js'), 'utf8')
);
const formatterCode = stripModuleSyntax(
  fs.readFileSync(path.join(ROOT, 'extension/lib/formatter.js'), 'utf8')
);
const fileReaderCode = stripModuleSyntax(
  fs.readFileSync(path.join(ROOT, 'extension/lib/local-file-reader.js'), 'utf8')
);

const html = `<!DOCTYPE html>
<html lang="zh-TW">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="apple-mobile-web-app-capable" content="yes" />
  <meta name="apple-mobile-web-app-title" content="南新公佈欄小幫手" />
  <meta name="theme-color" content="#1d5fd1" />
  <title>南新公佈欄與行事曆小幫手（免安裝跨平台版 v${VERSION}）</title>
  <style>
    :root {
      --bg: #f1f5f9;
      --surface: #ffffff;
      --surface-muted: #f8fafc;
      --border: #dce5f0;
      --text: #0f172a;
      --text-muted: #52657d;
      --primary: #1d5fd1;
      --primary-hover: #174eb0;
      --primary-soft: #eaf1ff;
      --accent: #0f8a5f;
      --accent-hover: #0b704c;
      --accent-soft: #e6f6ef;
      --danger: #c63636;
      --radius: 12px;
      --shadow: 0 2px 8px rgba(15, 23, 42, 0.05);
    }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "Noto Sans TC", "Microsoft JhengHei", "PingFang TC", sans-serif;
      font-size: clamp(13.5px, 1.02vw, 15px);
      line-height: 1.55;
    }
    .hidden { display: none !important; }

    /* Header */
    .topbar {
      position: sticky;
      top: 0;
      z-index: 30;
      background: rgba(255, 255, 255, 0.96);
      backdrop-filter: blur(8px);
      border-top: 3px solid var(--primary);
      border-bottom: 1px solid var(--border);
      padding: 10px 16px;
    }
    .topbar-inner {
      max-width: 1220px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .brand-logo {
      width: 36px;
      height: 36px;
      border-radius: 9px;
      background: linear-gradient(135deg, #1d5fd1, #0f8a5f);
      color: #fff;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 18px;
      flex-shrink: 0;
    }
    .brand-title-row {
      display: flex;
      align-items: center;
      gap: 7px;
      flex-wrap: wrap;
    }
    .brand h1 {
      margin: 0;
      font-size: clamp(15.5px, 1.45vw, 19px);
      font-weight: 800;
    }
    .version-pill {
      font-size: 11px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--primary-soft);
      color: var(--primary);
      border: 1px solid #c9dcfb;
    }
    .brand-sub {
      margin: 1px 0 0;
      font-size: clamp(11.5px, 0.9vw, 12.5px);
      color: var(--accent);
      font-weight: 600;
    }
    .topbar-actions {
      display: flex;
      align-items: center;
      gap: 7px;
      flex-wrap: wrap;
    }
    .link-btn {
      font-size: 12.5px;
      font-weight: 700;
      color: var(--primary);
      text-decoration: none;
      padding: 7px 12px;
      border-radius: 8px;
      background: var(--primary-soft);
      border: 1px solid transparent;
      white-space: nowrap;
      cursor: pointer;
      font-family: inherit;
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .link-btn:hover { background: #dce8ff; }
    .link-btn-muted {
      background: var(--surface-muted);
      color: var(--text-muted);
      border-color: var(--border);
    }
    .link-btn-muted:hover {
      background: #e8eef6;
      color: var(--text);
    }

    /* Container & Stepper */
    .container {
      max-width: 1220px;
      margin: 16px auto 16px;
      padding: 0 16px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .stepper {
      list-style: none;
      margin: 0;
      padding: 9px 14px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      overflow-x: auto;
      font-size: clamp(12px, 0.95vw, 13px);
    }
    .step {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: var(--text-muted);
      font-weight: 700;
      white-space: nowrap;
    }
    .step-num {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 21px;
      height: 21px;
      border-radius: 50%;
      background: #dce5f0;
      color: #475569;
      font-size: 11.5px;
      font-weight: 800;
    }
    .step.active { color: var(--primary); }
    .step.active .step-num { background: var(--primary); color: #fff; }
    .step.done { color: var(--accent); }
    .step.done .step-num { background: var(--accent); color: #fff; }
    .step-sep { color: #b6c3d4; font-weight: 700; }

    .status-banner {
      padding: 9px 13px;
      border-radius: 9px;
      font-size: 13px;
      font-weight: 600;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }
    .status-banner.info { background: #e8f1ff; color: #154496; border: 1px solid #c5dafc; }
    .status-banner.success { background: #e6f6ef; color: #0d6847; border: 1px solid #b5e3cf; }
    .status-banner.warn { background: #fff7e6; color: #9a5b00; border: 1px solid #f4d89b; }
    .status-banner.error { background: #fdecec; color: #a92525; border: 1px solid #f3bebe; }

    /* Two-column responsive workspace */
    .workspace {
      display: grid;
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
      gap: 16px;
      align-items: start;
    }
    @media (max-width: 860px) {
      .workspace { grid-template-columns: 1fr; }
    }

    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 15px 16px;
      box-shadow: var(--shadow);
    }
    .card + .card { margin-top: 12px; }
    .card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 10px;
    }
    .card-title {
      margin: 0;
      font-size: clamp(14px, 1.15vw, 16px);
      font-weight: 800;
    }
    .field-label {
      display: block;
      font-size: 12px;
      font-weight: 700;
      color: var(--text-muted);
      margin-bottom: 4px;
    }

    /* Buttons */
    .btn {
      border: 1px solid transparent;
      border-radius: 8px;
      padding: 9px 14px;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      font-family: inherit;
      transition: background 0.15s ease, transform 0.05s ease;
    }
    .btn:active { transform: translateY(1px); }
    .btn-primary { background: var(--primary); color: #fff; }
    .btn-primary:hover { background: var(--primary-hover); }
    .btn-accent { background: var(--accent); color: #fff; }
    .btn-accent:hover { background: var(--accent-hover); }
    .btn-secondary { background: var(--surface-muted); color: var(--text); border-color: var(--border); }
    .btn-secondary:hover { background: #e8eef6; }
    .btn-ghost { background: transparent; color: var(--text-muted); border-color: var(--border); }
    .btn-ghost:hover { background: var(--surface-muted); color: var(--text); }
    .btn-sm { padding: 6px 11px; font-size: 12.5px; }
    .btn-xs { padding: 4px 9px; font-size: 12px; border-radius: 6px; }
    .btn-full { width: 100%; }
    .btn-row { display: flex; gap: 8px; flex-wrap: wrap; }
    .btn-row .btn { flex: 1; min-width: 120px; }
    .btn-inline-link {
      background: none;
      border: none;
      padding: 0 2px;
      font-size: 12px;
      font-weight: 700;
      color: var(--primary);
      cursor: pointer;
      font-family: inherit;
    }
    .btn-inline-link:hover { text-decoration: underline; }

    /* Dropzone */
    .dropzone {
      margin: 10px 0;
      padding: 12px;
      border: 1.5px dashed #b9cbe2;
      border-radius: 10px;
      background: var(--surface-muted);
      text-align: center;
      font-size: 12.5px;
      color: var(--text-muted);
      cursor: pointer;
      transition: border-color 0.15s, background 0.15s;
    }
    .dropzone.dragover {
      border-color: var(--primary);
      background: var(--primary-soft);
      color: var(--primary);
    }
    .dropzone strong { color: var(--primary); }

    /* Inputs */
    .text-input, .textarea-input, .compact-select {
      width: 100%;
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 8px 10px;
      font-size: 13.5px;
      color: var(--text);
      font-family: inherit;
      background: var(--surface);
    }
    .compact-select { width: auto; padding: 5px 8px; font-size: 12.5px; }
    .text-input.title-input { font-weight: 700; font-size: clamp(13.5px, 1.1vw, 15px); }
    .textarea-input { resize: vertical; line-height: 1.6; }
    .text-input:focus, .textarea-input:focus, .rich-preview:focus {
      outline: 2px solid #b5d0ff;
      border-color: var(--primary);
    }

    /* Tabs */
    .tabs {
      display: flex;
      border-bottom: 1px solid var(--border);
      margin: -15px -16px 14px;
      padding: 0 12px;
      background: var(--surface-muted);
      border-radius: var(--radius) var(--radius) 0 0;
    }
    .tab-btn {
      flex: 1;
      background: none;
      border: none;
      border-bottom: 2.5px solid transparent;
      padding: 11px 8px;
      font-size: 13.5px;
      font-weight: 700;
      color: var(--text-muted);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      font-family: inherit;
    }
    .tab-btn.active {
      color: var(--primary);
      border-bottom-color: var(--primary);
      background: var(--surface);
    }
    .badge {
      background: #e2eaf6;
      color: #244a85;
      font-size: 11px;
      font-weight: 700;
      padding: 1px 7px;
      border-radius: 999px;
    }
    .tab-btn.active .badge { background: var(--primary); color: #fff; }

    /* Meta chips */
    .meta-strip {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 10px;
    }
    .meta-chips { display: flex; flex-wrap: wrap; gap: 5px; }
    .chip { font-size: 11.5px; font-weight: 700; padding: 2px 8px; border-radius: 999px; }
    .chip-blue { background: var(--primary-soft); color: #1649a3; }
    .chip-green { background: var(--accent-soft); color: #0e6b4a; }
    .chip-slate { background: #e8eef5; color: #3f5066; }

    /* Segmented toggle */
    .segmented {
      display: inline-flex;
      background: var(--surface-muted);
      border: 1px solid var(--border);
      border-radius: 7px;
      padding: 2px;
    }
    .seg-btn {
      border: none;
      background: transparent;
      padding: 3px 9px;
      font-size: 12px;
      font-weight: 700;
      color: var(--text-muted);
      border-radius: 5px;
      cursor: pointer;
      font-family: inherit;
    }
    .seg-btn.active {
      background: var(--surface);
      color: var(--primary);
      box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
    }

    .rich-preview {
      margin-top: 6px;
      min-height: 185px;
      max-height: 360px;
      overflow-y: auto;
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 11px 12px;
      background: #fcfdff;
      font-size: clamp(13px, 1vw, 14.5px);
      line-height: 1.65;
    }
    .rich-preview p { margin: 0 0 8px; }
    .rich-preview ul { margin: 4px 0 8px; padding-left: 20px; }
    .rich-preview a { color: var(--primary); word-break: break-all; }

    /* Collapsible settings & bookmarklet */
    details.box-details {
      margin-top: 12px;
      border: 1px solid var(--border);
      border-radius: 10px;
      background: var(--surface-muted);
    }
    details.box-details summary {
      cursor: pointer;
      padding: 9px 12px;
      font-size: 12.5px;
      font-weight: 700;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      list-style: none;
    }
    details.box-details summary::-webkit-details-marker { display: none; }
    .details-body {
      padding: 10px 12px 12px;
      border-top: 1px solid var(--border);
      background: var(--surface);
      border-radius: 0 0 10px 10px;
    }
    .options-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 7px 10px;
      margin-top: 10px;
    }
    .checkbox-item {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12.5px;
      cursor: pointer;
      user-select: none;
    }

    /* Calendar events */
    .cal-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 10px;
      gap: 8px;
    }
    .events-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
      max-height: 460px;
      overflow-y: auto;
      padding-right: 2px;
    }
    .event-card {
      background: var(--surface-muted);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 10px 12px;
    }
    .event-card.unchecked { opacity: 0.62; }
    .event-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 6px;
    }
    .event-weekday { font-weight: 700; font-size: 12.5px; color: var(--accent); }
    .event-tag {
      font-size: 11px;
      padding: 1px 7px;
      border-radius: 999px;
      background: var(--primary-soft);
      color: var(--primary);
      font-weight: 700;
    }
    .event-tag.issue-date { background: #e2e8f0; color: #475569; }
    .event-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 7px;
      margin-top: 6px;
    }
    .event-input {
      width: 100%;
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 5px 8px;
      font-size: 12.5px;
      font-family: inherit;
      background: var(--surface);
    }
    .event-context {
      margin-top: 6px;
      padding: 5px 8px;
      border-radius: 6px;
      background: #ffffff;
      border: 1px solid #e6edf5;
      font-size: 11.5px;
      color: var(--text-muted);
    }
    .event-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-top: 8px;
    }
    .btn-delete {
      background: none;
      border: none;
      color: var(--danger);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }

    /* Bookmarklet pill */
    .bookmarklet-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 7px 12px;
      border-radius: 999px;
      background: linear-gradient(135deg, #1d5fd1, #0f8a5f);
      color: #fff;
      font-size: 12.5px;
      font-weight: 700;
      text-decoration: none;
      cursor: grab;
      margin: 6px 0;
    }

    /* Empty output */
    .empty-box {
      text-align: center;
      padding: 36px 18px;
      color: var(--text-muted);
      border: 1.5px dashed #cbd5e1;
      border-radius: 10px;
      background: var(--surface-muted);
    }

    /* Sticky Bottom Action Dock */
    .action-dock {
      position: sticky;
      bottom: 0;
      z-index: 25;
      background: rgba(255, 255, 255, 0.96);
      backdrop-filter: blur(8px);
      border-top: 1px solid var(--border);
      box-shadow: 0 -4px 16px rgba(15, 23, 42, 0.08);
      padding: 10px 16px;
    }
    .action-dock-inner {
      max-width: 1220px;
      margin: 0 auto;
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
    }
    .action-dock-inner .btn {
      flex: 1;
      min-width: 150px;
    }
    .action-dock-inner .btn-compact {
      flex: 0 0 auto;
      min-width: 112px;
    }

    /* History & Footer */
    .history-list {
      list-style: none;
      margin: 8px 0 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 6px;
    }
    .history-item-btn {
      width: 100%;
      text-align: left;
      background: var(--surface-muted);
      border: 1px solid var(--border);
      border-radius: 7px;
      padding: 6px 9px;
      font-size: 12px;
      color: var(--text);
      cursor: pointer;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      font-family: inherit;
    }
    .history-item-btn:hover { background: var(--primary-soft); border-color: #b7cff7; }

    .site-footer {
      max-width: 1220px;
      margin: 0 auto 24px;
      padding: 12px 16px 0;
      border-top: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      font-size: 12.5px;
      color: var(--text-muted);
      font-weight: 600;
    }

    /* Built-in Offline Help Modal */
    .help-modal {
      width: min(620px, 94vw);
      max-height: 86vh;
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 0;
      background: var(--surface);
      color: var(--text);
      box-shadow: 0 18px 44px rgba(15, 23, 42, 0.22);
    }
    .help-modal::backdrop {
      background: rgba(15, 23, 42, 0.45);
      backdrop-filter: blur(2px);
    }
    .help-modal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 13px 16px;
      border-bottom: 1px solid var(--border);
      background: var(--surface-muted);
    }
    .help-modal-header h2 {
      margin: 0;
      font-size: 15.5px;
      font-weight: 800;
    }
    .help-modal-body {
      padding: 15px 18px;
      overflow-y: auto;
      max-height: 68vh;
      font-size: 13px;
      line-height: 1.7;
    }
    .help-modal-body h3 {
      margin: 12px 0 5px;
      font-size: 13.5px;
      color: var(--primary);
    }
    .help-modal-body h3:first-child { margin-top: 0; }
    .help-modal-body ol, .help-modal-body ul {
      margin: 4px 0 10px;
      padding-left: 20px;
    }
    .help-callout {
      padding: 10px 12px;
      border-radius: 8px;
      background: var(--accent-soft);
      color: #0e6b4a;
      font-size: 12.5px;
      font-weight: 600;
      margin-top: 10px;
    }
    .help-modal-footer {
      padding: 10px 16px;
      border-top: 1px solid var(--border);
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12px;
      color: var(--text-muted);
      background: var(--surface-muted);
    }

    /* Print-only official bulletin header */
    .print-header { display: none; }

    @media print {
      @page { margin: 18mm; }
      body {
        background: #ffffff !important;
        color: #000000 !important;
        font-family: "DFKai-SB", "BiauKai", "標楷體", "TW-Kai", serif !important;
        font-size: 13pt !important;
        line-height: 1.8 !important;
      }
      .topbar, .stepper, .status-banner, .left-col, .tabs, .meta-strip,
      details.box-details, .action-dock, .history-card, .site-footer,
      #btn-copy-title, .segmented, dialog, #empty-output, #panel-calendar,
      .field-label {
        display: none !important;
      }
      .container { max-width: none; margin: 0; padding: 0; }
      .workspace { display: block !important; }
      .card { border: none !important; box-shadow: none !important; padding: 0 !important; }
      .print-header {
        display: block !important;
        text-align: center;
        border-bottom: 2px solid #000;
        padding-bottom: 8px;
        margin-bottom: 14px;
      }
      .print-header h2 { margin: 0; font-size: 18pt; letter-spacing: 2px; }
      .print-header p { margin: 4px 0 0; font-size: 10.5pt; color: #333; }
      #bulletin-title {
        border: none !important;
        padding: 0 0 8px !important;
        font-family: "DFKai-SB", "BiauKai", "標楷體", "TW-Kai", serif !important;
        font-size: 15pt !important;
        font-weight: 700 !important;
        color: #000 !important;
      }
      .rich-preview {
        border: none !important;
        background: #fff !important;
        padding: 0 !important;
        max-height: none !important;
        overflow: visible !important;
        font-family: "DFKai-SB", "BiauKai", "標楷體", "TW-Kai", serif !important;
        font-size: 13pt !important;
        line-height: 1.85 !important;
      }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <div class="brand-logo">📢</div>
        <div>
          <div class="brand-title-row">
            <h1>南新公佈欄與行事曆小幫手</h1>
            <span class="version-pill">免安裝跨平台版 v${VERSION}</span>
          </div>
          <p class="brand-sub">100% 本機離線運算・零外部 CDN・公文資料不上傳・適用電腦／手機／平板</p>
        </div>
      </div>
      <div class="topbar-actions">
        <button id="btn-open-help" class="link-btn link-btn-muted" type="button">📖 使用說明</button>
        <button id="btn-print-header" class="link-btn link-btn-muted" type="button" title="以標楷體列印公告內容">🖨️ 列印</button>
        <a class="link-btn" href="https://www.nsps.cyc.edu.tw/modules/tadnews/post.php" target="_blank" rel="noopener noreferrer">
          開啟南新發文頁 ↗
        </a>
      </div>
    </div>
  </header>

  <main class="container">
    <ol class="stepper" aria-label="三步驟作業進度">
      <li id="step-1" class="step active"><span class="step-num">1</span>貼上文字或拖入檔案</li>
      <li class="step-sep">›</li>
      <li id="step-2" class="step"><span class="step-num">2</span>複製排版貼上公佈欄</li>
      <li class="step-sep">›</li>
      <li id="step-3" class="step"><span class="step-num">3</span>勾選匯入個人行事曆</li>
    </ol>

    <div id="status-banner" class="status-banner hidden" role="status" aria-live="polite"></div>

    <div class="workspace">
      <!-- 左欄：多元輸入區 -->
      <section class="left-col">
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">① 匯入公文或外部網頁內容</h2>
            <button id="btn-sample" class="btn btn-ghost btn-xs" type="button">載入範例</button>
          </div>

          <div class="btn-row">
            <button id="btn-paste-clipboard" class="btn btn-primary" type="button">
              📋 從剪貼簿一鍵貼上並解析
            </button>
            <button id="btn-clear-input" class="btn btn-secondary" type="button" style="flex:0.45;">
              清除
            </button>
          </div>

          <div id="dropzone" class="dropzone" tabindex="0" role="button">
            📂 拖曳公文或檔案到此處，或 <strong>點此選擇本機檔案</strong><br />
            <span style="font-size:11.5px;">支援公文 <strong><code>.pdf</code>（本文pdf）</strong>、<strong><code>.di</code>（公文交換檔）</strong>、<strong><code>.odt</code></strong>、Word（<code>.docx</code>）、另存網頁（<code>.html</code>）、純文字（<code>.txt</code>），全程本機讀取</span>
            <input id="file-input" type="file" accept=".pdf,.di,.xml,.odt,.docx,.html,.htm,.txt,.md" class="hidden" />
          </div>

          <label for="raw-input" class="field-label">公文／網頁文字（貼上即自動解析）</label>
          <textarea
            id="raw-input"
            class="textarea-input"
            rows="10"
            placeholder="在公文系統內文區點一下按 Ctrl+A、Ctrl+C（手機長按全選複製）後貼在這裡；或使用下方「Future 公文系統免安裝擷取＆附件下載小幫手」..."
          ></textarea>

          <div style="margin-top:8px;">
            <label for="source-url-input" class="field-label">來源網址（選填；外部公開活動頁可貼上，公文內網免填）</label>
            <input id="source-url-input" type="url" class="text-input" placeholder="https://..." />
          </div>

          <div class="btn-row" style="margin-top:10px;">
            <button id="btn-parse-now" class="btn btn-accent btn-sm" type="button">⚡ 重新解析</button>
          </div>

          <details id="edoc-bridge-box" class="box-details" open>
            <summary>
              <span>🏛️ 如何從「公文系統（Future 文書處理）」免安裝取用公文與附件？</span>
              <span style="font-size:11px;color:var(--primary);font-weight:800;">必看攻略</span>
            </summary>
            <div class="details-body" style="font-size:12.5px;color:var(--text);">
              <div style="background:var(--primary-soft);border:1px solid #c9dcfb;border-radius:8px;padding:8px 10px;margin-bottom:9px;color:#154496;font-size:12px;">
                💡 <strong>為什麼免安裝網頁不能直接抓隔壁公文視窗？</strong><br />
                瀏覽器資安機制禁止一般網頁跨視窗讀取已登入的公文系統；請任選以下 <strong>3 種免安裝方法</strong>（若常處理公文且電腦可裝外掛，最推薦安裝同專案的 <strong>Chrome / Edge 擴充功能版</strong> 即可一鍵全自動擷取與下載附件）：
              </div>

              <div style="display:flex;flex-direction:column;gap:8px;">
                <div style="border:1px solid var(--border);border-radius:8px;padding:8px 10px;background:var(--surface-muted);">
                  <strong>方法 A｜直接從公文下載檔案拖進上方虛線框（最簡單、免設定）</strong>
                  <div style="color:var(--text-muted);font-size:12px;margin-top:2px;">
                    在公文系統右側「<strong>文稿總管</strong>」點一下 <code>本文pdf</code>（或匯出 <code>.di</code> / <code>.odt</code> / <code>.docx</code>）以及 <code>附件1</code> 下載到電腦 → 把 <code>本文pdf</code> 直接拖進上方 📂 虛線框自動解析內文，下載好的附件等一下直接拖到南新公佈欄上傳！
                  </div>
                </div>

                <div style="border:1px solid var(--border);border-radius:8px;padding:8px 10px;background:var(--surface-muted);">
                  <strong>方法 B｜免安裝「公文頁內擷取＆批次下載附件」小工具（穿透 iframe + 自動點附件）</strong>
                  <div style="color:var(--text-muted);font-size:12px;margin-top:3px;">
                    <strong>① 有書籤列的一般視窗</strong>：將下方按鈕拖到書籤列，在公文頁點一下該書籤，公文右上角就會跳出「擷取全文＋批次下載文稿總管附件」面板：
                  </div>
                  <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:5px 0;">
                    <a id="edoc-bookmarklet-link" class="bookmarklet-pill" href="#">⚡ 南新公文擷取＆附件下載</a>
                    <button id="btn-copy-edoc-script" class="btn btn-secondary btn-xs" type="button">
                      📋 複製公文擷取指令（無工具列彈出視窗按 F12 貼上）
                    </button>
                  </div>
                  <div id="bookmarklet-mode-hint" style="color:var(--text-muted);font-size:11.5px;">
                    <strong>② 無工具列的公文彈出視窗</strong>：點右側「複製公文擷取指令」→ 切到公文彈出視窗按鍵盤 <code>F12</code>（切到 Console／主控台）貼上按 Enter，即會在公文右上角浮出附件批次下載與全文複製面板！
                  </div>
                </div>

                <div style="border:1px solid var(--border);border-radius:8px;padding:8px 10px;background:var(--surface-muted);">
                  <strong>方法 C｜滑鼠點進「公文內文區」再全選複製</strong>
                  <div style="color:var(--text-muted);font-size:12px;margin-top:2px;">
                    公文內文包在獨立框架（<code>iframe</code>）裡，請先<strong>在公文正中央的「主旨／說明」文字上點一下滑鼠左鍵</strong>，再按 <code>Ctrl+A</code> → <code>Ctrl+C</code>，回來點最上方「📋 從剪貼簿一鍵貼上並解析」。
                  </div>
                </div>
              </div>
            </div>
          </details>
        </div>
      </section>

      <!-- 右欄：公佈欄與行事曆輸出區 -->
      <section class="right-col">
        <div class="card">
          <div class="print-header">
            <h2>嘉義縣太保市南新國民小學 公告</h2>
            <p id="print-meta-line">列印來源：南新公佈欄與行事曆小幫手 v${VERSION}</p>
          </div>

          <nav class="tabs" role="tablist">
            <button id="tab-btn-bulletin" class="tab-btn active" type="button" role="tab" aria-selected="true">
              📢 公佈欄轉貼
            </button>
            <button id="tab-btn-calendar" class="tab-btn" type="button" role="tab" aria-selected="false">
              📅 加入個人行事曆
              <span id="calendar-count-badge" class="badge">0</span>
            </button>
          </nav>

          <div id="empty-output" class="empty-box">
            <div style="font-size:32px;margin-bottom:6px;">✨</div>
            <strong style="color:var(--text);">尚未解析內容</strong>
            <p style="margin:6px 0 12px;font-size:13px;">
              在左側貼上公文／網頁文字、拖曳 <code>.docx</code> 檔案，或點下方先看模擬公文效果。
            </p>
            <button id="btn-empty-sample" class="btn btn-secondary btn-sm" type="button">
              載入模擬公文體驗
            </button>
          </div>

          <!-- 分頁 1：公佈欄轉貼 -->
          <div id="panel-bulletin" class="hidden">
            <div class="meta-strip">
              <div class="meta-chips">
                <span id="chip-source-type" class="chip chip-blue">公文格式</span>
                <span id="chip-suggested-tag" class="chip chip-green">標籤：公告</span>
                <span id="chip-suggested-office" class="chip chip-slate">處室：教務處</span>
              </div>
              <select id="select-parse-mode" class="compact-select" title="切換解析模式">
                <option value="auto">自動判斷</option>
                <option value="official_doc">強制公文模式</option>
                <option value="webpage">強制網頁模式</option>
              </select>
            </div>

            <div class="card-header" style="margin-bottom:4px;">
              <label for="bulletin-title" class="field-label" style="margin:0;">公佈欄標題（可直接編輯）</label>
              <button id="btn-copy-title" class="btn-inline-link" type="button">複製標題</button>
            </div>
            <input id="bulletin-title" type="text" class="text-input title-input" placeholder="公告標題..." />

            <div class="card-header" style="margin:12px 0 4px;">
              <label class="field-label" style="margin:0;">公佈欄內文（可直接點選微調）</label>
              <div class="segmented">
                <button id="btn-view-preview" class="seg-btn active" type="button">排版預覽</button>
                <button id="btn-view-plain" class="seg-btn" type="button">純文字</button>
              </div>
            </div>

            <div id="bulletin-preview" class="rich-preview" contenteditable="true" spellcheck="false"></div>
            <textarea id="bulletin-plaintext" class="textarea-input hidden" rows="10" style="margin-top:6px;"></textarea>

            <details class="box-details">
              <summary>
                <span>⚙️ 格式與隱私設定（自動記憶，升級不覆蓋）</span>
                <span id="settings-summary-hint" style="font-size:11.5px;color:var(--text-muted);">校網標準・已隱藏個資</span>
              </summary>
              <div class="details-body">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                  <label for="select-template" class="field-label" style="margin:0;">公佈欄範本</label>
                  <select id="select-template" class="compact-select">
                    <option value="standard">校網標準格式</option>
                    <option value="concise">簡潔轉知格式</option>
                    <option value="full">完整原文格式</option>
                  </select>
                </div>
                <div class="options-grid">
                  <label class="checkbox-item"><input id="opt-simplify-title" type="checkbox" checked /><span>精簡主旨套語</span></label>
                  <label class="checkbox-item"><input id="opt-include-agency" type="checkbox" checked /><span>顯示發文機關</span></label>
                  <label class="checkbox-item"><input id="opt-include-doc-number" type="checkbox" /><span>顯示發文字號</span></label>
                  <label class="checkbox-item"><input id="opt-include-dates" type="checkbox" checked /><span>內文含時間摘要</span></label>
                  <label class="checkbox-item"><input id="opt-include-attachments" type="checkbox" checked /><span>顯示附件提醒</span></label>
                  <label class="checkbox-item"><input id="opt-include-url" type="checkbox" /><span>附上來源網址</span></label>
                  <label class="checkbox-item"><input id="opt-include-contact" type="checkbox" /><span>顯示承辦個資</span></label>
                </div>
              </div>
            </details>
          </div>

          <!-- 分頁 2：加入行事曆 -->
          <div id="panel-calendar" class="hidden">
            <div class="cal-toolbar">
              <div style="display:flex;align-items:center;gap:10px;">
                <strong id="cal-selection-summary" style="font-size:13px;">已勾選 0 / 0 筆</strong>
                <button id="btn-toggle-all-cal" class="btn-inline-link" type="button">全選</button>
              </div>
              <button id="btn-add-custom-event" class="btn btn-secondary btn-xs" type="button">＋ 手動新增</button>
            </div>

            <div id="calendar-events-list" class="events-list"></div>
          </div>
        </div>
      </section>
    </div>

    <!-- 最近本機紀錄 -->
    <details class="card history-card" style="padding:12px 15px;">
      <summary style="cursor:pointer;font-weight:700;font-size:13px;color:var(--text-muted);display:flex;justify-content:space-between;align-items:center;">
        <span>🕘 最近本機暫存紀錄（<span id="history-count">0</span>，僅存於此裝置瀏覽器）</span>
        <button id="btn-clear-history" class="btn-inline-link" type="button">清空紀錄</button>
      </summary>
      <ul id="history-list" class="history-list"></ul>
    </details>
  </main>

  <!-- 固定底部操作列（Sticky Action Dock） -->
  <div id="dock-bulletin" class="action-dock hidden" aria-label="公佈欄輸出操作列">
    <div class="action-dock-inner">
      <button id="btn-copy-rich" class="btn btn-accent" type="button">
        📑 複製（含排版，貼入南新公佈欄）
      </button>
      <button id="btn-copy-plain" class="btn btn-primary" type="button">
        📝 複製純文字（LINE／群組）
      </button>
      <button id="btn-print-dock" class="btn btn-secondary btn-compact" type="button">
        🖨️ 列印標楷體
      </button>
    </div>
  </div>

  <div id="dock-calendar" class="action-dock hidden" aria-label="行事曆匯出操作列">
    <div class="action-dock-inner">
      <button id="btn-download-ics" class="btn btn-primary" type="button">
        📥 下載 .ics（Apple / Outlook / Google）
      </button>
      <button id="btn-open-gcal-selected" class="btn btn-accent" type="button">
        📅 開啟 Google 日曆
      </button>
    </div>
  </div>

  <footer class="site-footer">
    <span>開發設計：嘉義縣南新國小 江文政</span>
    <span>南新公佈欄與行事曆小幫手・免安裝跨平台版 v${VERSION}（100% 本機執行）</span>
  </footer>

  <!-- 內建離線使用說明 -->
  <dialog id="help-modal" class="help-modal" aria-labelledby="help-modal-title">
    <div class="help-modal-header">
      <h2 id="help-modal-title">📖 南新公佈欄與行事曆小幫手 — 快速說明（v${VERSION}）</h2>
      <button id="btn-close-help" class="btn btn-ghost btn-xs" type="button">✕ 關閉</button>
    </div>
    <div class="help-modal-body">
      <h3>一、如何從「公文系統（Future 文書處理）」取用公文與附件？</h3>
      <ul>
        <li><strong>方法 A（最簡單）</strong>：在公文右側「文稿總管」點一下 <code>本文pdf</code> 與 <code>附件1</code> 下載，將 <code>本文pdf</code>（或 <code>.di</code> / <code>.odt</code> / <code>.docx</code>）直接拖進本頁虛線框自動解析；下載好的附件等一下直接上傳校網。</li>
        <li><strong>方法 B（公文頁內擷取＆批次點附件）</strong>：使用左側「⚡ 南新公文擷取＆附件下載」書籤，或按「📋 複製公文擷取指令」到公文彈出視窗按 <code>F12</code>（Console）貼上執行，即可穿透公文 <code>iframe</code> 抓全文並一鍵批次下載文稿總管附件！</li>
        <li><strong>方法 C（點內文複製）</strong>：滑鼠先點一下公文正中央「主旨／說明」文字區，按 <code>Ctrl+A</code> → <code>Ctrl+C</code>，再回本頁按「📋 從剪貼簿一鍵貼上並解析」。</li>
        <li><strong>最佳推薦（電腦 Chrome / Edge）</strong>：安裝同專案 <code>extension/</code> 擴充功能版，即可在公文彈出視窗按右鍵或 <code>Alt+Shift+N</code> 全自動擷取、批次下載附件並自動預填南新公佈欄！</li>
      </ul>

      <h3>二、調整公佈欄與匯入行事曆</h3>
      <ol>
        <li><strong>調整與貼上公佈欄</strong>：確認自動建議的標題、處室與標籤，可直接點擊預覽框微調文字；按底部固定操作列「📑 複製（含排版）」，再切到南新國小 <code>tadnews</code> 發文頁按 <code>Ctrl+V</code> 貼上（或按「🖨️ 列印標楷體」輸出紙本公告）。</li>
        <li><strong>匯入個人行事曆</strong>：切到「📅 加入個人行事曆」勾選重要日期，下載 <code>.ics</code>（支援 Apple 日曆、Outlook、Google 日曆）或直接開啟 Google 日曆預填視窗。</li>
      </ol>

      <h3>三、資安與隱私保證</h3>
      <div class="help-callout">
        🔒 100% 本機瀏覽器離線運算・零外部 CDN 連線・絕不上傳任何公文與檔案・不儲存帳號密碼・預設隱藏承辦人個資與內網網址・絕不自動送出公告。
      </div>
    </div>
    <div class="help-modal-footer">
      <span>開發設計：嘉義縣南新國小 江文政</span>
      <span>v${VERSION}</span>
    </div>
  </dialog>

  <script>
  (function () {
    'use strict';

    // ===== 內嵌核心模組（與 Chrome 擴充功能共用同一套已測試解析與行事曆引擎）=====
${parsersCode}

${calendarCode}

${formatterCode}

${fileReaderCode}

    // ===== 免安裝跨平台主程式 =====
    const STORAGE_KEY_PREFS = 'nspsWebFormatPrefs';
    const STORAGE_KEY_HISTORY = 'nspsWebExtractHistory';
    const MAX_HISTORY = 10;
    const TEMPLATE_LABELS = { standard: '校網標準', concise: '簡潔轉知', full: '完整原文' };
    const WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六'];
    const DEFAULT_PREFS = {
      template: 'standard',
      simplifyTitle: true,
      includeAgency: true,
      includeDocNumber: false,
      includeDatesSummary: true,
      includeAttachments: true,
      includeContact: false
    };

    const SAMPLE_DOC = \`嘉義縣政府 函
機關地址：61249嘉義縣太保市祥和一路東段1號
承辦人：林小明
電話：05-3620123轉8910
電子信箱：demo@mail.cyhg.gov.tw

受文者：嘉義縣太保市南新國民小學
發文日期：中華民國115年12月22日
發文字號：府教社字第1150312456號
速別：普通件
附件：實施計畫.pdf、報名表.docx

主旨：函轉本縣115學年度「數位閱讀與AI教學應用」教師增能研習實施計畫，請貴校鼓勵教師踴躍報名參加並惠予公假登記，請查照。

說明：
一、依據嘉義縣115學年度精進國民中小學教師教學專業與課程品質整體推動計畫辦理。
二、旨揭研習資訊如下：
(一)研習時間：115年12月30日（星期三）下午1時30分至4時30分。
(二)研習地點：嘉義縣太保市南新國民小學第一棟四樓視聽教室。
(三)報名期限：即日起至115年12月28日止，請至全國教師在職進修資訊網（https://www3.inservice.edu.tw/）完成線上報名，課程代碼：4567890。
三、本案全程參與者核予研習時數3小時，請貴校惠予參加教師公假派代。
四、檢附實施計畫及報名表各1份。

正本：本縣各國民小學
副本：本府教育處社會教育科\`;

    const state = {
      rawText: '',
      pageMeta: { url: '', title: '', links: [] },
      forceMode: 'auto',
      parsed: null,
      events: [],
      bulletin: { title: '', html: '', plainText: '', suggestedTag: '公告', suggestedOffice: '教務處' },
      viewMode: 'preview',
      activeTab: 'bulletin',
      stepDone: { extract: false, bulletin: false, calendar: false },
      history: []
    };

    const $ = (id) => document.getElementById(id);
    const el = {
      step1: $('step-1'), step2: $('step-2'), step3: $('step-3'),
      statusBanner: $('status-banner'),
      btnOpenHelp: $('btn-open-help'),
      btnCloseHelp: $('btn-close-help'),
      helpModal: $('help-modal'),
      btnPrintHeader: $('btn-print-header'),
      btnPrintDock: $('btn-print-dock'),
      printMetaLine: $('print-meta-line'),

      btnPasteClipboard: $('btn-paste-clipboard'),
      btnClearInput: $('btn-clear-input'),
      btnSample: $('btn-sample'),
      btnEmptySample: $('btn-empty-sample'),
      btnParseNow: $('btn-parse-now'),
      dropzone: $('dropzone'),
      fileInput: $('file-input'),
      rawInput: $('raw-input'),
      sourceUrlInput: $('source-url-input'),
      edocBookmarkletLink: $('edoc-bookmarklet-link'),
      btnCopyEdocScript: $('btn-copy-edoc-script'),
      bookmarkletModeHint: $('bookmarklet-mode-hint'),

      tabBtnBulletin: $('tab-btn-bulletin'),
      tabBtnCalendar: $('tab-btn-calendar'),
      calendarCountBadge: $('calendar-count-badge'),
      emptyOutput: $('empty-output'),
      panelBulletin: $('panel-bulletin'),
      panelCalendar: $('panel-calendar'),
      dockBulletin: $('dock-bulletin'),
      dockCalendar: $('dock-calendar'),

      chipSourceType: $('chip-source-type'),
      chipSuggestedTag: $('chip-suggested-tag'),
      chipSuggestedOffice: $('chip-suggested-office'),
      selectParseMode: $('select-parse-mode'),
      selectTemplate: $('select-template'),
      settingsSummaryHint: $('settings-summary-hint'),
      optSimplifyTitle: $('opt-simplify-title'),
      optIncludeAgency: $('opt-include-agency'),
      optIncludeDocNumber: $('opt-include-doc-number'),
      optIncludeDates: $('opt-include-dates'),
      optIncludeAttachments: $('opt-include-attachments'),
      optIncludeUrl: $('opt-include-url'),
      optIncludeContact: $('opt-include-contact'),

      bulletinTitle: $('bulletin-title'),
      btnCopyTitle: $('btn-copy-title'),
      bulletinPreview: $('bulletin-preview'),
      bulletinPlaintext: $('bulletin-plaintext'),
      btnViewPreview: $('btn-view-preview'),
      btnViewPlain: $('btn-view-plain'),
      btnCopyRich: $('btn-copy-rich'),
      btnCopyPlain: $('btn-copy-plain'),

      calSelectionSummary: $('cal-selection-summary'),
      btnToggleAllCal: $('btn-toggle-all-cal'),
      btnAddCustomEvent: $('btn-add-custom-event'),
      calendarEventsList: $('calendar-events-list'),
      btnDownloadIcs: $('btn-download-ics'),
      btnOpenGcalSelected: $('btn-open-gcal-selected'),

      historyCount: $('history-count'),
      historyList: $('history-list'),
      btnClearHistory: $('btn-clear-history')
    };

    function showStatus(msg, type = 'info') {
      el.statusBanner.textContent = msg;
      el.statusBanner.className = 'status-banner ' + type;
    }

    function flashButton(btn, tempText) {
      if (!btn) return;
      if (!btn.dataset.origLabel) btn.dataset.origLabel = btn.textContent;
      btn.textContent = tempText;
      clearTimeout(btn._flashTimer);
      btn._flashTimer = setTimeout(() => {
        btn.textContent = btn.dataset.origLabel;
      }, 1600);
    }

    function updateStepper() {
      const setStep = (node, num, done, active) => {
        node.classList.toggle('done', done);
        node.classList.toggle('active', !done && active);
        node.querySelector('.step-num').textContent = done ? '✓' : String(num);
      };
      setStep(el.step1, 1, state.stepDone.extract, !state.stepDone.extract);
      setStep(el.step2, 2, state.stepDone.bulletin, state.stepDone.extract && state.activeTab === 'bulletin');
      setStep(el.step3, 3, state.stepDone.calendar, state.stepDone.extract && state.activeTab === 'calendar');
    }

    function formatDateWithWeekday(iso) {
      if (!/^\\d{4}-\\d{2}-\\d{2}$/.test(iso || '')) return iso || '';
      const [y, m, d] = iso.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return iso + '（' + WEEKDAYS_ZH[dt.getUTCDay()] + '）';
    }

    function getFormatOptions() {
      return {
        template: el.selectTemplate.value,
        simplifyTitle: el.optSimplifyTitle.checked,
        includeAgency: el.optIncludeAgency.checked,
        includeDocNumber: el.optIncludeDocNumber.checked,
        includeDatesSummary: el.optIncludeDates.checked,
        includeAttachments: el.optIncludeAttachments.checked,
        includeSourceUrl: el.optIncludeUrl.checked,
        includeContact: el.optIncludeContact.checked
      };
    }

    function updateSettingsHint() {
      const parts = [TEMPLATE_LABELS[el.selectTemplate.value] || '校網標準'];
      if (el.optIncludeDocNumber.checked) parts.push('含文號');
      parts.push(el.optIncludeContact.checked ? '含聯絡人' : '已隱藏個資');
      el.settingsSummaryHint.textContent = parts.join('・');
    }

    function savePreferences() {
      updateSettingsHint();
      try {
        localStorage.setItem(STORAGE_KEY_PREFS, JSON.stringify({
          template: el.selectTemplate.value,
          simplifyTitle: el.optSimplifyTitle.checked,
          includeAgency: el.optIncludeAgency.checked,
          includeDocNumber: el.optIncludeDocNumber.checked,
          includeDatesSummary: el.optIncludeDates.checked,
          includeAttachments: el.optIncludeAttachments.checked,
          includeContact: el.optIncludeContact.checked
        }));
      } catch {}
    }

    function loadPreferences() {
      try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY_PREFS) || 'null');
        const prefs = Object.assign({}, DEFAULT_PREFS, saved && typeof saved === 'object' ? saved : {});
        if (prefs.template && TEMPLATE_LABELS[prefs.template]) el.selectTemplate.value = prefs.template;
        el.optSimplifyTitle.checked = Boolean(prefs.simplifyTitle);
        el.optIncludeAgency.checked = Boolean(prefs.includeAgency);
        el.optIncludeDocNumber.checked = Boolean(prefs.includeDocNumber);
        el.optIncludeDates.checked = Boolean(prefs.includeDatesSummary);
        el.optIncludeAttachments.checked = Boolean(prefs.includeAttachments);
        el.optIncludeContact.checked = Boolean(prefs.includeContact);
      } catch {}
      updateSettingsHint();
    }

    function switchTab(tab) {
      state.activeTab = tab;
      const isB = tab === 'bulletin';
      el.tabBtnBulletin.classList.toggle('active', isB);
      el.tabBtnBulletin.setAttribute('aria-selected', String(isB));
      el.tabBtnCalendar.classList.toggle('active', !isB);
      el.tabBtnCalendar.setAttribute('aria-selected', String(!isB));
      if (!state.parsed) {
        el.dockBulletin.classList.add('hidden');
        el.dockCalendar.classList.add('hidden');
        return;
      }
      el.panelBulletin.classList.toggle('hidden', !isB);
      el.panelCalendar.classList.toggle('hidden', isB);
      el.dockBulletin.classList.toggle('hidden', !isB);
      el.dockCalendar.classList.toggle('hidden', isB);
      updateStepper();
    }

    function regenerateBulletin() {
      if (!state.parsed) return;
      state.bulletin = formatBulletin(state.parsed, state.events, getFormatOptions());
      el.chipSourceType.textContent = state.parsed.sourceType === 'official_doc' ? '公文格式' : '一般網頁';
      el.chipSuggestedTag.textContent = '標籤：' + state.bulletin.suggestedTag;
      el.chipSuggestedOffice.textContent = '處室：' + state.bulletin.suggestedOffice;
      el.bulletinTitle.value = state.bulletin.title;
      el.bulletinPreview.innerHTML = state.bulletin.html;
      el.bulletinPlaintext.value = state.bulletin.plainText;
      if (el.printMetaLine) {
        el.printMetaLine.textContent = '承辦處室：' + state.bulletin.suggestedOffice + '　｜　分類：' + state.bulletin.suggestedTag;
      }
    }

    function renderCalendarEvents() {
      const events = state.events;
      const selCount = events.filter((e) => e.selected).length;
      el.calendarCountBadge.textContent = String(selCount);
      el.calSelectionSummary.textContent = '已勾選 ' + selCount + ' / ' + events.length + ' 筆';
      el.btnToggleAllCal.textContent = selCount === events.length && events.length > 0 ? '全不選' : '全選';
      el.btnToggleAllCal.classList.toggle('hidden', events.length === 0);

      if (events.length === 0) {
        el.calendarEventsList.innerHTML = '<div class="empty-box" style="padding:20px;">未偵測到明確日期，可按右上角「＋ 手動新增」建立行程。</div>';
        return;
      }

      el.calendarEventsList.innerHTML = events.map((ev, i) => \`
        <article class="event-card \${ev.selected ? '' : 'unchecked'}" data-idx="\${i}">
          <div class="event-header">
            <label class="checkbox-item">
              <input type="checkbox" class="ev-check" \${ev.selected ? 'checked' : ''} />
              <span class="event-weekday">\${escapeHtml(formatDateWithWeekday(ev.startDate))}</span>
            </label>
            <span class="event-tag \${ev.isDocIssueDate ? 'issue-date' : ''}">\${escapeHtml(ev.label || '重要日期')}</span>
          </div>
          <input type="text" class="event-input ev-title" value="\${escapeHtml(ev.title)}" placeholder="事件標題" />
          <div class="event-grid">
            <div><label class="field-label">開始日期</label><input type="date" class="event-input ev-start-date" value="\${escapeHtml(ev.startDate)}" /></div>
            <div><label class="field-label">結束日期</label><input type="date" class="event-input ev-end-date" value="\${escapeHtml(ev.endDate || ev.startDate)}" /></div>
          </div>
          <div class="event-grid">
            <label class="checkbox-item" style="grid-column:span 2;margin-top:2px;">
              <input type="checkbox" class="ev-allday" \${ev.allDay ? 'checked' : ''} /><span>全天事件</span>
            </label>
            <div class="\${ev.allDay ? 'hidden' : ''}"><label class="field-label">開始時間</label><input type="time" class="event-input ev-start-time" value="\${escapeHtml(ev.startTime || '09:00')}" /></div>
            <div class="\${ev.allDay ? 'hidden' : ''}"><label class="field-label">結束時間</label><input type="time" class="event-input ev-end-time" value="\${escapeHtml(ev.endTime || '10:00')}" /></div>
          </div>
          <div style="margin-top:6px;"><input type="text" class="event-input ev-location" value="\${escapeHtml(ev.location || '')}" placeholder="地點（選填）" /></div>
          \${ev.context ? '<div class="event-context">摘錄：' + escapeHtml(ev.context) + '</div>' : ''}
          <div class="event-footer">
            <button type="button" class="btn-delete" data-act="del">移除</button>
            <button type="button" class="btn btn-secondary btn-xs" data-act="gcal">單筆加入 Google 日曆 ↗</button>
          </div>
        </article>
      \`).join('');

      el.calendarEventsList.querySelectorAll('.event-card').forEach((card) => {
        const idx = Number(card.dataset.idx);
        const ev = state.events[idx];
        card.querySelector('.ev-check').addEventListener('change', (e) => { ev.selected = e.target.checked; renderCalendarEvents(); regenerateBulletin(); });
        card.querySelector('.ev-title').addEventListener('input', (e) => { ev.title = e.target.value; });
        card.querySelector('.ev-start-date').addEventListener('change', (e) => { ev.startDate = e.target.value; if (!ev.endDate || ev.endDate < ev.startDate) ev.endDate = ev.startDate; renderCalendarEvents(); regenerateBulletin(); });
        card.querySelector('.ev-end-date').addEventListener('change', (e) => { ev.endDate = e.target.value; regenerateBulletin(); });
        card.querySelector('.ev-allday').addEventListener('change', (e) => { ev.allDay = e.target.checked; if (!ev.allDay && !ev.startTime) { ev.startTime = '09:00'; ev.endTime = '10:00'; } renderCalendarEvents(); regenerateBulletin(); });
        const st = card.querySelector('.ev-start-time'); if (st) st.addEventListener('change', (e) => { ev.startTime = e.target.value; regenerateBulletin(); });
        const et = card.querySelector('.ev-end-time'); if (et) et.addEventListener('change', (e) => { ev.endTime = e.target.value; regenerateBulletin(); });
        card.querySelector('.ev-location').addEventListener('input', (e) => { ev.location = e.target.value; regenerateBulletin(); });
        card.querySelector('[data-act="del"]').addEventListener('click', () => { state.events.splice(idx, 1); renderCalendarEvents(); regenerateBulletin(); });
        card.querySelector('[data-act="gcal"]').addEventListener('click', () => { state.stepDone.calendar = true; updateStepper(); window.open(buildGoogleCalendarUrl(ev), '_blank', 'noopener'); });
      });
    }

    function saveHistory() {
      if (!state.parsed) return;
      const entry = {
        id: String(Date.now()),
        title: state.bulletin.title || state.parsed.subject || '未命名公告',
        sourceType: state.parsed.sourceType,
        rawText: state.rawText,
        pageMeta: state.pageMeta
      };
      state.history = [entry, ...state.history.filter((h) => h.rawText !== entry.rawText)].slice(0, MAX_HISTORY);
      try { localStorage.setItem(STORAGE_KEY_HISTORY, JSON.stringify(state.history)); } catch {}
      renderHistory();
    }

    function renderHistory() {
      el.historyCount.textContent = String(state.history.length);
      if (state.history.length === 0) {
        el.historyList.innerHTML = '<li style="color:var(--text-muted);font-size:12px;">尚無本機紀錄</li>';
        return;
      }
      el.historyList.innerHTML = state.history.map((h, i) => \`
        <li><button type="button" class="history-item-btn" data-hidx="\${i}" title="\${escapeHtml(h.title)}">
          \${h.sourceType === 'official_doc' ? '📄' : '🌐'} \${escapeHtml(h.title)}
        </button></li>
      \`).join('');
      el.historyList.querySelectorAll('.history-item-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const item = state.history[Number(btn.dataset.hidx)];
          if (!item) return;
          el.rawInput.value = item.rawText;
          el.sourceUrlInput.value = item.pageMeta?.url || '';
          processInput(item.rawText, item.pageMeta, { saveToHistory: false });
          showStatus('已載入本機紀錄：' + item.title, 'info');
        });
      });
    }

    function processInput(rawText, pageMeta = {}, { saveToHistory = true } = {}) {
      const cleaned = (rawText || '').trim();
      if (!cleaned) {
        showStatus('請先貼上公文／網頁文字，或拖曳檔案。', 'warn');
        return;
      }
      const meta = {
        url: pageMeta.url || el.sourceUrlInput.value.trim() || '',
        title: pageMeta.title || '',
        links: pageMeta.links || []
      };
      state.rawText = cleaned;
      state.pageMeta = meta;
      state.parsed = parseInput(cleaned, meta, state.forceMode);
      state.events = extractCalendarEvents(state.parsed);
      state.stepDone = { extract: true, bulletin: false, calendar: false };

      el.optIncludeUrl.checked = Boolean(state.parsed.sourceUrl && !state.parsed.isInternalSource);
      el.emptyOutput.classList.add('hidden');
      switchTab(state.activeTab);
      renderCalendarEvents();
      regenerateBulletin();

      if (saveToHistory) saveHistory();
      const modeLabel = state.parsed.sourceType === 'official_doc' ? '公文' : '一般網頁';
      const activeEvents = state.events.filter((e) => e.selected).length;
      showStatus('解析完成！辨識為「' + modeLabel + '」，自動偵測到 ' + activeEvents + ' 個建議行事曆日期。', 'success');
    }

    async function handleLocalFile(file) {
      if (!file) return;
      const lower = (file.name || '').toLowerCase();
      try {
        showStatus('正在本機讀取檔案「' + file.name + '」...', 'info');
        if (lower.endsWith('.docx')) {
          const buf = await file.arrayBuffer();
          const text = await extractTextFromDocxBytes(buf);
          el.rawInput.value = text;
          processInput(text, { title: file.name.replace(/\\.docx$/i, ''), url: '' });
        } else if (lower.endsWith('.odt')) {
          const buf = await file.arrayBuffer();
          const text = await extractTextFromOdtBytes(buf);
          el.rawInput.value = text;
          processInput(text, { title: file.name.replace(/\\.odt$/i, ''), url: '' });
        } else if (lower.endsWith('.pdf')) {
          const buf = await file.arrayBuffer();
          const text = await extractTextFromPdfBytes(buf);
          el.rawInput.value = text;
          processInput(text, { title: file.name.replace(/\\.pdf$/i, ''), url: '' });
        } else if (lower.endsWith('.di') || lower.endsWith('.xml')) {
          const buf = await file.arrayBuffer();
          const rawXml = decodeTextBytesSmart(new Uint8Array(buf));
          const text = extractTextFromDiXml(rawXml);
          el.rawInput.value = text;
          processInput(text, { title: file.name.replace(/\\.(?:di|xml)$/i, ''), url: '' });
        } else if (lower.endsWith('.html') || lower.endsWith('.htm')) {
          const buf = await file.arrayBuffer();
          const rawHtml = decodeTextBytesSmart(new Uint8Array(buf));
          const extracted = extractTextFromHtmlString(rawHtml);
          el.rawInput.value = extracted.text;
          processInput(extracted.text, { title: extracted.title || file.name, links: extracted.links, url: '' });
        } else {
          const buf = await file.arrayBuffer();
          const text = decodeTextBytesSmart(new Uint8Array(buf));
          el.rawInput.value = text;
          processInput(text, { title: file.name.replace(/\\.[^.]+$/, ''), url: '' });
        }
      } catch (err) {
        showStatus('檔案讀取失敗：' + (err?.message || '請確認檔案格式為 .pdf / .di / .odt / .docx / .html / .txt'), 'error');
      }
    }

    function getCurrentPayload() {
      const title = el.bulletinTitle.value.trim();
      const isPlain = state.viewMode === 'plain';
      const html = isPlain
        ? el.bulletinPlaintext.value.split(/\\n{2,}/).map((p) => '<p>' + escapeHtml(p).replace(/\\n/g, '<br>') + '</p>').join('\\n')
        : el.bulletinPreview.innerHTML;
      const plainText = isPlain ? el.bulletinPlaintext.value : (el.bulletinPreview.innerText || state.bulletin.plainText);
      return { title, html, plainText };
    }

    async function copyRich() {
      const { title, html, plainText } = getCurrentPayload();
      const fullPlain = title ? title + '\\n\\n' + plainText : plainText;
      try {
        if (window.ClipboardItem && navigator.clipboard?.write) {
          await navigator.clipboard.write([new ClipboardItem({
            'text/html': new Blob([html], { type: 'text/html' }),
            'text/plain': new Blob([fullPlain], { type: 'text/plain' })
          })]);
          state.stepDone.bulletin = true;
          updateStepper();
          flashButton(el.btnCopyRich, '✓ 已複製含排版內容');
          showStatus('✓ 已複製含排版內容！可直接到南新國小公佈欄 CKEditor 按 Ctrl+V 貼上。', 'success');
          return;
        }
      } catch {}
      await copyFallbackText(fullPlain);
      state.stepDone.bulletin = true;
      updateStepper();
      flashButton(el.btnCopyRich, '✓ 已複製內容');
      showStatus('✓ 已複製文字至剪貼簿！', 'success');
    }

    async function copyFallbackText(text) {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return;
      }
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }

    function printBulletin() {
      if (!state.parsed) {
        showStatus('請先貼上公文或載入範例後，再列印公告內容。', 'warn');
        return;
      }
      switchTab('bulletin');
      if (state.viewMode !== 'preview') {
        el.btnViewPreview.click();
      }
      window.print();
    }

    function setupBookmarklet() {
      const isHttp = /^https?:/i.test(window.location.protocol);
      const targetUrl = isHttp ? window.location.href.split('#')[0] : '';
      const scriptBody = buildEdocBridgeScript(targetUrl);
      if (el.edocBookmarkletLink) {
        el.edocBookmarkletLink.href = 'javascript:' + scriptBody;
        el.edocBookmarkletLink.addEventListener('click', (e) => {
          e.preventDefault();
          showStatus('請將此「⚡ 南新公文擷取＆附件下載」按鈕直接「拖曳」到瀏覽器上方的書籤列，再到公文網頁點擊該書籤！（若是無工具列彈出視窗，請點右側複製指令按 F12 貼上）', 'info');
        });
      }
      if (el.btnCopyEdocScript) {
        el.btnCopyEdocScript.addEventListener('click', async () => {
          await copyFallbackText(scriptBody);
          flashButton(el.btnCopyEdocScript, '✓ 已複製指令！請到公文視窗按 F12 貼上');
          showStatus('✓ 已複製「公文擷取＆批次下載附件」指令！請切到公文彈出視窗 → 按鍵盤 F12 → 點 Console（主控台）貼上並按 Enter。', 'success');
        });
      }
      if (el.bookmarkletModeHint && isHttp) {
        el.bookmarkletModeHint.innerHTML =
          '✓ 目前以網頁模式開啟：點擊書籤或執行指令後，除了可在公文頁批次下載附件，點「🚀 複製並直接送回南新小幫手」更會自動帶回本頁完成解析！';
      }
    }

    function consumeBookmarkletHash() {
      if (!window.location.hash.startsWith('#nsps=')) return;
      try {
        const b64 = decodeURIComponent(window.location.hash.slice(6));
        const json = decodeURIComponent(escape(atob(b64)));
        const data = JSON.parse(json);
        history.replaceState(null, '', window.location.pathname + window.location.search);
        if (data?.t) {
          el.rawInput.value = data.t;
          el.sourceUrlInput.value = data.u || '';
          processInput(data.t, { url: data.u || '', title: data.h || '' });
          showStatus('已從公文系統／跨瀏覽器書籤帶入內容並完成解析！', 'success');
        }
      } catch {}
    }

    // 綁定事件
    el.btnOpenHelp.addEventListener('click', () => el.helpModal?.showModal?.());
    el.btnCloseHelp.addEventListener('click', () => el.helpModal?.close?.());
    el.helpModal.addEventListener('click', (e) => {
      if (e.target === el.helpModal) el.helpModal.close();
    });
    el.btnPrintHeader.addEventListener('click', printBulletin);
    el.btnPrintDock.addEventListener('click', printBulletin);

    el.btnPasteClipboard.addEventListener('click', async () => {
      try {
        if (!navigator.clipboard?.readText) throw new Error('no-api');
        const text = await navigator.clipboard.readText();
        if (!text.trim()) {
          showStatus('剪貼簿目前是空的，請先到公文頁或網頁複製文字。', 'warn');
          return;
        }
        el.rawInput.value = text;
        processInput(text);
      } catch {
        el.rawInput.focus();
        showStatus('瀏覽器限制直接讀取剪貼簿，請直接在下方文字框按 Ctrl+V（或手機長按貼上）即可自動解析！', 'info');
      }
    });

    let inputTimer = null;
    el.rawInput.addEventListener('input', () => {
      clearTimeout(inputTimer);
      inputTimer = setTimeout(() => {
        if (el.rawInput.value.trim().length >= 12) {
          processInput(el.rawInput.value, {}, { saveToHistory: false });
        }
      }, 450);
    });

    el.btnParseNow.addEventListener('click', () => processInput(el.rawInput.value));
    el.btnClearInput.addEventListener('click', () => {
      el.rawInput.value = '';
      el.sourceUrlInput.value = '';
      el.rawInput.focus();
    });

    const loadSample = () => {
      el.rawInput.value = SAMPLE_DOC;
      el.sourceUrlInput.value = '';
      processInput(SAMPLE_DOC, { title: '嘉義縣政府函 - 數位閱讀研習', url: 'https://edoc.cyc.edu.tw/demo' });
    };
    el.btnSample.addEventListener('click', loadSample);
    el.btnEmptySample.addEventListener('click', loadSample);

    el.dropzone.addEventListener('click', () => el.fileInput.click());
    el.dropzone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') el.fileInput.click(); });
    el.dropzone.addEventListener('dragover', (e) => { e.preventDefault(); el.dropzone.classList.add('dragover'); });
    el.dropzone.addEventListener('dragleave', () => el.dropzone.classList.remove('dragover'));
    el.dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      el.dropzone.classList.remove('dragover');
      if (e.dataTransfer?.files?.[0]) handleLocalFile(e.dataTransfer.files[0]);
    });
    el.fileInput.addEventListener('change', (e) => {
      if (e.target.files?.[0]) handleLocalFile(e.target.files[0]);
      e.target.value = '';
    });

    el.tabBtnBulletin.addEventListener('click', () => switchTab('bulletin'));
    el.tabBtnCalendar.addEventListener('click', () => switchTab('calendar'));

    el.selectParseMode.addEventListener('change', (e) => {
      state.forceMode = e.target.value;
      if (state.rawText) processInput(state.rawText, state.pageMeta, { saveToHistory: false });
    });

    [
      el.selectTemplate, el.optSimplifyTitle, el.optIncludeAgency, el.optIncludeDocNumber,
      el.optIncludeDates, el.optIncludeAttachments, el.optIncludeUrl, el.optIncludeContact
    ].forEach((c) => c.addEventListener('change', () => { savePreferences(); regenerateBulletin(); }));

    el.btnCopyTitle.addEventListener('click', async () => {
      const t = el.bulletinTitle.value.trim();
      if (!t) return;
      await copyFallbackText(t);
      flashButton(el.btnCopyTitle, '✓ 已複製');
      showStatus('✓ 已複製公佈欄標題！', 'success');
    });

    el.btnViewPreview.addEventListener('click', () => {
      state.viewMode = 'preview';
      el.btnViewPreview.classList.add('active');
      el.btnViewPlain.classList.remove('active');
      el.bulletinPreview.classList.remove('hidden');
      el.bulletinPlaintext.classList.add('hidden');
    });

    el.btnViewPlain.addEventListener('click', () => {
      state.viewMode = 'plain';
      el.btnViewPlain.classList.add('active');
      el.btnViewPreview.classList.remove('active');
      el.bulletinPlaintext.classList.remove('hidden');
      el.bulletinPreview.classList.add('hidden');
    });

    el.btnCopyRich.addEventListener('click', copyRich);
    el.btnCopyPlain.addEventListener('click', async () => {
      const { title, plainText } = getCurrentPayload();
      await copyFallbackText(title ? title + '\\n\\n' + plainText : plainText);
      state.stepDone.bulletin = true;
      updateStepper();
      flashButton(el.btnCopyPlain, '✓ 已複製純文字');
      showStatus('✓ 已複製純文字公告（含標題），可直接貼到 LINE 或群組！', 'success');
    });

    el.btnToggleAllCal.addEventListener('click', () => {
      const all = state.events.every((e) => e.selected);
      state.events.forEach((e) => { e.selected = !all; });
      renderCalendarEvents();
      regenerateBulletin();
    });

    el.btnAddCustomEvent.addEventListener('click', () => {
      const now = new Date();
      const todayIso = formatIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
      state.events.push({
        id: 'ev-custom-' + Date.now(),
        selected: true,
        isDocIssueDate: false,
        label: '手動新增',
        title: state.bulletin.title || '校園重要事項',
        startDate: todayIso,
        endDate: todayIso,
        allDay: true,
        startTime: '09:00',
        endTime: '10:00',
        location: '',
        description: state.bulletin.plainText?.slice(0, 400) || '',
        context: ''
      });
      renderCalendarEvents();
    });

    el.btnDownloadIcs.addEventListener('click', () => {
      const selected = state.events.filter((e) => e.selected && e.startDate);
      if (selected.length === 0) { showStatus('請至少勾選一筆行事曆事件。', 'warn'); return; }
      const ics = buildIcsContent(selected);
      const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const name = (state.bulletin.title || 'nsps-events').replace(/[\\\\/:*?"<>|\\s]+/g, '_').slice(0, 32);
      const a = document.createElement('a');
      a.href = url;
      a.download = name + '.ics';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      state.stepDone.calendar = true;
      updateStepper();
      flashButton(el.btnDownloadIcs, '✓ 已下載 .ics');
      showStatus('✓ 已下載 ' + selected.length + ' 筆事件至 .ics 檔（Apple / Outlook / Google 通用）！', 'success');
    });

    el.btnOpenGcalSelected.addEventListener('click', () => {
      const selected = state.events.filter((e) => e.selected && e.startDate);
      if (selected.length === 0) { showStatus('請至少勾選一筆行事曆事件。', 'warn'); return; }
      if (selected.length > 4 && !confirm('將開啟 ' + selected.length + ' 個 Google 日曆分頁，確定全部開啟？')) return;
      selected.forEach((ev) => window.open(buildGoogleCalendarUrl(ev), '_blank', 'noopener'));
      state.stepDone.calendar = true;
      updateStepper();
      showStatus('✓ 已開啟 ' + selected.length + ' 筆 Google 日曆預填視窗！', 'success');
    });

    el.btnClearHistory.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      state.history = [];
      try { localStorage.removeItem(STORAGE_KEY_HISTORY); } catch {}
      renderHistory();
      showStatus('已清空本機暫存紀錄。', 'info');
    });

    // 初始化
    loadPreferences();
    try { state.history = JSON.parse(localStorage.getItem(STORAGE_KEY_HISTORY) || '[]'); } catch { state.history = []; }
    renderHistory();
    setupBookmarklet();
    updateStepper();
    consumeBookmarkletHash();
  })();
  </script>
</body>
</html>
`;

fs.mkdirSync(path.join(ROOT, 'web'), { recursive: true });
const webOut = path.join(ROOT, 'web', '南新公佈欄小幫手_免安裝版.html');
const rootIndex = path.join(ROOT, 'index.html');
fs.writeFileSync(webOut, html, 'utf8');
fs.writeFileSync(rootIndex, html, 'utf8');
console.log(`Built cross-platform zero-install edition v${VERSION}:`);
console.log(` - ${webOut} (${html.length} bytes)`);
console.log(` - ${rootIndex} (${html.length} bytes)`);
