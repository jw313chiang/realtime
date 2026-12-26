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
    archive: '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M21 8v13H3V8M1 3h22v5H1z"/></svg>'
  };

  let inlineMod = null;
  let emailMod = null;
  let prefs = { hidden: false, compact: false };
  let prefsLoaded = false;
  let currentTheme = 'fresh';
  let currentRowsData = [];

  function applyTheme(theme) {
    currentTheme = theme === 'warm' ? 'warm' : 'fresh';
    if (document.documentElement) {
      document.documentElement.setAttribute('data-nsps-theme', currentTheme);
    }
    const themeBtn = document.querySelector(`#${TOOLBAR_ID} .nsps-theme-btn span`);
    if (themeBtn) {
      themeBtn.textContent = currentTheme === 'warm' ? '溫潤' : '清新';
    }
  }

  async function loadModules() {
    if (!inlineMod) {
      inlineMod = await import(chrome.runtime.getURL('lib/odis-inline-actions.js'));
    }
    if (!emailMod) {
      emailMod = await import(chrome.runtime.getURL('lib/email-forward.js'));
    }
    return { inlineMod, emailMod };
  }

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      :root, :root[data-nsps-theme="fresh"] {
        --sf-surface: #ffffff;
        --sf-surface-muted: #f8fafc;
        --sf-surface-hover: #eef2f7;
        --sf-border: #d8e2ee;
        --sf-border-strong: #bac8da;
        --sf-text: #0f172a;
        --sf-text-muted: #52647a;
        --sf-primary: #1d5fd1;
        --sf-primary-hover: #174da9;
        --sf-primary-soft: #e9f1fe;
        --sf-green: #0d8258;
        --sf-green-hover: #096846;
        --sf-teal: #0b7a8c;
        --sf-teal-hover: #08606e;
        --sf-amber: #b85c0b;
        --sf-amber-hover: #964907;
        --sf-radius-xs: 5px;
        --sf-radius-sm: 8px;
        --sf-radius-md: 10px;
        --sf-shadow-sm: 0 1px 3px rgba(15, 23, 42, 0.06);
        --sf-transition: 150ms cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      :root[data-nsps-theme="warm"] {
        --sf-surface: #fcfcfa;
        --sf-surface-muted: #f5f4ef;
        --sf-surface-hover: #eceae2;
        --sf-border: #dcd9d0;
        --sf-border-strong: #c4bfb2;
        --sf-text: #1e242b;
        --sf-text-muted: #5c636e;
        --sf-primary: #1e4b8f;
        --sf-primary-hover: #173b73;
        --sf-primary-soft: #e8eef7;
        --sf-green: #157353;
        --sf-green-hover: #105b41;
        --sf-teal: #146c7e;
        --sf-teal-hover: #0e5361;
        --sf-amber: #a8550c;
        --sf-amber-hover: #874308;
        --sf-radius-xs: 4px;
        --sf-radius-sm: 6px;
        --sf-radius-md: 8px;
        --sf-shadow-sm: 0 1px 2px rgba(24, 30, 38, 0.06);
        --sf-transition: 140ms ease;
      }
      #${TOOLBAR_ID} {
        display: inline-flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 5px;
        padding: 3px 6px;
        margin: 4px 0 4px 10px;
        vertical-align: middle;
        background: var(--sf-surface);
        border: 1px solid var(--sf-border);
        border-radius: var(--sf-radius-md);
        box-shadow: var(--sf-shadow-sm);
        font-family: -apple-system, BlinkMacSystemFont, "Noto Sans TC", "Microsoft JhengHei", sans-serif;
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
        height: 26px;
        padding: 0 9px;
        border-radius: var(--sf-radius-sm);
        border: 1px solid var(--sf-border);
        background: var(--sf-surface-muted);
        color: var(--sf-text);
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
        line-height: 1;
        white-space: nowrap;
        transition: all var(--sf-transition);
      }
      .nsps-pill-btn:hover {
        background: var(--sf-surface-hover);
        border-color: var(--sf-border-strong);
      }
      .nsps-pill-btn:active { transform: scale(0.97); }
      .nsps-pill-btn.active {
        background: var(--sf-primary-soft);
        border-color: var(--sf-primary);
        color: var(--sf-primary);
      }
      .nsps-pill-btn.batch-blue {
        background: var(--sf-primary);
        border-color: var(--sf-primary);
        color: #ffffff;
      }
      .nsps-pill-btn.batch-blue:hover {
        background: var(--sf-primary-hover);
        border-color: var(--sf-primary-hover);
      }
      .nsps-tb-badge {
        background: rgba(255, 255, 255, 0.22);
        padding: 0 5px;
        border-radius: 999px;
        font-size: 11px;
        line-height: 16px;
      }
      .nsps-pill-ver {
        font-size: 11px;
        color: var(--sf-text-muted);
        font-weight: 600;
        padding: 0 4px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      }
      .${ROW_BAR_CLASS} {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 4px;
        margin: 5px auto 2px;
        width: 100%;
        max-width: 146px;
        font-family: -apple-system, BlinkMacSystemFont, "Noto Sans TC", "Microsoft JhengHei", sans-serif;
        transition: max-width var(--sf-transition);
      }
      .${ROW_BAR_CLASS}.nsps-compact {
        max-width: 116px;
        gap: 3px;
      }
      .${ROW_BAR_CLASS}.nsps-hidden { display: none !important; }
      .nsps-row-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 3px;
        height: 23px;
        padding: 0 5px;
        border-radius: var(--sf-radius-xs);
        border: 1px solid transparent;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
        line-height: 1;
        text-decoration: none;
        white-space: nowrap;
        overflow: hidden;
        transition: background var(--sf-transition), transform 90ms ease, border-color var(--sf-transition);
      }
      .nsps-row-btn:active { transform: scale(0.95); }
      .${ROW_BAR_CLASS}.nsps-compact .nsps-row-btn {
        height: 21px;
        padding: 0 4px;
        gap: 2px;
        font-size: 11px;
      }
      .nsps-row-btn.green { background: var(--sf-green); color: #ffffff; }
      .nsps-row-btn.green:hover { background: var(--sf-green-hover); }
      .nsps-row-btn.light { background: var(--sf-surface); color: var(--sf-text); border-color: var(--sf-border-strong); }
      .nsps-row-btn.light:hover { background: var(--sf-surface-hover); border-color: var(--sf-text-muted); }
      .nsps-row-btn.teal { background: var(--sf-teal); color: #ffffff; }
      .nsps-row-btn.teal:hover { background: var(--sf-teal-hover); }
      .nsps-row-btn.amber { background: var(--sf-amber); color: #ffffff; }
      .nsps-row-btn.amber:hover { background: var(--sf-amber-hover); }
      .nsps-row-btn.navy { background: var(--sf-primary); color: #ffffff; }
      .nsps-row-btn.navy:hover { background: var(--sf-primary-hover); }
      .nsps-inline-toast {
        position: fixed;
        bottom: 18px;
        right: 18px;
        z-index: 2147483005;
        padding: 8px 14px;
        border-radius: 8px;
        background: #1e293b;
        color: #ffffff;
        font-size: 12.5px;
        font-weight: 600;
        box-shadow: 0 8px 20px rgba(15, 23, 42, 0.24);
        font-family: -apple-system, BlinkMacSystemFont, "Noto Sans TC", "Microsoft JhengHei", sans-serif;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function showToast(msg) {
    const old = document.querySelector('.nsps-inline-toast');
    if (old) old.remove();
    const div = document.createElement('div');
    div.className = 'nsps-inline-toast';
    div.textContent = msg;
    document.body?.appendChild(div);
    setTimeout(() => div.remove(), 2400);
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

    const btnCompact = document.createElement('button');
    btnCompact.type = 'button';
    btnCompact.className = `nsps-pill-btn${prefs.compact ? ' active' : ''}`;
    btnCompact.innerHTML = `${SVG_ICONS.density}<span>${prefs.compact ? '切完整' : '切精簡'}</span>`;
    btnCompact.title = '切換精簡／完整按鈕標籤';
    btnCompact.addEventListener('click', (e) => {
      e.stopPropagation();
      const next = { ...prefs, compact: !prefs.compact };
      prefs = next;
      savePrefs(next);
      refreshAll(true);
    });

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
    btnTheme.innerHTML = `${SVG_ICONS.theme}<span>${currentTheme === 'warm' ? '溫潤' : '清新'}</span>`;
    btnTheme.title = '一鍵切換介面風格：現代教育清新風 ↔ 溫潤公務極簡風（跨頁同步）';
    btnTheme.addEventListener('click', (e) => {
      e.stopPropagation();
      const nextTheme = currentTheme === 'warm' ? 'fresh' : 'warm';
      applyTheme(nextTheme);
      chrome.storage.local.set({ [THEME_STORAGE_KEY]: nextTheme }).catch(() => {});
      showToast(nextTheme === 'warm' ? '已切換：溫潤公務極簡風' : '已切換：現代教育清新風');
    });

    const verSpan = document.createElement('span');
    verSpan.className = 'nsps-pill-ver';
    const ver = chrome.runtime.getManifest?.().version || '3.9.0';
    verSpan.textContent = `v${ver}`;

    if (btnBatchArchive) {
      bar.append(btnHide, btnSettings, btnBatchArchive, btnCompact, btnCopyList, btnTheme, verSpan);
    } else {
      bar.append(btnHide, btnSettings, btnCompact, btnCopyList, btnTheme, verSpan);
    }

    // 優先插在「查詢」按鈕後方；找不到則插在 FKI_GRID1 正上方
    const queryBtn = Array.from(document.querySelectorAll('input[type="submit"], input[type="button"], button')).find(
      (el) => isVisible(el) && /查\s*詢/.test(`${el.value || ''} ${el.textContent || ''}`)
    );
    if (queryBtn && queryBtn.parentElement) {
      queryBtn.insertAdjacentElement('afterend', bar);
    } else if (table && table.parentElement) {
      table.insertAdjacentElement('beforebegin', bar);
    }
  }

  /**
   * 掃描 FKI_GRID1 並在每列文號儲存格下方掛載膠囊按鈕（不改寫原本文字節點）
   */
  function decorateTableRows(table, iMod, eMod) {
    const { headerRow, headers } = extractHeaders(table);
    const colMap = iMod.mapInlineListHeaders(headers);
    const actionCfg = iMod.getRowActionConfig({ isCommitPage, compact: prefs.compact });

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
      // 移除舊按鈕條，避免重複疊加，且絕不更動原文字節點
      for (const old of tr.querySelectorAll(`.${ROW_BAR_CLASS}`)) {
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

      const bar = document.createElement('div');
      bar.className = `${ROW_BAR_CLASS}${prefs.compact ? ' nsps-compact' : ''}${prefs.hidden ? ' nsps-hidden' : ''}`;

      for (const act of actionCfg) {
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
            const text = iMod.buildInlineBulletinText(item);
            chrome.runtime.sendMessage({ type: 'OPEN_BULLETIN_WITH_TEXT', text, title: item.subject || item.docNo }, (resp) => {
              if (chrome.runtime.lastError || !resp?.ok) {
                showToast('請點工具列開啟校務快轉');
                return;
              }
              showToast('已送至校務快轉預填公佈欄（不自動發布）');
            });
            return;
          }

          if (act.key === 'save') {
            const { filename, content } = iMod.buildArchiveSummaryTxt(item);
            downloadTextFile(filename, content);
            showToast(`已下載決行摘要：${filename}`);
            return;
          }

          if (act.key === 'forward') {
            const draft = eMod.buildForwardMailto({
              parsed: {
                docNumber: item.docNo,
                agency: item.agency,
                subject: item.subject,
                speed: item.speed
              }
            });
            window.location.href = draft.mailtoUrl;
            showToast('已開啟本機信箱草稿（不自動寄出）');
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

          if (act.key === 'sign') {
            // 先存入本機短期暫存，讓編輯器頁開啟時自動展開並呈現主旨推薦範本
            await chrome.storage.local
              .set({
                [iMod.STORAGE_KEY_PENDING_SIGN_HINT]: {
                  docNo: item.docNo,
                  subject: item.subject,
                  agency: item.agency,
                  createdAt: Date.now()
                }
              })
              .catch(() => {});

            const editTrigger = findRowEditTrigger(tr);
            if (editTrigger) {
              showToast('正在開啟編輯器並帶出推薦範本…');
              editTrigger.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
            } else {
              showToast('已記錄推薦條件，請點該列製作圖示開啟編輯器');
            }
          }
        });

        bar.appendChild(btn);
      }

      targetCell.appendChild(bar);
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
      const { inlineMod: iMod, emailMod: eMod } = await loadModules();
      if (!prefsLoaded) {
        const stored = await chrome.storage.local.get([iMod.STORAGE_KEY_INLINE_PREFS, THEME_STORAGE_KEY]).catch(() => ({}));
        prefs = iMod.normalizeInlinePrefs(stored?.[iMod.STORAGE_KEY_INLINE_PREFS]);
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
    if (chrome?.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes[THEME_STORAGE_KEY]) {
          applyTheme(changes[THEME_STORAGE_KEY].newValue);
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
