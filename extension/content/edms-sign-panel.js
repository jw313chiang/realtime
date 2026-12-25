/**
 * 嘉義縣公文編輯器（EDMS /DocEditorHome）左下角簽辦範本浮動面板（ISOLATED World，只填不送）
 *
 * 概念與浮動面板架構參考開源專案 cagoooo/tw-school-gongwen-autofill 的 edms.js，
 * 與本專案 extension/lib/sign-templates.js 及 sidepanel 簽辦範本分頁共用 chrome.storage.local 資料。
 *
 * 安全邊界（嚴格遵守）：
 *   1. 只填入便簽擬辦內容、決行層級與（有設定才填的）檔號分類，絕不自動儲存、傳送或簽章。
 *   2. 純本機離線運作，零外部 CDN、不連網、不存取密碼或憑證 PIN。
 *   3. 診斷輸出嚴格去敏，不含文號、姓名、欄位值或 Token。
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

(function initNspsEdmsSignPanel() {
  'use strict';

  // 雙重網域與路徑檢查（搭配 manifest matches，嚴格限定嘉義縣公文編輯器 /DocEditorHome*）
  const hostname = String(window.location?.hostname || '').toLowerCase();
  const pathname = String(window.location?.pathname || '');
  if (hostname !== 'edmscloud.cyhg.gov.tw' || !pathname.startsWith('/DocEditorHome')) {
    return;
  }

  if (window !== window.top) return;
  if (window.__NSPS_EDMS_SIGN_PANEL_LOADED__ && document.getElementById('nsps-edms-sign-root')) return;
  window.__NSPS_EDMS_SIGN_PANEL_LOADED__ = true;
  console.info('[校務快轉] edms-sign-panel injected:', pathname);

  const CHANNEL = 'NSPS_EDMS_SIGN_BRIDGE';
  const BRIDGE_TIMEOUT_MS = 2500;
  const pendingRequests = new Map();

  let tplModule = null;
  let allTemplates = [];
  let lastRenderedText = '';
  let lastDiagnosticJson = '';
  let isPanelOpen = false;

  /**
   * 監聽來自 MAIN world 的回覆訊息
   */
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    if (event.origin !== window.location.origin) return;

    const msg = event.data;
    if (!msg || msg.channel !== CHANNEL || msg.direction !== 'TO_PANEL') return;

    const resolver = pendingRequests.get(msg.requestId);
    if (!resolver) return;
    pendingRequests.delete(msg.requestId);
    clearTimeout(resolver.timer);
    resolver.resolve(msg);
  });

  /**
   * 傳送指令至 MAIN world 並等待回覆
   */
  function callMainWorld(action, payload = {}) {
    return new Promise((resolve) => {
      const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const timer = setTimeout(() => {
        pendingRequests.delete(requestId);
        resolve({
          ok: false,
          error: '編輯器元件橋接回應逾時，請確認頁面已完整載入。'
        });
      }, BRIDGE_TIMEOUT_MS);

      pendingRequests.set(requestId, { resolve, timer });
      window.postMessage(
        {
          channel: CHANNEL,
          direction: 'TO_MAIN',
          requestId,
          action,
          payload
        },
        window.location.origin
      );
    });
  }

  /**
   * 載入共享範本模組（與 sidepanel 單一資料來源）
   */
  async function loadTemplateModule() {
    if (tplModule) return tplModule;
    const modUrl = chrome.runtime.getURL('lib/sign-templates.js');
    tplModule = await import(modUrl);
    return tplModule;
  }

  /**
   * 從 chrome.storage.local 讀取自訂範本並合併內建範本
   */
  async function loadAllTemplates() {
    const mod = await loadTemplateModule();
    const key = mod.STORAGE_KEY_CUSTOM_SIGN_TEMPLATES;
    const stored = await chrome.storage.local.get(key).catch(() => ({}));
    const customList = Array.isArray(stored?.[key]) ? stored[key] : [];
    allTemplates = mod.getTemplates(customList);
    return allTemplates;
  }

  /**
   * 複製純文字至剪貼簿
   */
  async function copyToClipboard(text) {
    const str = String(text || '');
    if (!str) return false;
    try {
      await navigator.clipboard.writeText(str);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = str;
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
   * 建立 Shadow DOM 左下角浮動按鈕與簽辦面板
   */
  function mountUi() {
    const host = document.createElement('div');
    host.id = 'nsps-edms-sign-root';
    host.style.cssText =
      'position:fixed;left:16px;bottom:16px;z-index:2147483000;font-family:-apple-system,BlinkMacSystemFont,"Noto Sans TC","Microsoft JhengHei",sans-serif;';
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
        border: 1px solid #1d4ed8;
        border-radius: 999px;
        background: #2563eb;
        color: #ffffff;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
        box-shadow: 0 6px 18px rgba(15, 23, 42, 0.24);
        transition: background 0.15s ease, transform 0.12s ease;
      }
      .fab:hover { background: #1d4ed8; transform: translateY(-1px); }
      .panel {
        width: 356px;
        max-width: calc(100vw - 32px);
        max-height: min(76vh, 620px);
        display: none;
        flex-direction: column;
        background: #ffffff;
        color: #0f172a;
        border: 1px solid #cbd5e1;
        border-radius: 12px;
        box-shadow: 0 14px 36px rgba(15, 23, 42, 0.28);
        overflow: hidden;
        margin-bottom: 10px;
      }
      .panel.open { display: flex; }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 12px;
        background: #1e3a8a;
        color: #ffffff;
      }
      .title {
        font-size: 14px;
        font-weight: 700;
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .badge-safe {
        font-size: 10px;
        font-weight: 600;
        background: rgba(255, 255, 255, 0.18);
        padding: 2px 6px;
        border-radius: 999px;
      }
      .icon-btn {
        border: none;
        background: transparent;
        color: #ffffff;
        font-size: 16px;
        line-height: 1;
        cursor: pointer;
        padding: 2px 6px;
        border-radius: 6px;
      }
      .icon-btn:hover { background: rgba(255, 255, 255, 0.16); }
      .notice {
        padding: 6px 12px;
        background: #eff6ff;
        color: #1e40af;
        font-size: 11px;
        border-bottom: 1px solid #dbeafe;
      }
      .body {
        padding: 10px 12px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .section-label {
        font-size: 11px;
        font-weight: 700;
        color: #475569;
        margin-bottom: 4px;
      }
      .tpl-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .tpl-item {
        width: 100%;
        text-align: left;
        padding: 8px 10px;
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        background: #f8fafc;
        color: #0f172a;
        cursor: pointer;
        transition: border-color 0.12s ease, background 0.12s ease;
      }
      .tpl-item:hover {
        border-color: #3b82f6;
        background: #eff6ff;
      }
      .tpl-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        font-size: 13px;
        font-weight: 600;
      }
      .tpl-meta {
        margin-top: 3px;
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        font-size: 11px;
        color: #475569;
      }
      .pill {
        display: inline-block;
        padding: 1px 6px;
        border-radius: 999px;
        background: #e2e8f0;
        color: #334155;
        font-size: 10px;
      }
      .pill-custom { background: #fef3c7; color: #92400e; }
      .pill-filing { background: #dcfce7; color: #166534; }
      .status-box {
        display: none;
        padding: 8px 10px;
        border-radius: 8px;
        font-size: 12px;
        line-height: 1.5;
        border: 1px solid #cbd5e1;
        background: #f8fafc;
      }
      .status-box.show { display: block; }
      .status-ok { border-color: #86efac; background: #f0fdf4; color: #14532d; }
      .status-warn { border-color: #fcd34d; background: #fffbeb; color: #78350f; }
      .status-err { border-color: #fca5a5; background: #fef2f2; color: #7f1d1d; }
      .status-actions {
        margin-top: 6px;
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
      }
      .diag-box {
        display: none;
        flex-direction: column;
        gap: 6px;
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        padding: 8px;
        background: #f8fafc;
      }
      .diag-box.show { display: flex; }
      .diag-pre {
        margin: 0;
        max-height: 180px;
        overflow: auto;
        padding: 6px;
        background: #0f172a;
        color: #e2e8f0;
        border-radius: 6px;
        font-size: 11px;
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        white-space: pre-wrap;
        word-break: break-all;
      }
      .footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        padding: 8px 12px;
        border-top: 1px solid #e2e8f0;
        background: #f8fafc;
      }
      .btn-sm {
        padding: 5px 9px;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        background: #ffffff;
        color: #1e293b;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      .btn-sm:hover { background: #f1f5f9; border-color: #94a3b8; }
      .empty-hint {
        font-size: 12px;
        color: #64748b;
        padding: 4px 2px;
      }
    `;

    const wrapper = document.createElement('div');
    wrapper.innerHTML = `
      <div class="panel" id="panel" role="dialog" aria-label="簽辦範本面板">
        <div class="header">
          <div class="title">
            <span>✍ 簽辦範本</span>
            <span class="badge-safe">只填不送</span>
          </div>
          <button type="button" class="icon-btn" id="btn-close" title="收合面板">✕</button>
        </div>
        <div class="notice">
          點選範本將自動填入便簽擬辦、決行層級與已設定之檔號；絕不按儲存、傳送或簽章。
        </div>
        <div class="body">
          <div id="status-box" class="status-box"></div>
          <div>
            <div class="section-label" id="builtin-label">內建範本</div>
            <div class="tpl-list" id="builtin-list"></div>
          </div>
          <div>
            <div class="section-label" id="custom-label">自訂範本（與側邊欄同步）</div>
            <div class="tpl-list" id="custom-list"></div>
          </div>
          <div id="diag-box" class="diag-box">
            <div class="section-label" id="diag-summary">去敏元件診斷結果</div>
            <pre class="diag-pre" id="diag-pre"></pre>
            <div class="status-actions">
              <button type="button" class="btn-sm" id="btn-copy-diag">📋 複製去敏診斷清單</button>
              <button type="button" class="btn-sm" id="btn-close-diag">隱藏診斷</button>
            </div>
          </div>
        </div>
        <div class="footer">
          <button type="button" class="btn-sm" id="btn-diagnose">🔍 診斷</button>
          <button type="button" class="btn-sm" id="btn-refresh">↻ 重新載入</button>
        </div>
      </div>
      <button type="button" class="fab" id="nsps-edms-sign-fab" aria-expanded="false">✍ 簽辦範本</button>
    `;

    shadow.appendChild(style);
    shadow.appendChild(wrapper);

    const els = {
      panel: shadow.getElementById('panel'),
      fab: shadow.getElementById('nsps-edms-sign-fab'),
      btnClose: shadow.getElementById('btn-close'),
      statusBox: shadow.getElementById('status-box'),
      builtinLabel: shadow.getElementById('builtin-label'),
      builtinList: shadow.getElementById('builtin-list'),
      customLabel: shadow.getElementById('custom-label'),
      customList: shadow.getElementById('custom-list'),
      diagBox: shadow.getElementById('diag-box'),
      diagSummary: shadow.getElementById('diag-summary'),
      diagPre: shadow.getElementById('diag-pre'),
      btnCopyDiag: shadow.getElementById('btn-copy-diag'),
      btnCloseDiag: shadow.getElementById('btn-close-diag'),
      btnDiagnose: shadow.getElementById('btn-diagnose'),
      btnRefresh: shadow.getElementById('btn-refresh')
    };

    function setPanelOpen(nextOpen) {
      isPanelOpen = Boolean(nextOpen);
      els.panel.classList.toggle('open', isPanelOpen);
      els.fab.setAttribute('aria-expanded', String(isPanelOpen));
    }

    function showStatus(kind, lines, options = {}) {
      els.statusBox.className = `status-box show status-${kind}`;
      els.statusBox.textContent = '';

      for (const line of lines) {
        const div = document.createElement('div');
        div.textContent = line;
        els.statusBox.appendChild(div);
      }

      if (options.showCopyFallback && lastRenderedText) {
        const actions = document.createElement('div');
        actions.className = 'status-actions';
        const copyBtn = document.createElement('button');
        copyBtn.type = 'button';
        copyBtn.className = 'btn-sm';
        copyBtn.textContent = '📋 複製擬辦文字（手動貼上）';
        copyBtn.addEventListener('click', async () => {
          const ok = await copyToClipboard(lastRenderedText);
          copyBtn.textContent = ok ? '✅ 已複製擬辦文字' : '⚠ 複製失敗';
        });
        actions.appendChild(copyBtn);
        els.statusBox.appendChild(actions);
      }
    }

    async function handleSelectTemplate(tpl) {
      try {
        const mod = await loadTemplateModule();
        const ctxResp = await callMainWorld('GET_CONTEXT');
        const subject = ctxResp?.ok && ctxResp.subject ? ctxResp.subject : '';
        const rocDate = mod.formatRocDate(new Date());

        const rendered = mod.renderTemplateText(tpl.content, {
          主旨: subject,
          日期: rocDate
        });
        lastRenderedText = rendered;

        const fillResp = await callMainWorld('FILL_TEMPLATE', {
          templateName: tpl.name,
          content: rendered,
          decisionLevel: tpl.decisionLevel || '',
          filingCode: tpl.filingCode || ''
        });

        if (!fillResp?.ok) {
          showStatus(
            'err',
            [`⚠ 無法寫入編輯器：${fillResp?.error || '未知原因'}`, '可改用下方按鈕複製擬辦文字手動貼上。'],
            { showCopyFallback: true }
          );
          return;
        }

        const filled = Array.isArray(fillResp.filled) ? fillResp.filled : [];
        const missing = Array.isArray(fillResp.missing) ? fillResp.missing : [];
        const skipped = Array.isArray(fillResp.skipped) ? fillResp.skipped : [];

        const lines = [`已套用範本「${tpl.name}」（只填不送）`];
        if (filled.length > 0) {
          lines.push(`✔ 已填入：${filled.map((f) => f.field).join('、')}`);
        }
        if (missing.length > 0) {
          lines.push(`⚠ 未找到：${missing.join('、')}`);
        }
        if (skipped.length > 0) {
          lines.push(
            `ℹ 略過：${skipped.map((s) => `${s.field}（${s.reason}）`).join('、')}`
          );
        }

        const kind = missing.length > 0 ? 'warn' : 'ok';
        showStatus(kind, lines, { showCopyFallback: missing.length > 0 || filled.length === 0 });
      } catch (err) {
        showStatus(
          'err',
          [`⚠ 套用範本時發生例外：${err?.message || '未知錯誤'}`],
          { showCopyFallback: Boolean(lastRenderedText) }
        );
      }
    }

    function createTemplateButton(tpl) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tpl-item';

      const top = document.createElement('div');
      top.className = 'tpl-top';
      const nameSpan = document.createElement('span');
      nameSpan.textContent = tpl.name;
      top.appendChild(nameSpan);

      if (!tpl.builtin) {
        const badge = document.createElement('span');
        badge.className = 'pill pill-custom';
        badge.textContent = '自訂';
        top.appendChild(badge);
      }

      const meta = document.createElement('div');
      meta.className = 'tpl-meta';
      if (tpl.decisionLevel) {
        const decPill = document.createElement('span');
        decPill.className = 'pill';
        decPill.textContent = tpl.decisionLevel;
        meta.appendChild(decPill);
      }
      if (tpl.filingCode) {
        const filePill = document.createElement('span');
        filePill.className = 'pill pill-filing';
        filePill.textContent = `檔號：${tpl.filingCode}`;
        meta.appendChild(filePill);
      }

      btn.appendChild(top);
      btn.appendChild(meta);
      btn.addEventListener('click', () => handleSelectTemplate(tpl));
      return btn;
    }

    function renderTemplateLists() {
      const builtins = allTemplates.filter((t) => t.builtin);
      const customs = allTemplates.filter((t) => !t.builtin);

      els.builtinLabel.textContent = `內建範本（${builtins.length}）`;
      els.builtinList.textContent = '';
      for (const tpl of builtins) {
        els.builtinList.appendChild(createTemplateButton(tpl));
      }

      els.customLabel.textContent = `自訂範本（${customs.length}・與側邊欄同步）`;
      els.customList.textContent = '';
      if (customs.length === 0) {
        const empty = document.createElement('div');
        empty.className = 'empty-hint';
        empty.textContent = '尚無自訂範本，可於「校務快轉」簽辦範本分頁新增。';
        els.customList.appendChild(empty);
      } else {
        for (const tpl of customs) {
          els.customList.appendChild(createTemplateButton(tpl));
        }
      }
    }

    async function refreshTemplates(showToast = false) {
      try {
        await loadAllTemplates();
        renderTemplateLists();
        if (showToast) {
          showStatus('ok', [`已重新載入 ${allTemplates.length} 筆簽辦範本。`]);
        }
      } catch (err) {
        showStatus('err', [`無法讀取簽辦範本：${err?.message || '未知錯誤'}`]);
      }
    }

    els.fab.addEventListener('click', () => {
      setPanelOpen(!isPanelOpen);
      if (isPanelOpen && allTemplates.length === 0) {
        refreshTemplates(false);
      }
    });

    els.btnClose.addEventListener('click', () => setPanelOpen(false));
    els.btnRefresh.addEventListener('click', () => refreshTemplates(true));

    els.btnDiagnose.addEventListener('click', async () => {
      const resp = await callMainWorld('DIAGNOSE');
      if (!resp?.ok || !resp.diagnostics) {
        showStatus('err', [`診斷失敗：${resp?.error || '無法取得編輯器元件清單'}`]);
        return;
      }
      const d = resp.diagnostics;
      lastDiagnosticJson = JSON.stringify(d, null, 2);
      els.diagSummary.textContent = `去敏元件診斷（框架 ${d.frames?.length || 0}、Telerik ${d.telerikCount || 0}、表單欄 ${d.formFieldCount || 0}）`;
      els.diagPre.textContent = lastDiagnosticJson;
      els.diagBox.classList.add('show');
    });

    els.btnCopyDiag.addEventListener('click', async () => {
      const ok = await copyToClipboard(lastDiagnosticJson);
      els.btnCopyDiag.textContent = ok ? '✅ 已複製去敏診斷清單' : '⚠ 複製失敗';
      setTimeout(() => {
        els.btnCopyDiag.textContent = '📋 複製去敏診斷清單';
      }, 2000);
    });

    els.btnCloseDiag.addEventListener('click', () => {
      els.diagBox.classList.remove('show');
    });

    // 監聽 chrome.storage.local 變更，與 sidepanel 自訂範本即時同步
    if (chrome?.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        const key = tplModule?.STORAGE_KEY_CUSTOM_SIGN_TEMPLATES || 'nspsCustomSignTemplates';
        if (Object.prototype.hasOwnProperty.call(changes, key)) {
          refreshTemplates(false);
        }
      });
    }

    refreshTemplates(false);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountUi, { once: true });
  } else {
    mountUi();
  }
})();
