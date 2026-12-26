/**
 * 嘉義縣公文清單頁（FKI_GRID1）表格內嵌操作膠囊與頂部精簡工具條（ISOLATED World，all_frames 注入）
 *
 * 介面設計參考開源專案 cagoooo/tw-school-gongwen-autofill 的表格內嵌按鈕模式，
 * 針對嘉義縣公文系統（odiscloud.cyhg.gov.tw/USER/USER_LIST_WORK_*.aspx）實作：
 *   - 頂部查詢列旁：🙈 隱藏/顯示、⚙ 設定、目 精簡/完整、📋 複製清單、版本標記
 *   - FKI_GRID1 每列文號下方：🟩 送校網、⬜ 存檔（僅決行頁出現）、🟦 轉寄、🟧 簽辦（開啟該列編輯器並帶出推薦範本）
 *
 * 安全邊界（嚴格遵守）：
 *   1. 絕不改寫原表格文字節點、不更動批次歸檔三道安全機制、不自動按歸檔／傳送／簽章／校網發布。
 *   2. 純本機離線、零外部 CDN、不連網、不存帳密、不碰自然人憑證 PIN。
 *
 * Original inspiration & license notice:
 *   Project: cagoooo/tw-school-gongwen-autofill
 *   Copyright (c) cagoooo
 *   License: MIT License
 */

(function initNspsOdisInlineUi() {
  'use strict';

  const hostname = String(window.location?.hostname || '').toLowerCase();
  const pathname = String(window.location?.pathname || '');
  if (hostname !== 'odiscloud.cyhg.gov.tw') return;

  // 涵蓋 /USER/ 下所有公文清單分頁（主辦／受會／決行／會核），改由 findListTable 精準判斷是否有清單表格
  if (!/^\/USER\//i.test(pathname)) return;

  if (window.__NSPS_ODIS_INLINE_UI_LOADED__) return;
  window.__NSPS_ODIS_INLINE_UI_LOADED__ = true;

  const isCommitPage = /(?:^|\/)USER_LIST_WORK_Commit\.aspx$/i.test(pathname);
  const isSupportPage = /(?:^|\/)USER_LIST_WORK_Support\.aspx$/i.test(pathname);
  const IBTN_NEXT_SELECTOR = 'input[type="image"][id^="FKI_GRID1_ibtnNext_"], input[id^="FKI_GRID1_ibtnNext_"]';
  const EXCLUDE_MENU_RE = /(?:GDMSAction|UltraWebMenu|igmenu)/i;
  const STYLE_ID = 'nsps-odis-inline-style';
  const TOOLBAR_ID = 'nsps-odis-inline-toolbar';
  const ROW_BAR_CLASS = 'nsps-inline-action-bar';
  const THEME_STORAGE_KEY = 'nspsUiTheme';

  const SVG_ICONS = {
    hide: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M1 1l22 22"/></svg>',
    show: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>',
    settings: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
    batch: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 8v13H3V8M1 3h22v5H1zM10 12h4"/></svg>',
    density: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></svg>',
    copy: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    theme: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42"/></svg>',
    bulletin: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/></svg>',
    save: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/></svg>',
    forward: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><polyline points="15 14 20 9 15 4"/><path d="M4 20v-7a4 4 0 0 1 4-4h12"/></svg>',
    sign: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    countersign: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
    archive: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M21 8v13H3V8M1 3h22v5H1z"/></svg>'
  };

  let inlineMod = null;
  let emailMod = null;
  let opinionMod = null;
  let prefs = { hidden: false, compact: false };
  let prefsLoaded = false;
  let currentTheme = 'asiagov';
  let currentRowsData = [];
  let opinionCache = {};

  const THEME_ORDER = ['asiagov', 'vibrant', 'civic'];
  const THEME_LABELS = {
    asiagov: '東亞智慧',
    vibrant: '晴空亮彩',
    civic: 'MODA 觸感'
  };

  function normalizeTheme(theme) {
    return THEME_ORDER.includes(theme) ? theme : 'asiagov';
  }

  function nextThemeOf(theme) {
    const idx = THEME_ORDER.indexOf(normalizeTheme(theme));
    return THEME_ORDER[(idx + 1) % THEME_ORDER.length];
  }

  function applyTheme(theme) {
    currentTheme = normalizeTheme(theme);
    if (document.documentElement) {
      if (currentTheme === 'asiagov') {
        document.documentElement.removeAttribute('data-sf-theme');
      } else {
        document.documentElement.setAttribute('data-sf-theme', currentTheme);
      }
    }
    const themeBtn = document.querySelector(`#${TOOLBAR_ID} .nsps-theme-btn span`);
    if (themeBtn) {
      themeBtn.textContent = THEME_LABELS[currentTheme];
    }
  }

  async function loadModules() {
    if (!inlineMod) {
      inlineMod = await import(chrome.runtime.getURL('lib/odis-inline-actions.js'));
    }
    if (!emailMod) {
      emailMod = await import(chrome.runtime.getURL('lib/email-forward.js'));
    }
    if (!opinionMod) {
      opinionMod = await import(chrome.runtime.getURL('lib/decision-opinion-cache.js'));
    }
    return { inlineMod, emailMod, opinionMod };
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      :root {
        /* 預設主力：東亞智慧行政（日本數位廳 × 新加坡 SGDS） */
        --sf-font: -apple-system, BlinkMacSystemFont, "Noto Sans TC", "Microsoft JhengHei", sans-serif;
        --sf-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        --sf-bg: #f1f6fc;
        --sf-surface: #ffffff;
        --sf-surface-muted: #f0f6fd;
        --sf-surface-hover: #e1eefc;
        --sf-border: #bfd4ec;
        --sf-border-strong: #92b4db;
        --sf-text: #161e29;
        --sf-text-muted: #4b5c73;
        --sf-primary: #0062b8;
        --sf-primary-hover: #004e94;
        --sf-primary-soft: #e3f0fd;
        --sf-green: #0e8a5b;
        --sf-green-hover: #0a6e48;
        --sf-teal: #0b8199;
        --sf-teal-hover: #08677a;
        --sf-amber: #d95b0b;
        --sf-amber-hover: #b84a05;
        --sf-save-bg: #ffffff;
        --sf-save-hover: #f0f6fd;
        --sf-save-text: #1a293d;
        --sf-save-border: #9cb6d4;
        --sf-r-tb: 10px;
        --sf-r-btn: 7px;
        --sf-r-cap: 6px;
        --sf-cap-halo: 0 0 0 1.5px rgba(255, 255, 255, 0.96), 0 1px 3px rgba(0, 70, 140, 0.14);
        --sf-lip-primary: 0 2px 6px rgba(0, 98, 184, 0.25);
        --sf-lip-save: none;
        --sf-press: scale(0.96);
        --sf-motion: 150ms cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      :root[data-sf-theme="vibrant"] {
        /* 切換鍵 B：晴空亮彩膠囊 */
        --sf-bg: #f4f8fc;
        --sf-surface-muted: #f4f8fd;
        --sf-surface-hover: #eaf2fb;
        --sf-border: #dce7f5;
        --sf-border-strong: #bfd2ea;
        --sf-primary: #2563eb;
        --sf-primary-hover: #1d4ed8;
        --sf-primary-soft: #e8f1ff;
        --sf-green: #0ea472;
        --sf-green-hover: #0b8c61;
        --sf-teal: #089bb0;
        --sf-teal-hover: #078193;
        --sf-amber: #ee701b;
        --sf-amber-hover: #d85f0e;
        --sf-r-tb: 999px;
        --sf-r-btn: 999px;
        --sf-r-cap: 999px;
        --sf-cap-halo: 0 0 0 1.5px rgba(255, 255, 255, 0.96), 0 2px 6px rgba(37, 99, 235, 0.16);
        --sf-lip-primary: 0 2px 7px rgba(37, 99, 235, 0.28);
        --sf-lip-save: none;
        --sf-press: scale(0.96);
        --sf-motion: 190ms cubic-bezier(0.34, 1.56, 0.64, 1);
      }
      :root[data-sf-theme="civic"] {
        /* 切換鍵 C：MODA × GOV.UK 觸感高對比 */
        --sf-bg: #f3f6fa;
        --sf-surface-muted: #f1f5f9;
        --sf-surface-hover: #e6edf6;
        --sf-border: #cbd5e1;
        --sf-border-strong: #94a3b8;
        --sf-primary: #0f5bd6;
        --sf-primary-hover: #0b49ad;
        --sf-primary-soft: #e8f0fe;
        --sf-green: #0d8a5c;
        --sf-green-hover: #0a704a;
        --sf-teal: #087e91;
        --sf-teal-hover: #066575;
        --sf-amber: #d95f08;
        --sf-amber-hover: #b84e04;
        --sf-r-tb: 8px;
        --sf-r-btn: 6px;
        --sf-r-cap: 5px;
        --sf-cap-halo: 0 0 0 1.5px rgba(255, 255, 255, 0.95), inset 0 -2px 0 rgba(0, 0, 0, 0.24);
        --sf-lip-primary: inset 0 -2px 0 rgba(7, 36, 92, 0.35);
        --sf-lip-save: inset 0 -2px 0 #cbd5e1;
        --sf-press: translateY(1px);
        --sf-motion: 120ms ease;
      }
      #${TOOLBAR_ID} {
        display: inline-flex;
        align-items: center;
        flex-wrap: nowrap;
        white-space: nowrap;
        gap: 5px;
        padding: 4px 7px;
        margin: 0 0 0 8px;
        vertical-align: middle;
        background: var(--sf-surface-muted);
        border: 1px solid var(--sf-border);
        border-radius: var(--sf-r-tb);
        font-family: var(--sf-font);
      }
      #${TOOLBAR_ID} svg, .${ROW_BAR_CLASS} svg {
        display: inline-block;
        vertical-align: middle;
        flex-shrink: 0;
      }
      .nsps-pill-btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 27px;
        padding: 0 9px;
        border-radius: var(--sf-r-btn);
        border: 1px solid var(--sf-border-strong);
        background: var(--sf-surface);
        color: var(--sf-text);
        font-family: var(--sf-font);
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        line-height: 1;
        white-space: nowrap;
        flex-shrink: 0;
        box-shadow: var(--sf-lip-save);
        transition: all var(--sf-motion);
      }
      .nsps-pill-btn:hover {
        background: var(--sf-surface-hover);
        border-color: var(--sf-primary);
        color: var(--sf-primary);
      }
      .nsps-pill-btn:active { transform: var(--sf-press); }
      .nsps-pill-btn.active {
        background: var(--sf-primary-soft);
        border-color: var(--sf-primary);
        color: var(--sf-primary);
      }
      .nsps-pill-btn.batch-blue {
        background: var(--sf-primary);
        border-color: var(--sf-primary);
        color: #ffffff;
        box-shadow: var(--sf-lip-primary);
      }
      .nsps-pill-btn.batch-blue:hover {
        background: var(--sf-primary-hover);
        border-color: var(--sf-primary-hover);
        color: #ffffff;
      }
      .nsps-tb-badge {
        background: rgba(255, 255, 255, 0.24);
        padding: 0 5px;
        border-radius: 999px;
        font-size: 11px;
        line-height: 16px;
      }
      .nsps-flow-guide {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 25px;
        padding: 0 6px 0 9px;
        border-radius: 999px;
        border: 1px solid var(--sf-border);
        background: var(--sf-primary-soft);
        color: var(--sf-primary);
        font-family: var(--sf-font);
        font-size: 11.5px;
        font-weight: 700;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .nsps-guide-close {
        width: 16px;
        height: 16px;
        border-radius: 999px;
        border: 0;
        background: rgba(0, 98, 184, 0.14);
        color: var(--sf-primary);
        font-size: 11px;
        font-weight: 800;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 0;
      }
      .nsps-guide-close:hover { background: var(--sf-primary); color: #ffffff; }
      .${ROW_BAR_CLASS} {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 4px;
        margin: 4px auto 2px;
        width: 100%;
        max-width: 146px;
        font-family: var(--sf-font);
        transition: max-width var(--sf-motion);
      }
      .${ROW_BAR_CLASS}.nsps-compact {
        max-width: 116px;
        gap: 3px;
      }
      .${ROW_BAR_CLASS}.nsps-hidden { display: none !important; }
      .nsps-row-btn {
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 3px;
        height: 23px;
        padding: 0 5px;
        border-radius: var(--sf-r-cap);
        border: 1px solid transparent;
        font-family: var(--sf-font);
        font-size: 11.5px;
        font-weight: 700;
        cursor: pointer;
        line-height: 1;
        text-decoration: none;
        white-space: nowrap;
        overflow: hidden;
        box-shadow: var(--sf-cap-halo);
        transition: all var(--sf-motion);
      }
      .nsps-row-btn:active { transform: var(--sf-press); }
      .${ROW_BAR_CLASS}.nsps-compact .nsps-row-btn {
        height: 21px;
        padding: 0 4px;
        gap: 2px;
        font-size: 11px;
      }
      .nsps-row-btn.green { background: var(--sf-green); color: #ffffff; }
      .nsps-row-btn.green:hover { background: var(--sf-green-hover); }
      .nsps-row-btn.light { background: var(--sf-save-bg); color: var(--sf-save-text); border-color: var(--sf-save-border); }
      .nsps-row-btn.light:hover { background: var(--sf-save-hover); border-color: var(--sf-primary); color: var(--sf-primary); }
      .nsps-row-btn.teal { background: var(--sf-teal); color: #ffffff; }
      .nsps-row-btn.teal:hover { background: var(--sf-teal-hover); }
      .nsps-row-btn.amber { background: var(--sf-amber); color: #ffffff; }
      .nsps-row-btn.amber:hover { background: var(--sf-amber-hover); }
      .nsps-row-btn.purple { background: #6d28d9; color: #ffffff; }
      .nsps-row-btn.purple:hover { background: #5b21b6; }
      .nsps-row-btn.navy { background: var(--sf-primary); color: #ffffff; }
      .nsps-row-btn.navy:hover { background: var(--sf-primary-hover); }
      .nsps-inline-toast {
        position: fixed;
        bottom: 18px;
        right: 18px;
        z-index: 2147483005;
        padding: 9px 14px;
        border-radius: 8px;
        background: #14263f;
        color: #ffffff;
        font-size: 12.5px;
        font-weight: 700;
        box-shadow: 0 8px 20px rgba(15, 35, 60, 0.24);
        font-family: var(--sf-font);
      }
      .nsps-opinion-pill {
        display: inline-block;
        margin-top: 4px;
        padding: 2px 7px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
        line-height: 1.35;
        max-width: 180px;
        word-break: break-word;
        font-family: var(--sf-font);
      }
      .nsps-opinion-pill.runi {
        background: #e2f7ee;
        border: 1px solid #7adbb5;
        color: #076944;
      }
      .nsps-opinion-pill.other {
        background: #fef7e0;
        border: 1px solid #ecc154;
        color: #7d4a05;
      }
      .nsps-unit-opinions {
        margin-top: 3px;
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 10.5px;
        color: var(--sf-text-muted);
        font-family: var(--sf-font);
      }
      .nsps-unit-opinion-line {
        background: var(--sf-surface-muted);
        border: 1px solid var(--sf-border);
        border-radius: 4px;
        padding: 1px 5px;
        line-height: 1.35;
        max-width: 180px;
        word-break: break-word;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function showToast(msg, durationMs = 2400) {
    const old = document.querySelector('.nsps-inline-toast');
    if (old) old.remove();
    const div = document.createElement('div');
    div.className = 'nsps-inline-toast';
    div.textContent = msg;
    document.body?.appendChild(div);
    setTimeout(() => div.remove(), durationMs);
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    try {
      const st = window.getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    } catch {
      return false;
    }
  }

  /**
   * 尋找主辦／受會／決行／會核各分頁的主清單表格（優先 FKI_GRID*，備援表頭含文號＋主旨的表格，排除選單表）
   */
  function findListTable(iMod) {
    const allTables = Array.from(document.querySelectorAll('table')).filter((t) => {
      if (t.closest('#nsps-odis-archive-root')) return false;
      if (EXCLUDE_MENU_RE.test(`${t.id} ${t.className}`)) return false;
      return isVisible(t) && t.querySelectorAll('tr').length >= 2;
    });

    const fkiTables = allTables
      .filter((t) => /^FKI_GRID/i.test(t.id || ''))
      .sort(
        (a, b) =>
          Number(b.id === 'FKI_GRID1') - Number(a.id === 'FKI_GRID1') ||
          b.querySelectorAll('tr').length - a.querySelectorAll('tr').length
      );
    if (fkiTables.length > 0) return fkiTables[0];

    // 備援（主辦／受會／會核分頁若表格 ID 非 FKI_GRID）：依表頭同時含文號與主旨定位
    let best = null;
    let bestScore = -1;
    for (const t of allTables) {
      const { headers } = extractHeaders(t);
      const map = iMod.mapInlineListHeaders(headers);
      let score = 0;
      if (map.docNoIdx >= 0) score += 5;
      if (map.subjectIdx >= 0) score += 5;
      if (map.agencyIdx >= 0) score += 3;
      if (score >= 8 && score > bestScore) {
        bestScore = score;
        best = t;
      }
    }
    return best;
  }

  function extractHeaders(table) {
    const theadRow = table.querySelector('thead tr');
    if (theadRow) {
      return {
        headerRow: theadRow,
        headers: Array.from(theadRow.querySelectorAll('th, td')).map((c) => (c.textContent || '').replace(/\s+/g, ' ').trim())
      };
    }
    const rows = Array.from(table.querySelectorAll('tr')).filter((r) => r.closest('table') === table);
    const thRow = rows.find((r) => r.querySelectorAll(':scope > th').length >= 2);
    if (thRow) {
      return {
        headerRow: thRow,
        headers: Array.from(thRow.querySelectorAll(':scope > th, :scope > td')).map((c) => (c.textContent || '').replace(/\s+/g, ' ').trim())
      };
    }
    const firstRow = rows.find((r) => r.querySelectorAll(':scope > td').length >= 3);
    if (firstRow) {
      return {
        headerRow: firstRow,
        headers: Array.from(firstRow.querySelectorAll(':scope > td')).map((c) => (c.textContent || '').replace(/\s+/g, ' ').trim())
      };
    }
    return { headerRow: null, headers: [] };
  }

  /**
   * 尋找該列原本的「製作／編輯」圖示或連結（嚴格排除 ibtnNext、歸檔、刪除、退回按鈕）
   */
  function findRowEditTrigger(tr) {
    const candidates = Array.from(
      tr.querySelectorAll('input[type="image"], a, button, img[onclick]')
    ).filter((el) => {
      if (el.closest(`.${ROW_BAR_CLASS}`)) return false;
      if (!isVisible(el) || el.disabled) return false;
      const meta = [
        el.id || '',
        el.name || '',
        el.getAttribute('title') || '',
        el.getAttribute('alt') || '',
        el.getAttribute('src') || '',
        el.getAttribute('onclick') || '',
        el.textContent || ''
      ].join(' ');
      if (/ibtnNext|傳送至下一關|歸檔|刪除|退回|作廢/i.test(meta)) return false;
      return /(?:製作|編輯|簽辦|開啟|處理|edit|pencil|write|doceditor|ibtnEdit|ibtnDoc)/i.test(meta);
    });
    return candidates[0] || null;
  }

  /**
   * 尋找該列開啟「完整公文檢視／編輯頁（含本文與附件）」的觸發控制項
   * 優先序：ibtnSIGN（EDMS_Open_File，含本文與文稿總管附件）→ FKI_GDOC_SHOW1（EDOCWinOpen）→ 一般製作圖示
   * 嚴格排除 ibtnNext、歸檔、刪除、退回按鈕。
   */
  function findRowDocViewTrigger(tr) {
    const signBtn = tr.querySelector('input[id^="FKI_GRID1_ibtnSIGN_"]');
    if (signBtn && isVisible(signBtn) && !signBtn.disabled) return signBtn;
    const edocLink = tr.querySelector('a[id^="FKI_GRID1_FKI_GDOC_SHOW1_"]');
    if (edocLink && isVisible(edocLink)) return edocLink;
    return findRowEditTrigger(tr);
  }

  /**
   * 判斷該列公文是否僅有「承辦資訊」「併辦/彙辦」兩個工作項目（僅保留「轉寄」按鈕）
   * 不再使用寬鬆的「處理／開啟」關鍵字，嚴格以該列是否具備「電子本文（EDOCWinOpen）」、
   * 「線上簽辦編輯器（EDMS_Open_File / ibtnSIGN）」或「GDMSAction 選單項目」判定。
   */
  function isRowForwardOnly(tr, iMod) {
    // 1. 若該列屬性直接綁定 GDMSAction 處理選單（如 ctl00 / ctl01 / ctl02），先檢查選單項目
    const actionSources = Array.from(tr.querySelectorAll('a, input, img, td, span'))
      .map((el) => `${el.getAttribute('onclick') || ''} ${el.getAttribute('onmouseover') || ''} ${el.getAttribute('href') || ''}`)
      .join(' ');
    const menuPrefixMatch = actionSources.match(/(GDMSAction\w*ctl\d+)/i);
    if (menuPrefixMatch) {
      const prefix = menuPrefixMatch[1];
      const menuTable =
        document.getElementById(`${prefix}UltraWebMenu_MainM`) ||
        document.querySelector(`table[id^="${prefix}"]`);
      if (menuTable) {
        const items = Array.from(menuTable.querySelectorAll('td, span, a'))
          .filter((n) => n.children.length === 0)
          .map((n) => (n.textContent || '').replace(/\s+/g, ' ').trim())
          .filter(Boolean);
        if (items.length > 0) {
          return iMod.isForwardOnlyActionMenu(items);
        }
      }
    }

    // 2. 嚴格檢查該列是否真的有「電子本文」或「線上簽辦編輯器」可見控制項
    const hasSignEditor = Array.from(
      tr.querySelectorAll('input[id^="FKI_GRID1_ibtnSIGN_"], [onclick*="EDMS_Open_File"], [href*="EDMS_Open_File"], [onclick*="DocEditorHome"]')
    ).some((el) => !el.closest(`.${ROW_BAR_CLASS}`) && isVisible(el) && !el.disabled);

    const hasEdocViewer = Array.from(
      tr.querySelectorAll('a[id^="FKI_GRID1_FKI_GDOC_SHOW1_"], [onclick*="EDOCWinOpen"], [href*="EDOCWinOpen"]')
    ).some((el) => !el.closest(`.${ROW_BAR_CLASS}`) && isVisible(el));

    const hasNext = Array.from(tr.querySelectorAll(IBTN_NEXT_SELECTOR)).some(
      (el) => isVisible(el) && !el.disabled
    );

    if (!hasSignEditor && !hasEdocViewer && !hasNext) return true;
    return false;
  }

  function downloadTextFile(filename, content) {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyText(text) {
    if (!text) return false;
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch {
        return false;
      }
    }
  }

  async function savePrefs(next) {
    prefs = next;
    if (inlineMod) {
      await chrome.storage.local.set({ [inlineMod.STORAGE_KEY_INLINE_PREFS]: prefs }).catch(() => {});
    }
  }

  /**
   * 掛載頂部精簡控制工具條（優先嵌於查詢按鈕旁，否則掛於 FKI_GRID1 上方）
   */
  function renderTopToolbar(table, iMod) {
    const existing = document.getElementById(TOOLBAR_ID);
    if (existing) existing.remove();

    const bar = document.createElement('div');
    bar.id = TOOLBAR_ID;

    const btnHide = document.createElement('button');
    btnHide.type = 'button';
    btnHide.className = `nsps-pill-btn${prefs.hidden ? ' active' : ''}`;
    btnHide.innerHTML = prefs.hidden ? `${SVG_ICONS.show}<span>展開快轉</span>` : `${SVG_ICONS.hide}<span>收合工具</span>`;
    btnHide.title = '隱藏或顯示表格內的快捷按鈕';
    btnHide.addEventListener('click', (e) => {
      e.stopPropagation();
      const next = { ...prefs, hidden: !prefs.hidden };
      prefs = next;
      // 0ms 即時切換顯示狀態，背景非同步寫入 storage
      for (const rowBar of document.querySelectorAll(`.${ROW_BAR_CLASS}`)) {
        rowBar.classList.toggle('nsps-hidden', next.hidden);
      }
      btnHide.classList.toggle('active', next.hidden);
      btnHide.innerHTML = next.hidden ? `${SVG_ICONS.show}<span>展開快轉</span>` : `${SVG_ICONS.hide}<span>收合工具</span>`;
      savePrefs(next);
    });

    const btnSettings = document.createElement('button');
    btnSettings.type = 'button';
    btnSettings.className = 'nsps-pill-btn';
    btnSettings.innerHTML = `${SVG_ICONS.settings}<span>設定</span>`;
    btnSettings.title = '開啟校務快轉設定（職務範本、關鍵字規則、收件群組與檔號對照）';
    btnSettings.addEventListener('click', (e) => {
      e.stopPropagation();
      chrome.runtime.sendMessage({ type: 'OPEN_ASSISTANT_PANEL' }, () => {});
    });

    let btnBatchArchive = null;
    if (isCommitPage) {
      btnBatchArchive = document.createElement('button');
      btnBatchArchive.type = 'button';
      btnBatchArchive.className = 'nsps-pill-btn batch-blue';
      btnBatchArchive.innerHTML = `${SVG_ICONS.batch}<span>批次歸檔</span><span class="nsps-tb-badge">${currentRowsData.length}</span>`;
      btnBatchArchive.title = '開啟批次歸檔核對視窗（預設全不勾、二次確認、待確認不重送）';
      btnBatchArchive.addEventListener('click', (e) => {
        e.stopPropagation();
        window.dispatchEvent(new CustomEvent('nsps:open-batch-archive', { detail: {} }));
      });
    }

    const btnCopyList = document.createElement('button');
    btnCopyList.type = 'button';
    btnCopyList.className = 'nsps-pill-btn';
    btnCopyList.innerHTML = `${SVG_ICONS.copy}<span>複製清單</span>`;
    btnCopyList.title = '複製目前清單（公文文號、來文機關、主旨）';
    btnCopyList.addEventListener('click', async (e) => {
      e.stopPropagation();
      const text = iMod.formatDocListForCopy(currentRowsData);
      if (!text) {
        showToast('目前清單無可複製資料');
        return;
      }
      const ok = await copyText(text);
      showToast(ok ? `已複製 ${currentRowsData.length} 筆公文清單` : '複製失敗');
    });

    const btnTheme = document.createElement('button');
    btnTheme.type = 'button';
    btnTheme.className = 'nsps-pill-btn nsps-theme-btn';
    btnTheme.innerHTML = `${SVG_ICONS.theme}<span>${THEME_LABELS[currentTheme]}</span>`;
    btnTheme.title = '一鍵循環切換風格：東亞智慧 → 晴空亮彩 → MODA 觸感（跨頁同步）';
    btnTheme.addEventListener('click', (e) => {
      e.stopPropagation();
      const nextTheme = nextThemeOf(currentTheme);
      applyTheme(nextTheme);
      chrome.storage.local.set({ [THEME_STORAGE_KEY]: nextTheme }).catch(() => {});
      showToast(`已切換風格：${THEME_LABELS[nextTheme]}`);
    });

    const guideDismissed = window.sessionStorage?.getItem('nspsFlowGuideDismissed') === '1';
    let guideSpan = null;
    if (!guideDismissed) {
      guideSpan = document.createElement('span');
      guideSpan.className = 'nsps-flow-guide';
      guideSpan.id = 'nsps-odis-flow-guide';
      const guideText = document.createElement('span');
      guideText.textContent = isCommitPage
        ? '引導：傳送至下一關 → 看批示 → 傳送歸檔 → PIN（手動）'
        : '引導：開啟公文 → 簽辦';
      const guideClose = document.createElement('button');
      guideClose.type = 'button';
      guideClose.className = 'nsps-guide-close';
      guideClose.textContent = '×';
      guideClose.title = '暫時隱藏步驟引導';
      guideClose.addEventListener('click', (e) => {
        e.stopPropagation();
        try {
          window.sessionStorage?.setItem('nspsFlowGuideDismissed', '1');
        } catch {
          // ignore
        }
        guideSpan?.remove();
      });
      guideSpan.title = isCommitPage
        ? '嘉義縣決行公文官方歸檔流程（僅提示，PIN 永遠由本人手動輸入）'
        : '嘉義縣公文承辦流程（開啟後可使用左下角簽辦範本，只填不送）';
      guideSpan.append(guideText, guideClose);
    }

    const barItems = [btnHide, btnSettings];
    if (btnBatchArchive) barItems.push(btnBatchArchive);
    barItems.push(btnCopyList, btnTheme);
    if (guideSpan) barItems.push(guideSpan);
    bar.append(...barItems);

    // 主辦／受會／決行／會核四分頁統一：優先緊接在「查詢」按鈕右側同一行（絕不折成第二行）
    const queryBtn = Array.from(
      document.querySelectorAll('input[type="submit"], input[type="button"], input[type="image"], button, a')
    ).find((el) => {
      if (!isVisible(el)) return false;
      if (el.closest('table[id^="FKI_GRID"]')) return false;
      const meta = `${el.value || ''} ${el.textContent || ''} ${el.getAttribute('alt') || ''} ${el.getAttribute('title') || ''} ${el.id || ''} ${el.name || ''}`;
      return /查\s*詢|btnQuery|ibtnQuery|btnSearch/i.test(meta);
    });
    const fallbackSearchInput = !queryBtn
      ? Array.from(document.querySelectorAll('input[type="text"]')).find((el) => {
          if (!isVisible(el)) return false;
          if (el.closest('table[id^="FKI_GRID"]')) return false;
          const rowText = (el.closest('tr, div, p')?.textContent || '').replace(/\s+/g, '');
          return /公文文號|文號/.test(rowText);
        })
      : null;
    const anchorEl = queryBtn || fallbackSearchInput;

    if (anchorEl && anchorEl.parentElement) {
      const parentTd = anchorEl.closest('td');
      if (parentTd) {
        parentTd.style.whiteSpace = 'nowrap';
        parentTd.style.verticalAlign = 'middle';
        parentTd.style.width = 'auto';
        const layoutTable = parentTd.closest('table');
        if (layoutTable && !/^FKI_GRID/i.test(layoutTable.id || '')) {
          layoutTable.style.width = 'auto';
        }
      } else {
        anchorEl.parentElement.style.whiteSpace = 'nowrap';
        anchorEl.parentElement.style.display = 'inline-flex';
        anchorEl.parentElement.style.alignItems = 'center';
        anchorEl.parentElement.style.flexWrap = 'nowrap';
      }
      anchorEl.style.verticalAlign = 'middle';
      anchorEl.insertAdjacentElement('afterend', bar);
    } else {
      // 決行公文／會核公文頁無查詢鈕：直接嵌入上方淺藍狀態橫條（「目前資料共…／每頁顯示／友善列印」）左側同一行
      const infoRow = Array.from(document.querySelectorAll('tr')).find((tr) => {
        if (!isVisible(tr) || tr.closest('table[id^="FKI_GRID"]')) return false;
        const txt = (tr.textContent || '').replace(/\s+/g, '');
        return /目前資料共|每頁顯示|友善列印/.test(txt) && tr.querySelectorAll('tr').length === 0;
      });
      if (infoRow) {
        const rowTds = Array.from(infoRow.querySelectorAll(':scope > td'));
        const emptyLeftTd = rowTds.find((td) => !(td.textContent || '').replace(/\s+/g, '') && !td.querySelector('select, input, a'));
        bar.style.margin = '2px 6px 2px 4px';
        if (emptyLeftTd) {
          emptyLeftTd.style.whiteSpace = 'nowrap';
          emptyLeftTd.style.verticalAlign = 'middle';
          emptyLeftTd.style.textAlign = 'left';
          emptyLeftTd.appendChild(bar);
        } else if (rowTds.length > 0) {
          const td = rowTds[0];
          const rightWrap = document.createElement('div');
          rightWrap.style.cssText = 'display:inline-flex;flex-direction:column;align-items:flex-end;margin-left:auto;';
          while (td.firstChild) rightWrap.appendChild(td.firstChild);
          const flexRow = document.createElement('div');
          flexRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;flex-wrap:nowrap;';
          flexRow.append(bar, rightWrap);
          td.appendChild(flexRow);
        }
      } else if (table && table.parentElement) {
        bar.style.margin = '4px 0 6px 0';
        table.insertAdjacentElement('beforebegin', bar);
      }
    }
  }

  let forwardModalHost = null;

  /**
   * 開啟頁內 Shadow DOM「✉️ 轉寄公文」預覽與群組選擇視窗：
   *   - 秒開帶入清單文號／來文機關／主旨與速件判斷
   *   - 支援收件群組快速勾選與就地新增、補充說明快選
   *   - 提供「補抓完整公文與附件清單」按需背景擷取（零干擾）
   *   - 支援「開啟 Gmail 撰寫視窗（主力）」、「複製轉寄文字」、「本機信箱（mailto）」三種輸出（絕不自動寄出）
   */
  async function openForwardModal(item, tr, eMod) {
    if (forwardModalHost) {
      forwardModalHost.remove();
      forwardModalHost = null;
    }

    const docTrigger = findRowDocViewTrigger(tr);
    const stored = await chrome.storage.local.get(eMod.STORAGE_KEY_EMAIL_GROUPS).catch(() => ({}));
    let groups = eMod.normalizeEmailGroups(stored?.[eMod.STORAGE_KEY_EMAIL_GROUPS]);
    const selectedGroupIds = new Set();
    let fetchedSummary = '';
    let fetchedAttachments = [];
    let isFetchingDoc = false;

    const host = document.createElement('div');
    host.id = 'nsps-odis-forward-root';
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483200;font-family:-apple-system,BlinkMacSystemFont,"Noto Sans TC","Microsoft JhengHei",sans-serif;';
    if (currentTheme !== 'asiagov') host.setAttribute('data-sf-theme', currentTheme);
    document.body.appendChild(host);
    forwardModalHost = host;

    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial;
        font-family: -apple-system, BlinkMacSystemFont, "Noto Sans TC", "Microsoft JhengHei", sans-serif;
        --surface: #ffffff;
        --surface-muted: #f0f6fd;
        --border: #bfd4ec;
        --border-strong: #92b4db;
        --text: #161e29;
        --text-muted: #4b5c73;
        --primary: #0062b8;
        --primary-hover: #004e94;
        --primary-soft: #e3f0fd;
        --teal: #0b8199;
        --teal-hover: #08677a;
        --safe-bg: #e2f7ee;
        --safe-border: #7adbb5;
        --safe-text: #076944;
        --warn-bg: #fef7e0;
        --warn-border: #ecc154;
        --warn-text: #7d4a05;
        --radius: 12px;
      }
      :host([data-sf-theme="vibrant"]) {
        --surface-muted: #f4f8fd;
        --border: #dce7f5;
        --primary: #2563eb;
        --primary-hover: #1d4ed8;
        --primary-soft: #e8f1ff;
        --teal: #089bb0;
        --radius: 16px;
      }
      :host([data-sf-theme="civic"]) {
        --surface-muted: #f1f5f9;
        --border: #cbd5e1;
        --border-strong: #94a3b8;
        --primary: #0f5bd6;
        --primary-hover: #0b49ad;
        --primary-soft: #e8f0fe;
        --teal: #087e91;
        --radius: 10px;
      }
      * { box-sizing: border-box; }
      .backdrop {
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.48);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      .modal {
        width: min(640px, 96vw);
        max-height: 90vh;
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: var(--radius);
        box-shadow: 0 18px 44px rgba(15, 23, 42, 0.24);
        display: flex;
        flex-direction: column;
        overflow: hidden;
        color: var(--text);
        font-size: 13px;
      }
      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 16px;
        background: var(--surface-muted);
        border-bottom: 1px solid var(--border);
      }
      .head-title {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 14.5px;
        font-weight: 800;
      }
      .tag-safe {
        font-size: 11px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 999px;
        background: var(--safe-bg);
        border: 1px solid var(--safe-border);
        color: var(--safe-text);
      }
      .btn-x {
        border: 0;
        background: transparent;
        font-size: 18px;
        line-height: 1;
        color: var(--text-muted);
        cursor: pointer;
        padding: 4px 6px;
        border-radius: 6px;
      }
      .btn-x:hover { background: var(--primary-soft); color: var(--primary); }
      .body {
        padding: 14px 16px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .row-label {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 12px;
        font-weight: 700;
        color: var(--text-muted);
        margin-bottom: 4px;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
      }
      .chip {
        border: 1px solid var(--border-strong);
        background: var(--surface);
        color: var(--text);
        border-radius: 999px;
        padding: 4px 10px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      .chip:hover { border-color: var(--primary); color: var(--primary); }
      .chip.active {
        background: var(--primary);
        border-color: var(--primary);
        color: #fff;
      }
      .chip.dashed { border-style: dashed; color: var(--primary); }
      .grid-2 {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }
      input[type="text"], textarea {
        width: 100%;
        border: 1px solid var(--border-strong);
        border-radius: 7px;
        padding: 7px 9px;
        font-size: 12.5px;
        font-family: inherit;
        color: var(--text);
        background: var(--surface);
      }
      input[type="text"]:focus, textarea:focus {
        outline: 2px solid var(--primary-soft);
        border-color: var(--primary);
      }
      textarea { resize: vertical; line-height: 1.5; }
      .inline-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 10px;
        background: var(--surface-muted);
        border: 1px solid var(--border);
        border-radius: 8px;
      }
      .check-wrap {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12.5px;
        font-weight: 700;
        cursor: pointer;
      }
      .btn {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        height: 32px;
        padding: 0 12px;
        border-radius: 7px;
        border: 1px solid var(--border-strong);
        background: var(--surface);
        color: var(--text);
        font-size: 12.5px;
        font-weight: 700;
        cursor: pointer;
        font-family: inherit;
      }
      .btn:hover:not(:disabled) { border-color: var(--primary); color: var(--primary); background: var(--primary-soft); }
      .btn:disabled { opacity: 0.55; cursor: not-allowed; }
      .btn-primary {
        background: var(--primary);
        border-color: var(--primary);
        color: #fff;
      }
      .btn-primary:hover:not(:disabled) { background: var(--primary-hover); border-color: var(--primary-hover); color: #fff; }
      .btn-teal {
        background: var(--teal);
        border-color: var(--teal);
        color: #fff;
      }
      .btn-teal:hover:not(:disabled) { background: var(--teal-hover); border-color: var(--teal-hover); color: #fff; }
      .add-group-box {
        display: none;
        padding: 8px 10px;
        background: var(--surface-muted);
        border: 1px dashed var(--border-strong);
        border-radius: 8px;
        gap: 6px;
        flex-direction: column;
      }
      .add-group-box.open { display: flex; }
      .att-hint {
        display: none;
        padding: 7px 10px;
        border-radius: 7px;
        background: var(--warn-bg);
        border: 1px solid var(--warn-border);
        color: var(--warn-text);
        font-size: 12px;
        line-height: 1.45;
      }
      .att-hint.show { display: block; }
      .foot {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 10px 16px;
        background: var(--surface-muted);
        border-top: 1px solid var(--border);
      }
      .foot-actions { display: flex; flex-wrap: wrap; gap: 6px; }
    `;

    const backdrop = document.createElement('div');
    backdrop.className = 'backdrop';
    backdrop.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-label="轉寄公文">
        <div class="head">
          <div class="head-title">
            <span>✉️ 轉寄公文</span>
            <span class="tag-safe">不自動寄出・由本人確認</span>
          </div>
          <button type="button" class="btn-x" id="btn-close" title="關閉">×</button>
        </div>
        <div class="body">
          <div>
            <div class="row-label">
              <span>收件群組（點擊快速勾選）</span>
              <button type="button" class="chip dashed" id="btn-toggle-add-group">＋ 新增群組</button>
            </div>
            <div class="chips" id="group-chips"></div>
            <div class="add-group-box" id="add-group-box">
              <div class="grid-2">
                <input type="text" id="input-new-grp-name" placeholder="群組名稱（如：行政主管）" />
                <input type="text" id="input-new-grp-emails" placeholder="Email（逗號分隔）" />
              </div>
              <div style="display:flex;justify-content:flex-end;gap:6px;">
                <button type="button" class="btn" id="btn-cancel-new-grp" style="height:28px;">取消</button>
                <button type="button" class="btn btn-primary" id="btn-save-new-grp" style="height:28px;">儲存群組</button>
              </div>
            </div>
          </div>

          <div class="grid-2">
            <div>
              <div class="row-label"><span>收件人（To）</span></div>
              <input type="text" id="input-to" placeholder="可手填或點上方群組帶入" />
            </div>
            <div>
              <div class="row-label"><span>副本（CC，選填）</span></div>
              <input type="text" id="input-cc" placeholder="選填，逗號分隔" />
            </div>
          </div>

          <div class="inline-bar">
            <label class="check-wrap">
              <input type="checkbox" id="chk-urgent" />
              <span>標示【速件】</span>
            </label>
            <div style="display:flex;align-items:center;gap:6px;">
              <button type="button" class="btn" id="btn-fetch-doc" style="height:28px;${docTrigger ? '' : 'display:none;'}">📄 補抓完整公文與附件清單</button>
            </div>
          </div>

          <div>
            <div class="row-label">
              <span>承辦補充說明（選填）</span>
              <span class="chips" id="note-presets">
                <button type="button" class="chip" data-note="請參閱辦理。">請參閱辦理</button>
                <button type="button" class="chip" data-note="請於限期前協助填報或回覆，謝謝。">限期回覆</button>
                <button type="button" class="chip" data-note="轉知相關人員參閱。">轉知參閱</button>
              </span>
            </div>
            <input type="text" id="input-note" placeholder="例：請參閱附件並於限期前協助辦理" />
          </div>

          <div class="att-hint" id="att-hint"></div>

          <div>
            <div class="row-label"><span>信件主旨</span></div>
            <input type="text" id="input-subject" />
          </div>

          <div>
            <div class="row-label"><span>信件內文（可直接微調）</span></div>
            <textarea id="input-body" rows="7"></textarea>
          </div>
        </div>
        <div class="foot">
          <button type="button" class="btn" id="btn-copy-text">📋 複製轉寄文字</button>
          <div class="foot-actions">
            <button type="button" class="btn" id="btn-mailto">📮 本機信箱</button>
            <button type="button" class="btn btn-primary" id="btn-open-gmail">✉️ 開啟 Gmail 撰寫視窗</button>
          </div>
        </div>
      </div>
    `;

    shadow.append(style, backdrop);

    const q = (sel) => shadow.querySelector(sel);
    const els = {
      btnClose: q('#btn-close'),
      groupChips: q('#group-chips'),
      btnToggleAddGroup: q('#btn-toggle-add-group'),
      addGroupBox: q('#add-group-box'),
      inputNewGrpName: q('#input-new-grp-name'),
      inputNewGrpEmails: q('#input-new-grp-emails'),
      btnCancelNewGrp: q('#btn-cancel-new-grp'),
      btnSaveNewGrp: q('#btn-save-new-grp'),
      inputTo: q('#input-to'),
      inputCc: q('#input-cc'),
      chkUrgent: q('#chk-urgent'),
      btnFetchDoc: q('#btn-fetch-doc'),
      inputNote: q('#input-note'),
      notePresets: q('#note-presets'),
      attHint: q('#att-hint'),
      inputSubject: q('#input-subject'),
      inputBody: q('#input-body'),
      btnCopyText: q('#btn-copy-text'),
      btnMailto: q('#btn-mailto'),
      btnOpenGmail: q('#btn-open-gmail')
    };

    const closeForwardModal = () => {
      if (isFetchingDoc) {
        chrome.runtime.sendMessage({ type: 'FORWARD_FETCH_DOC_CANCEL' }, () => {});
      }
      host.remove();
      if (forwardModalHost === host) forwardModalHost = null;
    };

    els.btnClose.addEventListener('click', closeForwardModal);
    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop) closeForwardModal();
    });

    const initialUrgent = eMod.detectUrgentDoc({
      speed: item.speed,
      subject: item.subject
    });
    els.chkUrgent.checked = initialUrgent;

    function rebuildDraft() {
      const draft = eMod.buildForwardMailto({
        parsed: {
          docNumber: item.docNo,
          agency: item.agency,
          subject: item.subject,
          speed: item.speed
        },
        summaryText: fetchedSummary,
        customNote: els.inputNote.value || '',
        attachmentNames: fetchedAttachments,
        toEmails: els.inputTo.value || '',
        ccEmails: els.inputCc.value || '',
        forceUrgent: els.chkUrgent.checked
      });
      els.inputSubject.value = draft.subject;
      els.inputBody.value = draft.body;
      if (fetchedAttachments.length > 0) {
        els.attHint.textContent = '';
        const textWrap = document.createElement('div');
        const previewNames = fetchedAttachments.slice(0, 3).join('、') + (fetchedAttachments.length > 3 ? ` 等 ${fetchedAttachments.length} 項` : '');
        textWrap.textContent = `📎 偵測到 ${fetchedAttachments.length} 項附件（${previewNames}）。Gmail 網頁版無法自動夾帶本機檔案：請先點下方按鈕從公文頁右側「文稿總管」或校務快轉下載至電腦「下載」資料夾，再於 Gmail 撰寫視窗按 📎 迴紋針圖示夾帶。`;
        els.attHint.appendChild(textWrap);

        if (docTrigger) {
          const btnRow = document.createElement('div');
          btnRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;';

          const btnOpenDocForAtt = document.createElement('button');
          btnOpenDocForAtt.type = 'button';
          btnOpenDocForAtt.className = 'btn';
          btnOpenDocForAtt.style.height = '26px';
          btnOpenDocForAtt.style.fontSize = '11.5px';
          btnOpenDocForAtt.textContent = '📂 開啟公文下載附件';
          btnOpenDocForAtt.addEventListener('click', () => {
            docTrigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
            showToast('已開啟該件公文，請於右側「文稿總管」下載附件');
          });

          const btnBatchAtt = document.createElement('button');
          btnBatchAtt.type = 'button';
          btnBatchAtt.className = 'btn';
          btnBatchAtt.style.height = '26px';
          btnBatchAtt.style.fontSize = '11.5px';
          btnBatchAtt.textContent = '📥 用校務快轉批次下載附件';
          btnBatchAtt.addEventListener('click', () => {
            const fallbackText = iMod.buildInlineBulletinText(item);
            chrome.runtime.sendMessage(
              {
                type: 'BULLETIN_EXTRACT_PREPARE',
                expectedDocNo: item.docNo || '',
                fallbackText,
                title: item.subject || item.docNo
              },
              () => {
                docTrigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
                showToast('正在開啟公文並帶入校務快轉附件下載清單…');
              }
            );
          });

          btnRow.append(btnOpenDocForAtt, btnBatchAtt);
          els.attHint.appendChild(btnRow);
        }
        els.attHint.classList.add('show');
      } else {
        els.attHint.classList.remove('show');
      }
      return draft;
    }

    function syncSelectedGroupEmails() {
      const merged = [];
      for (const g of groups) {
        if (selectedGroupIds.has(g.id)) merged.push(...g.emails);
      }
      const unique = eMod.parseEmailList(merged);
      els.inputTo.value = unique.join(', ');
    }

    function renderGroupChips() {
      els.groupChips.textContent = '';
      if (groups.length === 0) {
        const empty = document.createElement('span');
        empty.style.cssText = 'font-size:12px;color:var(--text-muted);';
        empty.textContent = '尚未建立收件群組，可直接於下方輸入 Email 或按右上角「＋ 新增群組」。';
        els.groupChips.appendChild(empty);
        return;
      }
      for (const g of groups) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `chip${selectedGroupIds.has(g.id) ? ' active' : ''}`;
        chip.textContent = `${g.name} (${g.emails.length})`;
        chip.title = g.emails.join(', ');
        chip.addEventListener('click', () => {
          if (selectedGroupIds.has(g.id)) selectedGroupIds.delete(g.id);
          else selectedGroupIds.add(g.id);
          renderGroupChips();
          syncSelectedGroupEmails();
        });
        els.groupChips.appendChild(chip);
      }
    }

    els.btnToggleAddGroup.addEventListener('click', () => {
      els.addGroupBox.classList.toggle('open');
      if (els.addGroupBox.classList.contains('open')) els.inputNewGrpName.focus();
    });
    els.btnCancelNewGrp.addEventListener('click', () => {
      els.addGroupBox.classList.remove('open');
    });
    els.btnSaveNewGrp.addEventListener('click', async () => {
      const res = eMod.upsertEmailGroup(groups, {
        name: els.inputNewGrpName.value,
        emails: els.inputNewGrpEmails.value
      });
      if (!res.ok) {
        showToast(res.error || '請確認群組名稱與 Email 格式');
        return;
      }
      groups = res.groups;
      await chrome.storage.local.set({ [eMod.STORAGE_KEY_EMAIL_GROUPS]: groups }).catch(() => {});
      selectedGroupIds.add(res.saved.id);
      els.inputNewGrpName.value = '';
      els.inputNewGrpEmails.value = '';
      els.addGroupBox.classList.remove('open');
      renderGroupChips();
      syncSelectedGroupEmails();
      showToast(`已儲存收件群組「${res.saved.name}」`);
    });

    els.chkUrgent.addEventListener('change', rebuildDraft);
    els.inputNote.addEventListener('input', rebuildDraft);
    els.notePresets.querySelectorAll('button[data-note]').forEach((btn) => {
      btn.addEventListener('click', () => {
        els.inputNote.value = btn.dataset.note || '';
        rebuildDraft();
      });
    });

    els.btnFetchDoc?.addEventListener('click', async () => {
      if (!docTrigger || isFetchingDoc) return;
      isFetchingDoc = true;
      els.btnFetchDoc.disabled = true;
      els.btnFetchDoc.textContent = '⏳ 正在背景補抓完整公文與附件…';

      try {
        await new Promise((resolve) =>
          chrome.runtime.sendMessage({ type: 'FORWARD_FETCH_DOC_PREPARE', docNo: item.docNo || '' }, () => resolve())
        );
        docTrigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
        const res = await new Promise((resolve) =>
          chrome.runtime.sendMessage({ type: 'FORWARD_FETCH_DOC_WAIT', timeoutMs: 10000 }, (r) => resolve(r || {}))
        );
        if (res?.status === 'captured') {
          fetchedSummary = String(res.summaryText || '').trim();
          fetchedAttachments = Array.isArray(res.attachmentNames) ? res.attachmentNames : [];
          rebuildDraft();
          const gotDesc = fetchedSummary ? '已補入說明摘要' : '無額外說明文字';
          const gotAtt = fetchedAttachments.length > 0 ? `、${fetchedAttachments.length} 項附件` : '';
          showToast(`✔ 補抓完成：${gotDesc}${gotAtt}`);
          els.btnFetchDoc.textContent = '✔ 已補抓完整內容';
        } else {
          showToast('未能取得該公文完整內容（可維持目前清單摘要直接轉寄）', 4000);
          els.btnFetchDoc.textContent = '📄 重新補抓完整公文';
        }
      } catch {
        els.btnFetchDoc.textContent = '📄 補抓完整公文與附件清單';
      } finally {
        isFetchingDoc = false;
        els.btnFetchDoc.disabled = false;
      }
    });

    els.btnCopyText.addEventListener('click', async () => {
      const fullText = `${els.inputSubject.value}\n\n${els.inputBody.value}`.trim();
      const ok = await copyText(fullText);
      showToast(ok ? '已複製完整轉寄文字（可直接貼至 LINE 或信箱）' : '複製失敗');
    });

    els.btnMailto.addEventListener('click', () => {
      const toList = eMod.parseEmailList(els.inputTo.value);
      const ccList = eMod.parseEmailList(els.inputCc.value);
      const params = [];
      if (ccList.length > 0) params.push(`cc=${encodeURIComponent(ccList.join(','))}`);
      params.push(`subject=${encodeURIComponent(els.inputSubject.value || '')}`);
      params.push(`body=${encodeURIComponent(els.inputBody.value || '')}`);
      window.location.href = `mailto:${toList.join(',')}?${params.join('&')}`;
      showToast('已開啟本機信箱草稿（不自動寄出）');
    });

    els.btnOpenGmail.addEventListener('click', async () => {
      const toList = eMod.parseEmailList(els.inputTo.value);
      const ccList = eMod.parseEmailList(els.inputCc.value);
      const subject = els.inputSubject.value || '';
      const body = els.inputBody.value || '';
      const { gmailUrl, truncated } = eMod.buildGmailComposeUrl({ toList, ccList, subject, body });
      if (truncated || fetchedAttachments.length > 0) {
        await copyText(body).catch(() => {});
      }
      window.open(gmailUrl, '_blank', 'noopener');
      showToast(
        truncated
          ? '已開啟 Gmail 撰寫視窗（全文較長已複製剪貼簿，可貼上完整內文）'
          : '已開啟 Gmail 撰寫視窗（不自動寄出，請確認後親自按傳送）',
        4000
      );
      closeForwardModal();
    });

    renderGroupChips();
    rebuildDraft();
  }

  /**
   * 掃描 FKI_GRID1 並在每列文號儲存格下方掛載膠囊按鈕（不改寫原本文字節點）
   */
  function decorateTableRows(table, iMod, eMod) {
    const { headerRow, headers } = extractHeaders(table);
    const colMap = iMod.mapInlineListHeaders(headers);

    const rows = Array.from(table.querySelectorAll('tbody tr, tr')).filter((tr) => {
      if (tr === headerRow) return false;
      if (tr.closest('thead') || tr.closest('tfoot')) return false;
      if (tr.closest('table') !== table) return false;
      if (/rgPager|pager/i.test(tr.className || '')) return false;
      return tr.querySelectorAll(':scope > td').length >= 2 && isVisible(tr);
    });

    const extracted = [];

    for (const tr of rows) {
      const cells = Array.from(tr.querySelectorAll(':scope > td'));
      // 移除舊按鈕條與批示膠囊，避免重複疊加，且絕不更動原文字節點
      for (const old of tr.querySelectorAll(`.${ROW_BAR_CLASS}, .nsps-opinion-pill, .nsps-unit-opinions`)) {
        old.remove();
      }

      const readCleanCell = (idx) => {
        if (idx < 0 || !cells[idx]) return '';
        return (cells[idx].textContent || '').replace(/\s+/g, ' ').trim();
      };

      const docNo = readCleanCell(colMap.docNoIdx);
      const agency = readCleanCell(colMap.agencyIdx);
      const subject = readCleanCell(colMap.subjectIdx);
      const speed = readCleanCell(colMap.speedIdx);
      if (!docNo && !subject) continue;

      const item = { docNo, agency, subject, speed };
      extracted.push(item);

      const targetCell = (colMap.docNoIdx >= 0 && cells[colMap.docNoIdx]) || cells[0];
      if (!targetCell) continue;

      const onlyForward = isRowForwardOnly(tr, iMod);
      const rowActionCfg = iMod.getRowActionConfig({ isCommitPage, isSupportPage, onlyForward });

      const bar = document.createElement('div');
      bar.className = `${ROW_BAR_CLASS}${prefs.hidden ? ' nsps-hidden' : ''}`;
      if (rowActionCfg.length === 1) {
        bar.style.gridTemplateColumns = 'minmax(0, 1fr)';
        bar.style.maxWidth = '78px';
      }

      for (const act of rowActionCfg) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `nsps-row-btn ${act.variant}`;
        btn.dataset.nspsAction = act.key;
        btn.title = act.label;
        const svg = SVG_ICONS[act.key] || '';
        btn.innerHTML = `${svg}<span>${act.label}</span>`;

        btn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();

          if (act.key === 'bulletin') {
            const fallbackText = iMod.buildInlineBulletinText(item);
            const docTrigger = findRowDocViewTrigger(tr);
            if (!docTrigger) {
              showToast('不能擷取：找不到此件公文的開啟頁面或特徵。', 5000);
              return;
            }
            chrome.runtime.sendMessage(
              {
                type: 'BULLETIN_EXTRACT_PREPARE',
                expectedDocNo: item.docNo || '',
                fallbackText,
                title: item.subject || item.docNo
              },
              (resp) => {
                if (chrome.runtime.lastError || !resp?.ok) {
                  showToast('不能擷取：無法連接校務快轉，請重新載入頁面。');
                  return;
                }
                showToast('正在開啟公文並自動擷取完整內容與附件…');
                docTrigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
              }
            );
            return;
          }

          if (act.key === 'save') {
            const { filename, content } = iMod.buildArchiveSummaryTxt(item);
            chrome.runtime.sendMessage(
              {
                type: 'DOWNLOAD_TEXT_IN_CASE_FOLDER',
                caseNo: item.docNo || '',
                filename,
                content
              },
              (resp) => {
                if (chrome.runtime.lastError || !resp?.ok) {
                  downloadTextFile(filename, content);
                  showToast(`已下載決行摘要：${filename}`);
                  return;
                }
                showToast(`已存至系統「下載/${resp.path || filename}」`);
              }
            );
            return;
          }

          if (act.key === 'forward') {
            openForwardModal(item, tr, eMod);
            return;
          }

          if (act.key === 'archive') {
            // 僅決行頁單筆歸檔：只處理該件公文，不開啟批次歸檔視窗；先經單筆確認再觸發該列 ibtnNext
            const nextBtn = tr.querySelector(IBTN_NEXT_SELECTOR);
            if (!nextBtn || !isVisible(nextBtn) || nextBtn.disabled) {
              showToast('找不到此筆公文的歸檔（傳送至下一關）按鈕');
              return;
            }
            const labelDoc = item.docNo || '本筆公文';
            const confirmed = window.confirm(
              `確認只將此筆決行公文送出歸檔（傳送至下一關）？\n\n文號：${labelDoc}\n（單筆執行，不會進入批次歸檔，亦不會自動重送）`
            );
            if (!confirmed) return;
            showToast(`正在送出單筆歸檔：${labelDoc}…`);
            nextBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
            return;
          }

          if (act.key === 'sign' || act.key === 'countersign') {
            const isDirectorMode = act.key === 'countersign';
            // 先存入本機短期暫存，讓編輯器頁開啟時自動展開並帶出對應面板（受會「會辦」帶出主任範本頁籤，只填不送）
            await chrome.storage.local
              .set({
                [iMod.STORAGE_KEY_PENDING_SIGN_HINT]: {
                  docNo: item.docNo,
                  subject: item.subject,
                  agency: item.agency,
                  mode: isDirectorMode ? 'director' : 'staff',
                  createdAt: Date.now()
                }
              })
              .catch(() => {});

            const editTrigger = findRowDocViewTrigger(tr);
            if (editTrigger) {
              showToast(isDirectorMode ? '正在開啟編輯頁並帶出主任會辦範本…' : '正在開啟編輯器並帶出推薦範本…');
              editTrigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
            } else {
              showToast(isDirectorMode ? '已記錄主任會辦模式，請點該列圖示開啟編輯頁' : '已記錄推薦條件，請點該列製作圖示開啟編輯器');
            }
          }
        });

        bar.appendChild(btn);
      }

      targetCell.appendChild(bar);

      // 決行公文頁「結案方式」欄維持原系統顯示（批示僅顯示於批次歸檔核對視窗，避免遮蔽或重複）
    }

    currentRowsData = extracted;
  }

  let refreshing = false;
  let lastLoggedSig = '';
  let inlineObserver = null;

  function isExtensionContextValid() {
    try {
      return Boolean(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id);
    } catch {
      return false;
    }
  }

  async function refreshAll(force = false) {
    if (!isExtensionContextValid()) {
      if (inlineObserver) {
        inlineObserver.disconnect();
        inlineObserver = null;
      }
      return;
    }
    if (refreshing || !document.body) return;
    refreshing = true;
    try {
      injectStyles();
      const { inlineMod: iMod, emailMod: eMod, opinionMod: oMod } = await loadModules();
      if (!prefsLoaded) {
        const stored = await chrome.storage.local
          .get([iMod.STORAGE_KEY_INLINE_PREFS, THEME_STORAGE_KEY, oMod.STORAGE_KEY_DECISION_OPINIONS])
          .catch(() => ({}));
        prefs = iMod.normalizeInlinePrefs(stored?.[iMod.STORAGE_KEY_INLINE_PREFS]);
        opinionCache = oMod.normalizeOpinionCache(stored?.[oMod.STORAGE_KEY_DECISION_OPINIONS]);
        applyTheme(stored?.[THEME_STORAGE_KEY]);
        prefsLoaded = true;
      }

      const table = findListTable(iMod);
      if (!table) return;

      // 若非強制重繪且按鈕與工具條皆已就緒，跳過重複 DOM 重建以大幅降低延遲
      if (!force && document.getElementById(TOOLBAR_ID) && table.querySelector(`.${ROW_BAR_CLASS}`)) {
        return;
      }

      decorateTableRows(table, iMod, eMod);
      renderTopToolbar(table, iMod);

      const sig = `${pathname}|${table.id || ''}|${currentRowsData.length}|${isCommitPage}`;
      if (sig !== lastLoggedSig) {
        lastLoggedSig = sig;
        console.info('[校務快轉] odis-inline-ui ready:', pathname, {
          tableId: table.id || '',
          rowCount: currentRowsData.length,
          isCommitPage
        });
      }
    } catch {
      // 靜默失敗避免干擾原公文系統
    } finally {
      refreshing = false;
    }
  }

  function bootstrap() {
    refreshAll(true);
    if (chrome?.runtime?.onMessage) {
      chrome.runtime.onMessage.addListener((msg) => {
        if (msg?.type === 'NSPS_BULLETIN_EXTRACT_ABORTED') {
          showToast(String(msg.message || '不能擷取：找不到正確的公文頁面，已取消擷取。'), 5000);
        }
      });
    }
    if (chrome?.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area !== 'local') return;
        if (changes[THEME_STORAGE_KEY]) {
          applyTheme(changes[THEME_STORAGE_KEY].newValue);
        }
        if (changes.nspsDecisionOpinionCache && opinionMod) {
          opinionCache = opinionMod.normalizeOpinionCache(changes.nspsDecisionOpinionCache.newValue);
          if (isCommitPage) refreshAll(true);
        }
      });
    }
    if (document.documentElement) {
      let timer = null;
      inlineObserver = new MutationObserver((mutations) => {
        if (!isExtensionContextValid()) {
          inlineObserver?.disconnect();
          inlineObserver = null;
          return;
        }
        const externalChange = mutations.some((m) => {
          const t = m.target;
          if (!t || !(t instanceof Element)) return true;
          return !t.closest(`#${TOOLBAR_ID}`) && !t.closest(`.${ROW_BAR_CLASS}`) && !t.classList.contains('nsps-inline-toast');
        });
        if (!externalChange) return;
        clearTimeout(timer);
        timer = setTimeout(() => refreshAll(false), 80);
      });
      inlineObserver.observe(document.documentElement, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
  } else {
    bootstrap();
  }
})();
