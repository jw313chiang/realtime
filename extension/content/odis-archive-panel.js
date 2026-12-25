/**
 * 嘉義縣公文清單系統（ODIS）批次歸檔核對面板（ISOLATED World，all_frames 注入）
 *
 * 概念與批次歸檔三道安全機制參考開源專案 cagoooo/tw-school-gongwen-autofill 的 extension/odis.js，
 * 針對嘉義縣公文系統（odiscloud.cyhg.gov.tw）決行分頁 iframe（/USER/USER_LIST_WORK_Commit.aspx）
 * 直接在本框架內解析表格，不跨框架讀取。
 *
 * 三道不可省略的安全機制：
 *   1. 安全預設：全部不勾選；提供「只勾如擬」按鈕，僅勾選決行結果整句為「如擬」者（子字串不算）。
 *   2. 二次確認：送出前強制開啟確認視窗，清楚列出件數與完整文號清單。
 *   3. 逐件送出、待確認不重送：逐件觸發歸檔並等待成功回報；未收到成功回報列「待確認」絕不重送；
 *      中途可停止，已送出者不回滾並清楚區分（成功／待確認／未送）。
 *
 * Original inspiration & license notice:
 *   Project: cagoooo/tw-school-gongwen-autofill
 *   Copyright (c) cagoooo
 *   License: MIT License
 *
 * MIT License
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
 */

(function initNspsOdisArchivePanel() {
  'use strict';

  // 1. 雙重網域檢查（搭配 manifest matches: https://odiscloud.cyhg.gov.tw/USER/*）
  const hostname = String(window.location?.hostname || '').toLowerCase();
  const pathname = String(window.location?.pathname || '');
  if (hostname !== 'odiscloud.cyhg.gov.tw') {
    return;
  }

  // 2. 僅在決行清單框架（pathname 以 USER_LIST_WORK_Commit.aspx 結尾）執行；
  //    其餘主辦／受會／會核（USER_LIST_WORK_*.aspx）、外層 USER_LIST_WORK.aspx、Home_Splitter 一律不顯示
  const isCommitPage = /(?:^|\/)USER_LIST_WORK_Commit\.aspx$/i.test(pathname);
  console.info('[校務快轉] odis-archive-panel injected:', pathname, {
    show: isCommitPage
  });

  if (!isCommitPage) {
    return;
  }

  if (window.__NSPS_ODIS_ARCHIVE_PANEL_LOADED__ && document.getElementById('nsps-odis-archive-root')) {
    return;
  }
  window.__NSPS_ODIS_ARCHIVE_PANEL_LOADED__ = true;

  const FKI_GRID_ID_PREFIX = 'FKI_GRID1';
  const IBTN_NEXT_SELECTOR = 'input[type="image"][id^="FKI_GRID1_ibtnNext_"], input[id^="FKI_GRID1_ibtnNext_"]';
  const EXCLUDE_MENU_RE = /(?:GDMSAction|UltraWebMenu|igmenu)/i;
  const ARCHIVE_ACTION_RE = /(?:傳送至下一關|歸檔|送檔管|送檔案|結案歸檔|批次歸檔|歸檔結案|ibtnNext|archive)/i;
  const SUCCESS_MSG_RE = /(?:歸檔成功|已送檔管|已歸檔|送檔成功|傳送成功|處理完成|完成歸檔|歸檔完成)/;
  const ERROR_MSG_RE = /(?:歸檔失敗|傳送失敗|失敗|錯誤|無法歸檔|權限不足|發生異常)/;

  const WAIT_SUCCESS_TIMEOUT_MS = 6000;
  const POLL_INTERVAL_MS = 300;

  let coreMod = null;
  let scannedItems = [];
  let selectedIds = new Set();
  let canSelectRuNi = false;
  let isRunning = false;
  let stopRequested = false;
  let lastDiagJson = '';

  /**
   * 載入共享純邏輯模組
   */
  async function loadCoreModule() {
    if (coreMod) return coreMod;
    const url = chrome.runtime.getURL('lib/odis-batch-archive.js');
    coreMod = await import(url);
    return coreMod;
  }

  /**
   * 檢查元素是否可見
   */
  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    try {
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    } catch {
      return false;
    }
  }

  /**
   * 取得按鈕／連結的可辨識文字（絕不讀取 password 等敏感欄位）
   */
  function getActionLabel(el) {
    if (!el) return '';
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'input' && (el.type || '').toLowerCase() === 'password') return '';
    return [
      el.textContent || '',
      el.getAttribute?.('title') || '',
      el.getAttribute?.('aria-label') || '',
      tag === 'input' ? el.value || '' : '',
      el.getAttribute?.('alt') || ''
    ]
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /**
   * 擷取本頁表格的表頭列與表頭文字清單
   */
  function extractTableHeaders(table) {
    const theadRow = table.querySelector('thead tr');
    if (theadRow) {
      const cells = Array.from(theadRow.querySelectorAll('th, td'));
      return {
        headerRow: theadRow,
        headers: cells.map((c) => (c.textContent || '').replace(/\s+/g, ' ').trim())
      };
    }

    const rows = Array.from(table.querySelectorAll('tr'));
    const thRow = rows.find((r) => r.querySelectorAll('th').length >= 2);
    if (thRow) {
      return {
        headerRow: thRow,
        headers: Array.from(thRow.querySelectorAll('th, td')).map((c) =>
          (c.textContent || '').replace(/\s+/g, ' ').trim()
        )
      };
    }

    const firstDataLikeRow = rows.find((r) => r.querySelectorAll('td').length >= 3);
    if (firstDataLikeRow) {
      return {
        headerRow: firstDataLikeRow,
        headers: Array.from(firstDataLikeRow.querySelectorAll('td')).map((c) =>
          (c.textContent || '').replace(/\s+/g, ' ').trim()
        )
      };
    }

    return { headerRow: null, headers: [] };
  }

  /**
   * 嚴格只讀本框架內的 FKI_GRID1 主清單表格（排除 GDMSAction / UltraWebMenu 等選單與版面表格）
   */
  function findDocumentTable() {
    const candidates = Array.from(document.querySelectorAll(`table[id^="${FKI_GRID_ID_PREFIX}"]`)).filter((t) => {
      if (t.closest('#nsps-odis-archive-root')) return false;
      if (EXCLUDE_MENU_RE.test(`${t.id} ${t.className}`)) return false;
      return isVisible(t) && t.querySelectorAll('tr').length >= 1;
    });

    if (candidates.length === 0) {
      return { table: null, headerRow: null, headers: [] };
    }

    // 優先選 id 精確為 FKI_GRID1 或內含 FKI_GRID1_ibtnNext_ 按鈕的表格
    candidates.sort((a, b) => {
      const aExact = Number(a.id === FKI_GRID_ID_PREFIX);
      const bExact = Number(b.id === FKI_GRID_ID_PREFIX);
      if (bExact !== aExact) return bExact - aExact;
      const aHasNext = Number(Boolean(a.querySelector(IBTN_NEXT_SELECTOR)));
      const bHasNext = Number(Boolean(b.querySelector(IBTN_NEXT_SELECTOR)));
      if (bHasNext !== aHasNext) return bHasNext - aHasNext;
      return b.querySelectorAll('tr').length - a.querySelectorAll('tr').length;
    });

    const table = candidates[0];
    const { headerRow, headers } = extractTableHeaders(table);
    return { table, headerRow, headers };
  }

  /**
   * 掃描 FKI_GRID1 資料列（嚴格依表頭文字對應文號／主旨／決行日期／結案方式，並綁定該列 ibtnNext 按鈕）
   */
  function scanDocumentRows(mod) {
    const { table, headerRow, headers } = findDocumentTable();
    if (!table) {
      return { table: null, headers: [], headerMap: null, canSelectRuNi: false, items: [] };
    }

    const headerMap = mod.mapHeaderColumns(headers);
    const ruNiAvailable = mod.canUseSelectOnlyRuNi(headerMap);

    const bodyRows = Array.from(table.querySelectorAll('tbody tr, tr')).filter((tr) => {
      if (tr === headerRow) return false;
      if (tr.closest('thead') || tr.closest('tfoot')) return false;
      if (tr.querySelectorAll('th').length > 0 && tr.querySelectorAll('td').length === 0) return false;
      if (/rgPager|pager/i.test(tr.className || '')) return false;
      // 僅取直屬 FKI_GRID1 的資料列，避免掃到儲存格內嵌排版小表
      if (tr.closest('table') !== table) return false;
      const cells = tr.querySelectorAll(':scope > td');
      return cells.length >= 2 && isVisible(tr);
    });

    const items = [];
    bodyRows.forEach((tr, idx) => {
      const cells = Array.from(tr.querySelectorAll(':scope > td'));
      const texts = cells.map((c) => (c.textContent || '').replace(/\s+/g, ' ').trim());

      if (texts.every((t) => !t)) return;

      const mapped = mod.extractRowByHeaderMap(texts, headerMap);
      const nextBtnEl = tr.querySelector(IBTN_NEXT_SELECTOR);
      const nextBtnId = nextBtnEl?.id || '';
      const rowId = nextBtnId || `fki-row-${idx}-${mapped.docNo !== '未辨識' ? mapped.docNo : idx}`;

      items.push({
        id: rowId,
        rowIndex: idx,
        docNo: mapped.docNo,
        subject: mapped.subject,
        decisionDate: mapped.decisionDate,
        decision: mapped.decision,
        rowEl: tr,
        nextBtnEl,
        nextBtnId
      });
    });

    return { table, headers, headerMap, canSelectRuNi: ruNiAvailable, items };
  }

  /**
   * 觸發單筆公文列綁定的 FKI_GRID1_ibtnNext_<列號>（「傳送至下一關」），僅針對已二次確認項目，絕不重送
   */
  async function triggerSingleRowArchive(item) {
    const tr = item?.rowEl;
    if (!tr || !tr.isConnected) {
      return { ok: false, reason: '該公文列已不在頁面中，無法觸發傳送至下一關' };
    }

    const nextBtn =
      (item.nextBtnEl && item.nextBtnEl.isConnected ? item.nextBtnEl : null) ||
      (item.nextBtnId ? document.getElementById(item.nextBtnId) : null) ||
      tr.querySelector(IBTN_NEXT_SELECTOR);

    if (!nextBtn || !isVisible(nextBtn) || nextBtn.disabled) {
      return {
        ok: false,
        reason: '找不到該列對應的 FKI_GRID1_ibtnNext（傳送至下一關）按鈕'
      };
    }

    nextBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    return { ok: true, mode: 'ibtnNext', buttonId: nextBtn.id || '' };
  }

  /**
   * 等待單筆歸檔的系統成功回報（偵測列消失或成功訊息；逾時或錯誤列待確認，絕不自動重送）
   */
  function waitForSingleRowSuccess(item, tableEl, mod) {
    return new Promise((resolve) => {
      let settled = false;
      const startedAt = Date.now();
      const docNo = String(item?.docNo || '').trim();

      const finish = (result) => {
        if (settled) return;
        settled = true;
        observer.disconnect();
        clearInterval(pollTimer);
        clearTimeout(timeoutTimer);
        resolve(result);
      };

      const checkStatus = () => {
        const msgNodes = document.querySelectorAll(
          '.alert, .toast, .rwDialogText, .RadNotification, [role="alert"], [id*="lblMsg"], [id*="Message"], [id*="msg"]'
        );
        for (const node of msgNodes) {
          if (!isVisible(node)) continue;
          const txt = (node.textContent || '').replace(/\s+/g, ' ').trim();
          if (!txt) continue;
          if (ERROR_MSG_RE.test(txt)) {
            finish({ ok: false, reason: '偵測到系統錯誤訊息，已列待確認（未重送）' });
            return;
          }
          if (SUCCESS_MSG_RE.test(txt)) {
            finish({ ok: true, reason: '偵測到系統歸檔成功訊息' });
            return;
          }
        }

        if (item?.rowEl && (!item.rowEl.isConnected || !isVisible(item.rowEl))) {
          finish({ ok: true, reason: '公文已從待歸檔清單移除' });
          return;
        }

        if (docNo && docNo !== '未辨識' && docNo !== '（空白）' && tableEl && !tableEl.isConnected) {
          const refreshed = scanDocumentRows(mod);
          const stillExists = refreshed.items.some((it) => it.docNo === docNo);
          if (!stillExists) {
            finish({ ok: true, reason: '清單重整後該文號已移出待歸檔清單' });
            return;
          }
        }

        if (Date.now() - startedAt >= WAIT_SUCCESS_TIMEOUT_MS) {
          finish({
            ok: false,
            reason: '等待系統成功回報逾時，已列待確認（絕不自動重送）'
          });
        }
      };

      const observer = new MutationObserver(() => checkStatus());
      try {
        if (document.body) {
          observer.observe(document.body, { childList: true, subtree: true, attributes: true });
        }
      } catch {
        // ignore
      }

      const pollTimer = setInterval(checkStatus, POLL_INTERVAL_MS);
      const timeoutTimer = setTimeout(() => {
        finish({
          ok: false,
          reason: '等待系統成功回報逾時，已列待確認（絕不自動重送）'
        });
      }, WAIT_SUCCESS_TIMEOUT_MS + 100);
    });
  }

  /**
   * 產出本框架去敏元件診斷（含目前 pathname、表格數量、每張表去敏表頭文字；不含文號、主旨、姓名、Token）
   */
  function buildSanitizedDiagnostics(mod) {
    const sanitize = mod.sanitizeOdisDiagnosticText;

    const tables = Array.from(document.querySelectorAll('table'))
      .filter((t) => !t.closest('#nsps-odis-archive-root'))
      .map((t, idx) => {
        const { headers } = extractTableHeaders(t);
        const sanitizedHeaders = headers
          .slice(0, 16)
          .map((h) => sanitize(h))
          .filter(Boolean);
        return {
          index: idx,
          id: t.id || '',
          className: String(t.className || '')
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 3)
            .join(' '),
          visible: isVisible(t),
          rowCount: t.querySelectorAll('tr').length,
          hasCheckboxes: Boolean(t.querySelector('input[type="checkbox"]')),
          sanitizedHeaders
        };
      });

    const buttons = Array.from(
      document.querySelectorAll('button, a, input[type="button"], input[type="submit"], input[type="image"]')
    )
      .filter((el) => {
        if (!isVisible(el)) return false;
        const hay = `${getActionLabel(el)} ${el.id || ''} ${el.name || ''}`;
        return ARCHIVE_ACTION_RE.test(hay) || /(?:檔|歸|決行|結案|送)/.test(hay);
      })
      .slice(0, 40)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        type: el.tagName === 'INPUT' ? (el.type || '').toLowerCase() : '',
        id: el.id || '',
        name: el.name || '',
        className: String(el.className || '')
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 3)
          .join(' '),
        sanitizedLabel: sanitize(getActionLabel(el))
      }));

    const fkiGrid = findDocumentTable();
    const fkiGridHeaders = (fkiGrid.headers || []).map((h) => sanitize(h)).filter(Boolean);
    const ibtnNextCount = fkiGrid.table ? fkiGrid.table.querySelectorAll(IBTN_NEXT_SELECTOR).length : 0;

    return {
      schemaVersion: 4,
      sanitized: true,
      note: '已去敏：不含文號、主旨、姓名、欄位值、Cookie、Token 或網址查詢參數',
      pathname: String(window.location?.pathname || ''),
      fkiGridFound: Boolean(fkiGrid.table),
      fkiGridId: fkiGrid.table?.id || '',
      fkiGridHeaders,
      ibtnNextCount,
      tableCount: tables.length,
      tables: tables.slice(0, 20),
      archiveButtonCandidates: buttons
    };
  }

  /**
   * 複製純文字至剪貼簿
   */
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

  /**
   * 掛載 Shadow DOM「📦 批次歸檔核對」浮動按鈕與核對視窗（位於決行分頁框架內部）
   */
  async function mountUi() {
    if (!document.body || document.getElementById('nsps-odis-archive-root')) return;
    const mod = await loadCoreModule();

    const host = document.createElement('div');
    host.id = 'nsps-odis-archive-root';
    host.style.cssText =
      'position:fixed;right:16px;bottom:16px;z-index:2147483000;font-family:-apple-system,BlinkMacSystemFont,"Noto Sans TC","Microsoft JhengHei",sans-serif;';
    document.body.appendChild(host);

    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; font-family: -apple-system, BlinkMacSystemFont, "Noto Sans TC", "Microsoft JhengHei", sans-serif; }
      * { box-sizing: border-box; }
      .fab {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 10px 14px;
        border: 1px solid #0f766e;
        border-radius: 999px;
        background: #0d9488;
        color: #ffffff;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        box-shadow: 0 6px 18px rgba(15, 23, 42, 0.24);
      }
      .fab:hover { background: #0f766e; }
      .backdrop {
        display: none;
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.52);
        align-items: center;
        justify-content: center;
        padding: 16px;
        z-index: 2147483001;
      }
      .backdrop.open { display: flex; }
      .modal {
        width: min(760px, 96vw);
        max-height: 88vh;
        background: #ffffff;
        color: #0f172a;
        border-radius: 12px;
        border: 1px solid #cbd5e1;
        box-shadow: 0 18px 48px rgba(15, 23, 42, 0.34);
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 16px;
        background: #134e4a;
        color: #ffffff;
      }
      .title { font-size: 15px; font-weight: 700; display: flex; align-items: center; gap: 8px; }
      .badge-safe { font-size: 11px; background: rgba(255,255,255,0.2); padding: 2px 8px; border-radius: 999px; }
      .icon-btn { border: none; background: transparent; color: #fff; font-size: 18px; cursor: pointer; padding: 2px 6px; }
      .safety-bar {
        padding: 7px 16px;
        background: #f0fdfa;
        border-bottom: 1px solid #ccfbf1;
        color: #115e59;
        font-size: 12px;
      }
      .toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        padding: 10px 16px;
        border-bottom: 1px solid #e2e8f0;
        background: #f8fafc;
      }
      .toolbar-left { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
      .count-tag { font-size: 13px; font-weight: 700; color: #0f766e; }
      .btn {
        padding: 6px 11px;
        border-radius: 7px;
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #1e293b;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      .btn:hover:not(:disabled) { background: #f1f5f9; }
      .btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .btn-primary { background: #0d9488; border-color: #0f766e; color: #ffffff; }
      .btn-primary:hover:not(:disabled) { background: #0f766e; }
      .btn-danger { background: #dc2626; border-color: #b91c1c; color: #ffffff; }
      .btn-danger:hover:not(:disabled) { background: #b91c1c; }
      .body { padding: 12px 16px; overflow-y: auto; flex: 1; display: flex; flex-direction: column; gap: 10px; }
      table { width: 100%; border-collapse: collapse; font-size: 12px; }
      th, td { padding: 7px 8px; border-bottom: 1px solid #e2e8f0; text-align: left; vertical-align: middle; }
      th { background: #f1f5f9; font-weight: 700; color: #334155; position: sticky; top: 0; }
      tr:hover td { background: #f8fafc; }
      .pill-runi { display: inline-block; padding: 1px 7px; border-radius: 999px; background: #dcfce7; color: #166534; font-weight: 700; }
      .pill-other { display: inline-block; padding: 1px 7px; border-radius: 999px; background: #f1f5f9; color: #475569; }
      .alert-box { padding: 10px 12px; border-radius: 8px; font-size: 12px; line-height: 1.5; border: 1px solid #cbd5e1; background: #f8fafc; }
      .alert-warn { border-color: #fcd34d; background: #fffbeb; color: #78350f; }
      .alert-ok { border-color: #86efac; background: #f0fdf4; color: #14532d; }
      .footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 16px;
        border-top: 1px solid #e2e8f0;
        background: #f8fafc;
        gap: 8px;
      }
      .diag-pre {
        margin: 0;
        max-height: 180px;
        overflow: auto;
        padding: 8px;
        background: #0f172a;
        color: #e2e8f0;
        border-radius: 6px;
        font-size: 11px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        white-space: pre-wrap;
        word-break: break-all;
      }
      .confirm-box {
        display: none;
        padding: 12px;
        border: 2px solid #f59e0b;
        border-radius: 8px;
        background: #fffbeb;
        color: #78350f;
      }
      .confirm-box.show { display: block; }
      .confirm-list {
        max-height: 140px;
        overflow-y: auto;
        margin: 8px 0;
        padding-left: 20px;
        font-size: 12px;
      }
      .result-grid { display: flex; flex-direction: column; gap: 8px; }
      .hidden { display: none !important; }
    `;

    const wrap = document.createElement('div');
    wrap.innerHTML = `
      <button type="button" class="fab" id="nsps-odis-archive-fab">📦 批次歸檔核對</button>
      <div class="backdrop" id="backdrop" role="dialog" aria-modal="true" aria-label="批次歸檔核對視窗">
        <div class="modal">
          <div class="header">
            <div class="title">
              <span>📦 批次歸檔核對｜決行公文</span>
              <span class="badge-safe">逐件確認・不重送</span>
            </div>
            <button type="button" class="icon-btn" id="btn-close" title="關閉">✕</button>
          </div>
          <div class="safety-bar">
            安全機制：僅限決行清單（USER_LIST_WORK_Commit）｜預設全不勾選｜「只勾如擬」僅比對整句「如擬」｜送出前二次確認｜待確認絕不自動重送。
          </div>
          <div class="toolbar">
            <div class="toolbar-left">
              <button type="button" class="btn" id="btn-only-runi">只勾如擬</button>
              <button type="button" class="btn" id="btn-uncheck-all">全部取消</button>
              <button type="button" class="btn" id="btn-rescan">↻ 重新掃描</button>
            </div>
            <div class="count-tag" id="selected-count">已勾選 0 / 共 0 件</div>
          </div>
          <div class="body">
            <div id="empty-notice" class="alert-box alert-warn hidden">
              未在本決行清單頁偵測到 FKI_GRID1 主清單表格。請點左下角「🔍 診斷」複製去敏表頭與元件清單供對齊。
            </div>
            <div id="runi-disabled-notice" class="alert-box alert-warn hidden">
              未辨識到「結案方式／決行結果」欄位，已停用「只勾如擬」按鈕（請人工核對後逐筆勾選）。
            </div>
            <div id="confirm-box" class="confirm-box">
              <div style="font-weight:700;font-size:13px;" id="confirm-title">二次確認：請核對即將送檔管的文號</div>
              <div style="font-size:12px;margin-top:4px;">將逐件觸發系統歸檔，未收到成功回報者列「待確認」且絕不重送；中途可停止，已送出者不回滾。</div>
              <ol class="confirm-list" id="confirm-list"></ol>
              <div style="display:flex;gap:8px;justify-content:flex-end;">
                <button type="button" class="btn" id="btn-confirm-cancel">取消</button>
                <button type="button" class="btn btn-primary" id="btn-confirm-go">確認逐件送出</button>
              </div>
            </div>
            <div id="progress-box" class="alert-box hidden">
              <div id="progress-text" style="font-weight:700;">準備中…</div>
              <div style="margin-top:8px;">
                <button type="button" class="btn btn-danger" id="btn-stop">⏹ 停止送出（已送出不回滾）</button>
              </div>
            </div>
            <div id="result-box" class="result-grid hidden"></div>
            <div id="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th style="width:42px;">選取</th>
                    <th style="width:160px;">文號</th>
                    <th>主旨</th>
                    <th style="width:96px;">決行日期</th>
                    <th style="width:110px;">結案方式／決行</th>
                  </tr>
                </thead>
                <tbody id="doc-tbody"></tbody>
              </table>
            </div>
            <div id="diag-box" class="alert-box hidden">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
                <strong id="diag-title">去敏清單頁元件診斷</strong>
                <div style="display:flex;gap:6px;">
                  <button type="button" class="btn" id="btn-copy-diag">📋 複製去敏清單</button>
                  <button type="button" class="btn" id="btn-hide-diag">隱藏</button>
                </div>
              </div>
              <pre class="diag-pre" id="diag-pre"></pre>
            </div>
          </div>
          <div class="footer">
            <button type="button" class="btn" id="btn-diagnose">🔍 診斷</button>
            <div style="display:flex;gap:8px;">
              <button type="button" class="btn" id="btn-cancel-bottom">關閉</button>
              <button type="button" class="btn btn-primary" id="btn-start-submit" disabled>送出已勾選（0 件）</button>
            </div>
          </div>
        </div>
      </div>
    `;

    shadow.appendChild(style);
    shadow.appendChild(wrap);

    const els = {
      fab: shadow.getElementById('nsps-odis-archive-fab'),
      backdrop: shadow.getElementById('backdrop'),
      btnClose: shadow.getElementById('btn-close'),
      btnCancelBottom: shadow.getElementById('btn-cancel-bottom'),
      btnOnlyRuNi: shadow.getElementById('btn-only-runi'),
      btnUncheckAll: shadow.getElementById('btn-uncheck-all'),
      btnRescan: shadow.getElementById('btn-rescan'),
      selectedCount: shadow.getElementById('selected-count'),
      emptyNotice: shadow.getElementById('empty-notice'),
      ruNiDisabledNotice: shadow.getElementById('runi-disabled-notice'),
      tableWrap: shadow.getElementById('table-wrap'),
      tbody: shadow.getElementById('doc-tbody'),
      confirmBox: shadow.getElementById('confirm-box'),
      confirmTitle: shadow.getElementById('confirm-title'),
      confirmList: shadow.getElementById('confirm-list'),
      btnConfirmCancel: shadow.getElementById('btn-confirm-cancel'),
      btnConfirmGo: shadow.getElementById('btn-confirm-go'),
      progressBox: shadow.getElementById('progress-box'),
      progressText: shadow.getElementById('progress-text'),
      btnStop: shadow.getElementById('btn-stop'),
      resultBox: shadow.getElementById('result-box'),
      btnDiagnose: shadow.getElementById('btn-diagnose'),
      diagBox: shadow.getElementById('diag-box'),
      diagTitle: shadow.getElementById('diag-title'),
      diagPre: shadow.getElementById('diag-pre'),
      btnCopyDiag: shadow.getElementById('btn-copy-diag'),
      btnHideDiag: shadow.getElementById('btn-hide-diag'),
      btnStartSubmit: shadow.getElementById('btn-start-submit')
    };

    let currentTableEl = null;

    function updateCounters() {
      const n = selectedIds.size;
      const total = scannedItems.length;
      els.selectedCount.textContent = `已勾選 ${n} / 共 ${total} 件`;
      els.btnStartSubmit.textContent = `送出已勾選（${n} 件）`;
      els.btnStartSubmit.disabled = isRunning || n === 0;
      els.btnOnlyRuNi.disabled = isRunning || !canSelectRuNi || total === 0;
      els.btnOnlyRuNi.title = canSelectRuNi
        ? '僅勾選結案方式／決行結果整句為「如擬」的公文'
        : '未辨識到「結案方式／決行結果」欄位，已停用';
    }

    function renderRows() {
      els.tbody.textContent = '';

      if (scannedItems.length === 0) {
        els.emptyNotice.classList.remove('hidden');
        els.ruNiDisabledNotice.classList.add('hidden');
        els.tableWrap.classList.add('hidden');
        updateCounters();
        return;
      }

      els.emptyNotice.classList.add('hidden');
      els.ruNiDisabledNotice.classList.toggle('hidden', canSelectRuNi);
      els.tableWrap.classList.remove('hidden');

      for (const item of scannedItems) {
        const tr = document.createElement('tr');

        const tdCheck = document.createElement('td');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = selectedIds.has(item.id);
        cb.disabled = isRunning;
        cb.addEventListener('change', () => {
          if (cb.checked) selectedIds.add(item.id);
          else selectedIds.delete(item.id);
          els.confirmBox.classList.remove('show');
          updateCounters();
        });
        tdCheck.appendChild(cb);

        const tdDoc = document.createElement('td');
        tdDoc.textContent = item.docNo;

        const tdSub = document.createElement('td');
        tdSub.textContent = item.subject === '未辨識' ? '未辨識' : mod.truncateSubject(item.subject, 32);
        tdSub.title = item.subject || '';

        const tdDate = document.createElement('td');
        tdDate.textContent = item.decisionDate || '未辨識';

        const tdDec = document.createElement('td');
        const pill = document.createElement('span');
        const exact = mod.isExactRuNi(item.decision);
        pill.className = exact ? 'pill-runi' : 'pill-other';
        pill.textContent = item.decision || '未辨識';
        tdDec.appendChild(pill);

        tr.append(tdCheck, tdDoc, tdSub, tdDate, tdDec);
        els.tbody.appendChild(tr);
      }

      updateCounters();
    }

    function rescan() {
      const { table, canSelectRuNi: ruNiOk, items } = scanDocumentRows(mod);
      currentTableEl = table;
      canSelectRuNi = ruNiOk;
      scannedItems = items;
      // 安全預設：重新掃描後一律全部不勾選
      selectedIds = mod.createDefaultSelection(items);
      els.confirmBox.classList.remove('show');
      renderRows();
    }

    function renderResultSummary(res) {
      els.resultBox.textContent = '';
      els.resultBox.classList.remove('hidden');

      const buildBlock = (title, cls, entries) => {
        const box = document.createElement('div');
        box.className = `alert-box ${cls}`;
        const head = document.createElement('div');
        head.style.fontWeight = '700';
        head.textContent = `${title}（${entries.length} 件）`;
        box.appendChild(head);

        if (entries.length > 0) {
          const ul = document.createElement('ul');
          ul.style.margin = '4px 0 0';
          ul.style.paddingLeft = '18px';
          for (const e of entries) {
            const li = document.createElement('li');
            li.textContent = `${e.item.docNo}：${e.reason || ''}`;
            ul.appendChild(li);
          }
          box.appendChild(ul);
        }
        return box;
      };

      els.resultBox.appendChild(buildBlock('✔ 成功送出歸檔', 'alert-ok', res.succeeded));
      els.resultBox.appendChild(
        buildBlock('⚠ 待確認（未收到明確成功回報，絕不自動重送，請人工確認）', 'alert-warn', res.pendingConfirm)
      );
      els.resultBox.appendChild(buildBlock('⏸ 未送（中途停止，已送出項目未回滾）', '', res.notSent));
    }

    els.fab.addEventListener('click', () => {
      els.backdrop.classList.add('open');
      els.resultBox.classList.add('hidden');
      rescan();
    });

    const closeModal = () => {
      if (isRunning) return;
      els.backdrop.classList.remove('open');
    };
    els.btnClose.addEventListener('click', closeModal);
    els.btnCancelBottom.addEventListener('click', closeModal);

    els.btnRescan.addEventListener('click', () => {
      if (isRunning) return;
      els.resultBox.classList.add('hidden');
      rescan();
    });

    els.btnOnlyRuNi.addEventListener('click', () => {
      if (isRunning || !canSelectRuNi) return;
      selectedIds = mod.selectOnlyExactRuNi(scannedItems);
      els.confirmBox.classList.remove('show');
      renderRows();
    });

    els.btnUncheckAll.addEventListener('click', () => {
      if (isRunning) return;
      selectedIds = mod.createDefaultSelection(scannedItems);
      els.confirmBox.classList.remove('show');
      renderRows();
    });

    // 第一步：點「送出已勾選」開啟二次確認視窗
    els.btnStartSubmit.addEventListener('click', () => {
      if (isRunning || selectedIds.size === 0) return;
      const summary = mod.buildConfirmationSummary(scannedItems, selectedIds);
      els.confirmTitle.textContent = `二次確認：即將逐件送出歸檔共 ${summary.count} 件（決行公文）`;
      els.confirmList.textContent = '';
      for (const docNo of summary.docNumbers) {
        const li = document.createElement('li');
        li.textContent = docNo;
        els.confirmList.appendChild(li);
      }
      els.btnConfirmGo.textContent = `確認逐件送出（${summary.count} 件）`;
      els.confirmBox.classList.add('show');
    });

    els.btnConfirmCancel.addEventListener('click', () => {
      els.confirmBox.classList.remove('show');
    });

    // 第二步：二次確認後才開始逐件執行
    els.btnConfirmGo.addEventListener('click', async () => {
      if (isRunning) return;
      const summary = mod.buildConfirmationSummary(scannedItems, selectedIds);
      if (summary.count === 0) return;

      isRunning = true;
      stopRequested = false;
      els.confirmBox.classList.remove('show');
      els.resultBox.classList.add('hidden');
      els.progressBox.classList.remove('hidden');
      els.btnStop.disabled = false;
      updateCounters();

      try {
        const res = await mod.runBatchArchiveQueue({
          items: summary.items,
          triggerArchive: (item) => triggerSingleRowArchive(item),
          waitForSuccess: (item) => waitForSingleRowSuccess(item, currentTableEl, mod),
          shouldStop: () => stopRequested,
          onProgress: (info) => {
            if (info.status === 'sending') {
              els.progressText.textContent = `正在處理第 ${info.index} / ${info.total} 件：${info.current.docNo}…`;
            } else if (info.status === 'stopped') {
              els.progressText.textContent = '已停止後續送出（已送出項目不回滾）';
            }
          }
        });
        renderResultSummary(res);
      } finally {
        isRunning = false;
        els.progressBox.classList.add('hidden');
        selectedIds = mod.createDefaultSelection(scannedItems);
        updateCounters();
      }
    });

    els.btnStop.addEventListener('click', () => {
      stopRequested = true;
      els.btnStop.disabled = true;
      els.progressText.textContent = '正在停止…（目前進行中項目等待回報後即停止，已送出不回滾）';
    });

    els.btnDiagnose.addEventListener('click', () => {
      const diag = buildSanitizedDiagnostics(mod);
      lastDiagJson = JSON.stringify(diag, null, 2);
      els.diagTitle.textContent = `去敏元件診斷（${diag.pathname}｜表格 ${diag.tableCount}）`;
      els.diagPre.textContent = lastDiagJson;
      els.diagBox.classList.remove('hidden');
    });

    els.btnCopyDiag.addEventListener('click', async () => {
      const ok = await copyText(lastDiagJson);
      els.btnCopyDiag.textContent = ok ? '✅ 已複製去敏清單' : '⚠ 複製失敗';
      setTimeout(() => {
        els.btnCopyDiag.textContent = '📋 複製去敏清單';
      }, 2000);
    });

    els.btnHideDiag.addEventListener('click', () => {
      els.diagBox.classList.add('hidden');
    });
  }

  let mounting = false;

  function ensureMounted() {
    if (mounting || !document.body || document.getElementById('nsps-odis-archive-root')) return;
    mounting = true;
    mountUi()
      .catch(() => {
        // 靜默失敗避免干擾公文系統本身
      })
      .finally(() => {
        mounting = false;
      });
  }

  function bootstrap() {
    ensureMounted();

    // 若 ASP.NET UpdatePanel 重繪 body 把按鈕移除，自動補掛
    if (document.documentElement) {
      let timer = null;
      const observer = new MutationObserver(() => {
        if (document.getElementById('nsps-odis-archive-root')) return;
        clearTimeout(timer);
        timer = setTimeout(ensureMounted, 180);
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap, { once: true });
  } else {
    bootstrap();
  }
})();
