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
  let searchQuery = '';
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
    const decisionUnitIdx = headers.findIndex((h) => /決行單位/.test(h));
    const decisionBossIdx = headers.findIndex((h) => /決行長官/.test(h));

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
    const readCleanCellText = (cell) => {
      if (!cell) return '';
      const clone = cell.cloneNode(true);
      for (const injected of clone.querySelectorAll('.nsps-inline-action-bar, .nsps-opinion-pill, .nsps-unit-opinions')) {
        injected.remove();
      }
      return (clone.textContent || '').replace(/\s+/g, ' ').trim();
    };
    bodyRows.forEach((tr, idx) => {
      const cells = Array.from(tr.querySelectorAll(':scope > td'));
      const texts = cells.map(readCleanCellText);

      if (texts.every((t) => !t)) return;

      const mapped = mod.extractRowByHeaderMap(texts, headerMap);
      const nextBtnEl = tr.querySelector(IBTN_NEXT_SELECTOR);
      const nextBtnId = nextBtnEl?.id || '';
      const rowId = nextBtnId || `fki-row-${idx}-${mapped.docNo !== '未辨識' ? mapped.docNo : idx}`;

      const decisionUnit = decisionUnitIdx >= 0 ? texts[decisionUnitIdx] || '' : '';
      const decisionBoss = decisionBossIdx >= 0 ? texts[decisionBossIdx] || '' : '';
      // 將「校長室」等決行單位轉成自然簽辦身分（例：校長）
      const defaultSignerRole = /校長/.test(decisionUnit)
        ? '校長'
        : decisionUnit
          ? decisionUnit.replace(/室$|處$/, '主任')
          : decisionBoss || '決行長官';

      items.push({
        id: rowId,
        rowIndex: idx,
        docNo: mapped.docNo,
        subject: mapped.subject,
        decisionDate: mapped.decisionDate,
        decision: mapped.decision,
        defaultSignerRole,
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

    // 僅檢視 FKI_GRID1 第一筆資料列的欄位結構與按鈕開啟方式（嚴格去敏，不含文號、主旨、姓名或參數值）
    let firstRowInspect = null;
    if (fkiGrid.table) {
      const firstDataRow = Array.from(fkiGrid.table.querySelectorAll('tbody tr, tr')).find((tr) => {
        if (tr === fkiGrid.headerRow) return false;
        if (tr.closest('thead') || tr.closest('tfoot')) return false;
        if (tr.closest('table') !== fkiGrid.table) return false;
        if (tr.querySelectorAll('th').length > 0 && tr.querySelectorAll('td').length === 0) return false;
        return tr.querySelectorAll(':scope > td').length >= 3 && isVisible(tr);
      });
      if (firstDataRow) {
        const sanitizeHandler = (raw) => {
          const s = String(raw || '').replace(/\s+/g, ' ').trim();
          if (!s) return '';
          // 只保留函式名與 .aspx 路徑，移除所有括號內實參與查詢字串
          const fnMatches = Array.from(s.matchAll(/([A-Za-z_$][A-Za-z0-9_$.]{1,40})\s*\(/g)).map((m) => m[1]);
          const pathMatches = Array.from(s.matchAll(/([A-Za-z0-9_./-]+\.aspx)/gi)).map((m) => m[1]);
          return Array.from(new Set([...fnMatches, ...pathMatches])).slice(0, 5).join(' | ');
        };
        const cells = Array.from(firstDataRow.querySelectorAll(':scope > td'));
        firstRowInspect = {
          cellCount: cells.length,
          cells: cells.map((td, idx) => {
            const hiddenInputs = Array.from(td.querySelectorAll('input[type="hidden"]')).map((i) => i.id || i.name || 'hidden');
            const controls = Array.from(td.querySelectorAll('a, button, input[type="image"], input[type="button"], img[onclick]'))
              .filter((el) => !el.closest('.nsps-inline-action-bar'))
              .slice(0, 6)
              .map((el) => ({
                tag: el.tagName.toLowerCase(),
                id: el.id || '',
                titleOrAlt: sanitize(el.getAttribute('title') || el.getAttribute('alt') || ''),
                handlerSummary: sanitizeHandler(el.getAttribute('onclick') || el.getAttribute('href') || '')
              }));
            return {
              colIndex: idx,
              header: fkiGridHeaders[idx] || '',
              hasTitleAttr: Boolean(td.getAttribute('title')),
              hiddenInputs: hiddenInputs.slice(0, 5),
              controls
            };
          })
        };
      }
    }

    // 檢視 GdocDetailWinOpen 的呼叫參數結構與腳本來源（嚴格去敏：不含文號、主旨、姓名或參數實值）
    const detailLink = document.getElementById('FKI_GRID1_FKI_GDOC_SHOW4_0');
    const detailOnclickRaw = String(detailLink?.getAttribute('onclick') || detailLink?.getAttribute('href') || '');
    const argBlockMatch = detailOnclickRaw.match(/GdocDetailWinOpen\s*\(([^)]*)\)/i);
    const argShapes = argBlockMatch
      ? argBlockMatch[1]
          .split(',')
          .map((arg, i) => {
            const trimmed = arg.trim();
            const isQuoted = /^['"].*['"]$/.test(trimmed);
            const inner = isQuoted ? trimmed.slice(1, -1) : trimmed;
            const kind = /^\d+$/.test(inner)
              ? `num(len=${inner.length})`
              : /^[A-Za-z0-9_-]+$/.test(inner)
                ? `code(len=${inner.length})`
                : `str(len=${inner.length})`;
            return { index: i, quoted: isQuoted, kind };
          })
      : [];

    const scriptSrcs = Array.from(document.querySelectorAll('script[src]'))
      .map((s) => String(s.getAttribute('src') || '').split(/[?#]/)[0])
      .filter((src) => /gdoc|gdms|list|comm|lib|user/i.test(src))
      .slice(0, 15);

    const inlineDetailSnippet = Array.from(document.querySelectorAll('script:not([src])'))
      .map((s) => s.textContent || '')
      .find((txt) => /GdocDetailWinOpen/i.test(txt));
    const detailFnMatch = inlineDetailSnippet
      ? inlineDetailSnippet.match(/GdocDetailWinOpen[\s\S]{0,400}/i)?.[0] || ''
      : '';

    const detailOpenInspect = {
      foundDetailControl: Boolean(detailLink),
      argCount: argShapes.length,
      argShapes,
      relatedScriptSrcs: scriptSrcs,
      inlineSnippetFound: Boolean(detailFnMatch),
      inlineSnippetPaths: Array.from(new Set(Array.from(detailFnMatch.matchAll(/([A-Za-z0-9_./-]+\.aspx)/gi)).map((m) => m[1])))
    };

    return {
      schemaVersion: 6,
      sanitized: true,
      note: '已去敏：不含文號、主旨、姓名、欄位值、Cookie、Token 或網址查詢參數',
      pathname: String(window.location?.pathname || ''),
      fkiGridFound: Boolean(fkiGrid.table),
      fkiGridId: fkiGrid.table?.id || '',
      fkiGridHeaders,
      ibtnNextCount,
      detailOpenInspect,
      firstRowInspect,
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
      'position:fixed;right:0;bottom:0;z-index:2147483000;pointer-events:none;font-family:-apple-system,BlinkMacSystemFont,"Noto Sans TC","Microsoft JhengHei",sans-serif;';
    document.body.appendChild(host);

    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      :host {
        all: initial;
        font-family: -apple-system, BlinkMacSystemFont, "Noto Sans TC", "Microsoft JhengHei", sans-serif;
        /* 方案 A（預設）：溫潤公務極簡風 ＋ v4.1 統一色彩語意（WCAG AA >= 4.5:1） */
        --sem-blue: #1e4b8f;
        --sem-blue-hover: #173b73;
        --sem-green: #157353;
        --sem-green-hover: #105b41;
        --sem-orange: #a8550c;
        --sem-orange-hover: #874308;
        --sem-red: #b83232;
        --sem-red-hover: #942525;
        --sem-red-soft: #fbeaea;
        --font-size-body: 14px;
        --font-size-title: 16px;
        --bg: #f3f2ee;
        --surface: #fcfcfa;
        --surface-muted: #f5f4ef;
        --surface-hover: #eceae2;
        --border: #dcd9d0;
        --border-strong: #c4bfb2;
        --text: #1e242b;
        --text-muted: #5c636e;
        --primary: #1e4b8f;
        --primary-hover: #173b73;
        --primary-soft: #e8eef7;
        --primary-lip: 0 2px 6px rgba(30, 75, 143, 0.22);
        --save-lip: none;
        --danger: #b83232;
        --danger-hover: #942525;
        --safe-bg: #e7f4ee;
        --safe-border: #b3decb;
        --safe-text: #0f6246;
        --warn-bg: #fef6e6;
        --warn-border: #f0d192;
        --warn-text: #854d0e;
        --radius-xs: 4px;
        --radius-sm: 6px;
        --radius-md: 8px;
        --radius-lg: 12px;
        --shadow-modal: 0 18px 40px rgba(15, 23, 42, 0.18);
        --transition: 140ms ease;
        --press: scale(0.96);
      }
      :host([data-sf-theme="fresh"]) {
        /* 方案 B：現代教育清新風 (Crisp Edu-Fresh) */
        --sem-blue: #1d5fd1;
        --sem-blue-hover: #174da9;
        --sem-green: #0d8258;
        --sem-green-hover: #096846;
        --sem-orange: #b85c0b;
        --sem-orange-hover: #964907;
        --sem-red: #c63636;
        --sem-red-hover: #9f2626;
        --sem-red-soft: #feecec;
        --bg: #f1f5f9;
        --surface: #ffffff;
        --surface-muted: #f8fafc;
        --surface-hover: #eef2f7;
        --border: #d8e2ee;
        --border-strong: #bac8da;
        --text: #0f172a;
        --text-muted: #52647a;
        --primary: #1d5fd1;
        --primary-hover: #174da9;
        --primary-soft: #e9f1fe;
        --primary-lip: 0 2px 7px rgba(29, 95, 209, 0.25);
        --save-lip: none;
        --danger: #c63636;
        --danger-hover: #9f2626;
        --safe-bg: #e6f7f0;
        --safe-border: #a6e3c9;
        --safe-text: #0a6c49;
        --warn-bg: #fff8e6;
        --warn-border: #f5d27b;
        --warn-text: #92400e;
        --radius-xs: 5px;
        --radius-sm: 8px;
        --radius-md: 10px;
        --radius-lg: 14px;
        --shadow-modal: 0 20px 44px rgba(15, 23, 42, 0.2);
        --transition: 160ms cubic-bezier(0.2, 0.8, 0.2, 1);
        --press: scale(0.96);
      }
      * { box-sizing: border-box; }
      svg { display: inline-block; vertical-align: middle; flex-shrink: 0; }
      .fab {
        display: none;
      }
      .backdrop {
        display: none;
        position: fixed;
        inset: 0;
        pointer-events: auto;
        background: rgba(15, 23, 42, 0.48);
        align-items: center;
        justify-content: center;
        padding: 16px;
        z-index: 2147483001;
      }
      .backdrop.open { display: flex; }
      .modal {
        width: min(760px, 96vw);
        max-height: 88vh;
        background: var(--surface);
        color: var(--text);
        border-radius: var(--radius-lg);
        border: 1px solid var(--border);
        box-shadow: var(--shadow-modal);
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 16px;
        background: var(--surface-muted);
        border-bottom: 1px solid var(--border);
        color: var(--text);
      }
      .title { font-size: 15px; font-weight: 700; display: flex; align-items: center; gap: 8px; }
      .badge-safe {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        font-size: 11px;
        font-weight: 700;
        background: var(--safe-bg);
        border: 1px solid var(--safe-border);
        color: var(--safe-text);
        padding: 2px 8px;
        border-radius: 999px;
      }
      .icon-btn {
        width: 28px;
        height: 28px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border: 1px solid transparent;
        border-radius: var(--radius-sm);
        background: transparent;
        color: var(--text-muted);
        font-size: 16px;
        cursor: pointer;
        transition: all var(--transition);
      }
      .icon-btn:hover { background: var(--surface-hover); color: var(--text); }
      .safety-bar {
        margin: 12px 16px 0;
        padding: 8px 12px;
        border-radius: var(--radius-sm);
        background: var(--warn-bg);
        border: 1px solid var(--warn-border);
        color: var(--warn-text);
        font-size: 12px;
        font-weight: 600;
        display: flex;
        align-items: center;
        gap: 7px;
      }
      .toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 8px;
        padding: 10px 16px;
        border-bottom: 1px solid var(--border);
        background: var(--surface);
      }
      .toolbar-left { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
      .search-input {
        height: 30px;
        padding: 0 10px;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--surface);
        color: var(--text);
        font-size: 12px;
        width: 200px;
      }
      .count-tag {
        font-size: 12px;
        font-weight: 700;
        color: var(--primary);
        background: var(--primary-soft);
        padding: 4px 10px;
        border-radius: 999px;
      }
      .btn {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 31px;
        padding: 0 12px;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border);
        background: var(--surface-muted);
        color: var(--text);
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        box-shadow: var(--save-lip);
        transition: all var(--transition);
      }
      .btn:hover:not(:disabled) { background: var(--surface-hover); border-color: var(--border-strong); }
      .btn:active:not(:disabled) { transform: var(--press); box-shadow: none; }
      .btn:disabled { opacity: 0.45; cursor: not-allowed; box-shadow: none; }
      .btn-primary { background: var(--primary); border-color: var(--primary); color: #ffffff; box-shadow: var(--primary-lip); }
      .btn-primary:hover:not(:disabled) { background: var(--primary-hover); border-color: var(--primary-hover); }
      .btn-danger, .sem-danger { background: var(--sem-red); border-color: var(--sem-red); color: #ffffff; }
      .btn-danger:hover:not(:disabled), .sem-danger:hover:not(:disabled) { background: var(--sem-red-hover); border-color: var(--sem-red-hover); color: #ffffff; }
      .archive-danger-zone {
        margin-left: auto;
        display: inline-flex;
        align-items: center;
        gap: 10px;
        padding: 6px 12px;
        border-radius: 9px;
        border: 1.5px solid var(--sem-red);
        background: var(--sem-red-soft);
      }
      .archive-danger-label {
        font-size: 12px;
        font-weight: 800;
        color: #7f1d1d;
      }
      .body { padding: 12px 16px; overflow-y: auto; flex: 1; display: flex; flex-direction: column; gap: 10px; }
      table { width: 100%; border-collapse: collapse; font-size: 12px; }
      th, td { padding: 8px 8px; border-bottom: 1px solid var(--border); text-align: left; vertical-align: middle; }
      th { background: var(--surface-muted); font-weight: 700; color: var(--text-muted); position: sticky; top: 0; }
      tr:hover td { background: var(--surface-muted); }
      .pill-runi { display: inline-block; padding: 2px 8px; border-radius: var(--radius-xs); background: var(--safe-bg); color: var(--safe-text); font-weight: 700; font-size: 11px; }
      .pill-other { display: inline-block; padding: 2px 8px; border-radius: var(--radius-xs); background: var(--surface-muted); border: 1px solid var(--border); color: var(--text-muted); font-size: 11px; }
      .pill-opinion-warn { display: inline-block; padding: 2px 8px; border-radius: var(--radius-xs); background: var(--warn-bg); border: 1px solid var(--warn-border); color: var(--warn-text); font-weight: 700; font-size: 11px; margin-top: 3px; }
      .alert-box { padding: 10px 12px; border-radius: var(--radius-sm); font-size: 12px; line-height: 1.5; border: 1px solid var(--border); background: var(--surface-muted); }
      .alert-warn { border-color: var(--warn-border); background: var(--warn-bg); color: var(--warn-text); }
      .alert-ok { border-color: var(--safe-border); background: var(--safe-bg); color: var(--safe-text); }
      .footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 11px 16px;
        border-top: 1px solid var(--border);
        background: var(--surface-muted);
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
        border: 1.5px solid var(--warn-border);
        border-radius: var(--radius-md);
        background: var(--warn-bg);
        color: var(--warn-text);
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
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M21 8v13H3V8M1 3h22v5H1zM10 12h4"/></svg>
              <span>批次歸檔核對｜決行公文</span>
              <span class="badge-safe">逐件確認・不重送</span>
            </div>
            <button type="button" class="icon-btn" id="btn-close" title="關閉">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
            </button>
          </div>
          <div class="safety-bar">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 9v4M12 17h.01"/><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/></svg>
            <span>安全機制：預設全不勾選｜「只勾如擬」僅比對整句「如擬」｜送出前二次確認｜待確認絕不自動重送</span>
          </div>
          <div class="toolbar">
            <div class="toolbar-left">
              <input type="text" id="input-archive-search" class="search-input" placeholder="搜尋文號、主旨或決行日期…" />
              <button type="button" class="btn" id="btn-prefetch-opinions" title="逐件背景唯讀開啟目前頁面尚未讀取的決行公文，擷取最高與各級批示後自動關閉，讀完本頁自動停止">🔍 預讀本頁批示</button>
              <button type="button" class="btn" id="btn-clear-refetch" title="清空目前快取的裁示意見並重新抓取本頁決行公文">🗑 清空重抓</button>
              <button type="button" class="btn" id="btn-only-runi">只勾「如擬」</button>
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
                <button type="button" class="btn btn-danger sem-danger" id="btn-confirm-go">確認逐件送出</button>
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
                    <th style="width:120px;">文號</th>
                    <th>主旨</th>
                    <th style="width:92px;">決行日期</th>
                    <th style="width:190px;">結案方式／決行</th>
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
            <div style="display:flex;gap:8px;align-items:center;">
              <button type="button" class="btn" id="btn-diagnose">診斷</button>
              <button type="button" class="btn" id="btn-cancel-bottom">關閉</button>
            </div>
            <div class="archive-danger-zone" role="region" aria-label="歸檔送出危險操作區">
              <span class="archive-danger-label">正式歸檔送出區</span>
              <button type="button" class="btn btn-danger sem-danger" id="btn-start-submit" disabled>送出已勾選（0 件）</button>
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
      inputSearch: shadow.getElementById('input-archive-search'),
      btnPrefetchOpinions: shadow.getElementById('btn-prefetch-opinions'),
      btnClearRefetch: shadow.getElementById('btn-clear-refetch'),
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

    let opinionCacheMod = null;
    let opinionCacheMap = {};
    async function refreshOpinionCache() {
      try {
        if (!opinionCacheMod) {
          opinionCacheMod = await import(chrome.runtime.getURL('lib/decision-opinion-cache.js'));
        }
        const stored = await chrome.storage.local.get(opinionCacheMod.STORAGE_KEY_DECISION_OPINIONS);
        opinionCacheMap = opinionCacheMod.normalizeOpinionCache(stored?.[opinionCacheMod.STORAGE_KEY_DECISION_OPINIONS]);
      } catch {
        opinionCacheMap = {};
      }
    }

    let currentTableEl = null;
    let isPrefetching = false;
    let prefetchStopRequested = false;

    function getVisibleItems() {
      return mod.filterArchiveItems(scannedItems, searchQuery);
    }

    function updateCounters() {
      const n = selectedIds.size;
      const total = scannedItems.length;
      const visibleCount = getVisibleItems().length;
      els.selectedCount.textContent = searchQuery.trim()
        ? `已勾選 ${n} / 顯示 ${visibleCount} / 共 ${total} 件`
        : `已勾選 ${n} / 共 ${total} 件`;
      els.btnStartSubmit.textContent = `送出已勾選（${n} 件）`;
      els.btnStartSubmit.disabled = isRunning || isPrefetching || n === 0;
      els.btnOnlyRuNi.disabled = isRunning || isPrefetching || !canSelectRuNi || visibleCount === 0;
      if (els.btnPrefetchOpinions) {
        const missingCount = scannedItems.filter((it) => !it.cachedOpinion).length;
        els.btnPrefetchOpinions.disabled = isRunning || (!isPrefetching && missingCount === 0);
        els.btnPrefetchOpinions.textContent = isPrefetching
          ? '⏹ 停止預讀'
          : missingCount > 0
            ? `🔍 預讀本頁批示 (${missingCount})`
            : '✔ 本頁批示已齊全';
      }
      if (els.btnClearRefetch) {
        els.btnClearRefetch.disabled = isRunning || isPrefetching || scannedItems.length === 0;
      }
      els.btnOnlyRuNi.title = canSelectRuNi
        ? '僅勾選目前顯示列中結案方式／決行結果整句為「如擬」的公文'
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

      const visibleItems = getVisibleItems();
      for (const item of visibleItems) {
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

        // 依各級簽辦身分呈現（校長置頂，接著各級主任／單位，例：校長：如擬、會計主任：…）
        // 注意：若僅有未署名的「統整意見」，絕不拿原表「決行單位（校長室）」硬冠上「校長：」，避免張冠李戴
        const roleEntries = Array.isArray(item.unitOpinions) ? [...item.unitOpinions] : [];
        const normTop = String(item.cachedOpinion || '').replace(/\s+/g, '');
        if (item.cachedOpinion && !roleEntries.some((u) => String(u.opinion || '').replace(/\s+/g, '') === normTop)) {
          roleEntries.push({
            unit: '統整意見',
            opinion: item.cachedOpinion
          });
        }
        // 確保有明確署名的「校長」排在最前面，未署名「統整意見」排在後面
        roleEntries.sort((a, b) => {
          const score = (u) => (/校長/.test(u || '') ? 2 : u === '統整意見' ? 0 : 1);
          return score(b.unit) - score(a.unit);
        });

        const shownSet = new Set();
        const namedOpinionTexts = new Set(
          roleEntries
            .filter((e) => e.unit && e.unit !== '統整意見')
            .map((e) => String(e.opinion || '').replace(/^(?:統整意見|決行意見|意見)\s*[：:]\s*/, '').replace(/\s+/g, ''))
        );
        let renderedCount = 0;
        for (const entry of roleEntries.slice(0, 6)) {
          const opText = String(entry.opinion || '')
            .replace(/^(?:統整意見|決行意見|簽核意見|批示|意見)\s*[：:]\s*/g, '')
            .trim();
          const roleName = String(entry.unit || '').trim();
          const normOpKey = opText.replace(/\s+/g, '');
          // 若已有具名簽辦身分涵蓋相同意見文字，不再重複顯示「統整意見」備援列
          if (roleName === '統整意見' && namedOpinionTexts.has(normOpKey)) continue;
          const dedupeKey = `${roleName}|${normOpKey}`;
          if (!opText || shownSet.has(dedupeKey)) continue;
          shownSet.add(dedupeKey);

          const opExact = mod.isExactRuNi(opText);
          const opPill = document.createElement('div');
          opPill.className = opExact ? 'pill-runi' : 'pill-opinion-warn';
          if (renderedCount > 0) opPill.style.marginTop = '3px';
          const labelText = roleName ? `${roleName}：${opText}` : opText;
          opPill.textContent = labelText;
          opPill.title = labelText;
          tdDec.appendChild(opPill);
          renderedCount += 1;
        }

        // 結案方式欄不顯示「存查」；僅於完全未讀取到批示時顯示提示（若原表本身非存查且為有效批示則保留）
        if (renderedCount === 0) {
          const rawDec = String(item.decision || '').trim();
          const pill = document.createElement('span');
          if (rawDec && rawDec !== '存查' && rawDec !== '未辨識') {
            pill.className = mod.isExactRuNi(rawDec) ? 'pill-runi' : 'pill-other';
            pill.textContent = rawDec;
          } else {
            pill.className = 'pill-other';
            pill.textContent = '尚未讀取批示';
          }
          tdDec.appendChild(pill);
        }

        tr.append(tdCheck, tdDoc, tdSub, tdDate, tdDec);
        els.tbody.appendChild(tr);
      }

      updateCounters();
    }

    async function rescan() {
      await refreshOpinionCache();
      const { table, canSelectRuNi: ruNiOk, items } = scanDocumentRows(mod);
      currentTableEl = table;
      // 若本機批示快取已有對應文號但尚未紀錄主旨重點，順手從本頁清單補齊
      if (opinionCacheMod?.enrichOpinionCacheSubjects && items.length > 0) {
        const subjectMap = {};
        for (const it of items) {
          if (it.docNo && it.subject) subjectMap[it.docNo] = it.subject;
        }
        const enriched = opinionCacheMod.enrichOpinionCacheSubjects(opinionCacheMap, subjectMap, Date.now());
        if (enriched.changed) {
          opinionCacheMap = enriched.cache;
          chrome.storage.local
            .set({ [opinionCacheMod.STORAGE_KEY_DECISION_OPINIONS]: opinionCacheMap })
            .catch(() => {});
        }
      }
      let hasAnyCachedOpinion = false;
      scannedItems = items.map((item) => {
        const normNo = opinionCacheMod ? opinionCacheMod.normalizeDocNo(item.docNo) : '';
        const cachedObj = normNo ? opinionCacheMap[normNo] : null;
        const cached = cachedObj?.opinion || '';
        const unitOpinions = Array.isArray(cachedObj?.unitOpinions) ? cachedObj.unitOpinions : [];
        if (cached || unitOpinions.length > 0) hasAnyCachedOpinion = true;
        // 安全比對：若任一級意見含非「如擬」的實質指示（如會計主任提醒勿採購），「只勾如擬」保守不自動勾選
        const hasOtherDirective = unitOpinions.some((u) => u.opinion && !mod.isExactRuNi(u.opinion));
        const effectiveDecision = hasOtherDirective ? unitOpinions.find((u) => !mod.isExactRuNi(u.opinion))?.opinion || cached : cached || item.decision;
        return {
          ...item,
          cachedOpinion: cached,
          unitOpinions,
          effectiveDecision
        };
      });
      canSelectRuNi = ruNiOk || hasAnyCachedOpinion;
      searchQuery = '';
      if (els.inputSearch) els.inputSearch.value = '';
      // 安全預設：重新掃描後一律全部不勾選
      selectedIds = mod.createDefaultSelection(scannedItems);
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

    // 供頂部工具條「📦 批次歸檔 (N)」或決行頁列內「歸檔」按鈕呼叫（仍嚴格經過二次確認）
    window.addEventListener('nsps:open-batch-archive', async (ev) => {
      if (isRunning) return;
      const focusDocNo = String(ev?.detail?.focusDocNo || '').trim();
      els.backdrop.classList.add('open');
      els.resultBox.classList.add('hidden');
      await rescan();
      if (focusDocNo) {
        const target = scannedItems.find((it) => it.docNo === focusDocNo);
        if (target) {
          selectedIds = new Set([target.id]);
          renderRows();
          // 自動展開二次確認視窗，由使用者親自核對文號後才按「確認逐件送出」
          const summary = mod.buildConfirmationSummary(scannedItems, selectedIds);
          els.confirmTitle.textContent = `二次確認：即將送出歸檔共 ${summary.count} 件（決行公文）`;
          els.confirmList.textContent = '';
          for (const docNo of summary.docNumbers) {
            const li = document.createElement('li');
            li.textContent = docNo;
            els.confirmList.appendChild(li);
          }
          els.btnConfirmGo.textContent = `確認逐件送出（${summary.count} 件）`;
          els.confirmBox.classList.add('show');
        }
      }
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

    els.inputSearch?.addEventListener('input', () => {
      if (isRunning) return;
      searchQuery = els.inputSearch.value || '';
      els.confirmBox.classList.remove('show');
      renderRows();
    });

    async function runPageOpinionPrefetch() {
      // 嚴格只預讀「目前頁面」尚未快取批示的決行公文，全程背景靜默執行、讀完本頁自動停止，不顯現進度方塊與停止按鈕
      const targets = scannedItems.filter((it) => !it.cachedOpinion && it.rowEl?.isConnected);
      if (targets.length === 0) return;

      isPrefetching = true;
      prefetchStopRequested = false;
      els.confirmBox.classList.remove('show');
      els.progressBox.classList.add('hidden');
      updateCounters();

      let updated = 0;
      for (let i = 0; i < targets.length; i++) {
        if (prefetchStopRequested) break;
        const item = targets[i];
        if (els.btnPrefetchOpinions) {
          els.btnPrefetchOpinions.textContent = `🔍 背景預讀中 (${i + 1}/${targets.length})`;
        }

        // 僅觸發該列「公文檢視／簽辦」圖示（FKI_GRID1_ibtnSIGN_*），嚴格排除 ibtnNext 歸檔鈕
        const viewBtn = item.rowEl.querySelector('input[id^="FKI_GRID1_ibtnSIGN_"]');
        if (!viewBtn || !isVisible(viewBtn)) continue;

        await new Promise((resolve) =>
          chrome.runtime.sendMessage({ type: 'PREFETCH_OPINION_PREPARE', docNo: item.docNo }, () => resolve())
        );
        viewBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));

        const waitRes = await new Promise((resolve) =>
          chrome.runtime.sendMessage({ type: 'PREFETCH_OPINION_WAIT', timeoutMs: 8500 }, (resp) => resolve(resp || {}))
        );
        if (waitRes?.status === 'captured') {
          updated += 1;
        }
        await refreshOpinionCache();
        scannedItems = scannedItems.map((row) => {
          const normNo = opinionCacheMod ? opinionCacheMod.normalizeDocNo(row.docNo) : '';
          const cachedObj = normNo ? opinionCacheMap[normNo] : null;
          const cached = cachedObj?.opinion || '';
          const unitOpinions = Array.isArray(cachedObj?.unitOpinions) ? cachedObj.unitOpinions : [];
          const hasOtherDirective = unitOpinions.some((u) => u.opinion && !mod.isExactRuNi(u.opinion));
          const effectiveDecision = hasOtherDirective
            ? unitOpinions.find((u) => !mod.isExactRuNi(u.opinion))?.opinion || cached
            : cached || row.decision;
          return { ...row, cachedOpinion: cached, unitOpinions, effectiveDecision };
        });
        if (updated > 0) canSelectRuNi = true;
        renderRows();

        if (!prefetchStopRequested && i < targets.length - 1) {
          await new Promise((r) => setTimeout(r, 350));
        }
      }

      isPrefetching = false;
      prefetchStopRequested = false;
      els.progressBox.classList.add('hidden');
      updateCounters();
    }

    els.btnPrefetchOpinions?.addEventListener('click', async () => {
      if (isRunning) return;
      if (isPrefetching) {
        prefetchStopRequested = true;
        chrome.runtime.sendMessage({ type: 'PREFETCH_OPINION_CANCEL' }, () => {});
        return;
      }
      await runPageOpinionPrefetch();
    });

    els.btnClearRefetch?.addEventListener('click', async () => {
      if (isRunning || isPrefetching) return;
      try {
        if (!opinionCacheMod) {
          opinionCacheMod = await import(chrome.runtime.getURL('lib/decision-opinion-cache.js'));
        }
        const key = opinionCacheMod.STORAGE_KEY_DECISION_OPINIONS;
        const stored = await chrome.storage.local.get(key);
        const nextCache = opinionCacheMod.normalizeOpinionCache(stored?.[key]);
        // 僅清除目前頁面公文的舊快取並立即重抓
        for (const item of scannedItems) {
          const normNo = opinionCacheMod.normalizeDocNo(item.docNo);
          if (normNo && Object.prototype.hasOwnProperty.call(nextCache, normNo)) {
            delete nextCache[normNo];
          }
        }
        await chrome.storage.local.set({ [key]: nextCache });
      } catch {
        // 忽略本機寫入例外
      }
      await rescan();
      await runPageOpinionPrefetch();
    });

    els.btnOnlyRuNi.addEventListener('click', () => {
      if (isRunning || !canSelectRuNi) return;
      const visibleForCheck = getVisibleItems().map((it) => ({
        ...it,
        decision: it.effectiveDecision || it.decision
      }));
      selectedIds = mod.selectOnlyExactRuNi(visibleForCheck);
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

    const applyArchiveTheme = (theme) => {
      if (theme === 'fresh' || theme === 'vibrant') host.setAttribute('data-sf-theme', 'fresh');
      else host.removeAttribute('data-sf-theme');
    };
    chrome.storage.local.get('nspsUiTheme').then((res) => applyArchiveTheme(res?.nspsUiTheme)).catch(() => {});
    if (chrome?.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, area) => {
        if (area === 'local' && changes.nspsUiTheme) {
          applyArchiveTheme(changes.nspsUiTheme.newValue);
        }
      });
    }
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
