/**
 * 嘉義縣公文編輯器（EDMS /DocEditorHome）左下角簽辦範本浮動面板（ISOLATED World，只填不送）
 *
 * 概念與浮動面板架構參考開源專案 cagoooo/tw-school-gongwen-autofill 的 edms.js，
 * 與本專案 extension/lib/sign-templates.js 及 sidepanel 簽辦範本分頁共用 chrome.storage.local 資料。
 *
 * 功能亮點（v3.4.0）：
 *   1. 選範本後自動填入便簽擬辦內容（支援 Telerik / 原生 / FKEditor iframe）、決行層級、檔號分類與保存年限。
 *   2. 會辦單位快速勾選（處室清單可自訂存 chrome.storage.local），勾選後自動代入「敬會{單位}」文字，
 *      絕不自動操作系統會辦選單。
 *   3. 個人檔號對照表（範本 → 檔號分類／保存年限，存 chrome.storage.local），選範本自動帶入；
 *      找不到欄位時提示「未找到：XXX」並提供文字與檔號複製備援。
 *
 * 安全邊界（嚴格遵守）：
 *   1. 只填入欄位，絕不自動儲存、傳送、簽章或操作系統會辦選單。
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
  let healthModule = null;
  let allTemplates = [];
  let signUnits = [];
  let selectedUnits = new Set();
  let filingPresets = {};
  let lastRenderedText = '';
  let lastFilingFallback = '';
  let lastDiagnosticJson = '';
  let lastSelectedTemplate = null;
  let pendingFillPayload = null;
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

  async function loadHealthModule() {
    if (healthModule) return healthModule;
    healthModule = await import(chrome.runtime.getURL('lib/selector-health.js'));
    return healthModule;
  }

  /**
   * 從 chrome.storage.local 一次載入自訂範本、會辦處室清單與個人檔號對照表
   */
  async function loadAllState() {
    const mod = await loadTemplateModule();
    const kTpl = mod.STORAGE_KEY_CUSTOM_SIGN_TEMPLATES;
    const kUnits = mod.STORAGE_KEY_SIGN_UNITS;
    const kFiling = mod.STORAGE_KEY_FILING_PRESETS;

    const stored = await chrome.storage.local.get([kTpl, kUnits, kFiling]).catch(() => ({}));
    const customList = Array.isArray(stored?.[kTpl]) ? stored[kTpl] : [];
    allTemplates = mod.getTemplates(customList);
    signUnits = mod.normalizeSignUnits(stored?.[kUnits]);
    filingPresets = mod.normalizeFilingPresets(stored?.[kFiling]);

    // 清理已不在清單中的勾選單位
    const unitSet = new Set(signUnits);
    for (const u of Array.from(selectedUnits)) {
      if (!unitSet.has(u)) selectedUnits.delete(u);
    }
    return { allTemplates, signUnits, filingPresets };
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
        width: 376px;
        max-width: calc(100vw - 32px);
        max-height: min(82vh, 680px);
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
      .card-box {
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        padding: 8px 10px;
        background: #f8fafc;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .section-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
      }
      .section-label {
        font-size: 11px;
        font-weight: 700;
        color: #475569;
      }
      .link-btn {
        border: none;
        background: transparent;
        color: #2563eb;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        padding: 0;
      }
      .link-btn:hover { text-decoration: underline; }
      .unit-grid {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
      }
      .unit-chip {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 3px 7px;
        border: 1px solid #cbd5e1;
        border-radius: 999px;
        background: #ffffff;
        font-size: 11px;
        color: #1e293b;
        cursor: pointer;
        user-select: none;
      }
      .unit-chip.checked {
        border-color: #2563eb;
        background: #dbeafe;
        color: #1e3a8a;
        font-weight: 600;
      }
      .unit-chip input { margin: 0; }
      .sub-hint {
        font-size: 11px;
        color: #475569;
      }
      .form-row {
        display: flex;
        gap: 6px;
        align-items: center;
      }
      .input-sm, .select-sm {
        width: 100%;
        padding: 5px 7px;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        background: #ffffff;
        color: #0f172a;
        font-size: 12px;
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
      .pill-retention { background: #e0e7ff; color: #3730a3; }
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
      .preview-pre {
        margin: 0;
        max-height: 110px;
        overflow-y: auto;
        padding: 6px 8px;
        background: #ffffff;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        font-size: 11px;
        line-height: 1.5;
        color: #1e293b;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .confirm-box {
        padding: 8px 10px;
        border: 2px solid #f59e0b;
        border-radius: 8px;
        background: #fffbeb;
        color: #78350f;
        font-size: 12px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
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
        white-space: nowrap;
      }
      .btn-sm:hover { background: #f1f5f9; border-color: #94a3b8; }
      .btn-primary { background: #2563eb; border-color: #1d4ed8; color: #ffffff; }
      .btn-primary:hover { background: #1d4ed8; }
      .empty-hint {
        font-size: 12px;
        color: #64748b;
        padding: 4px 2px;
      }
      .hidden { display: none !important; }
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
          點選範本自動填入便簽擬辦、決行層級、檔號分類與保存年限；絕不按儲存、傳送、簽章，亦不操作系統會辦選單。
        </div>
        <div class="body">
          <div id="health-warn-box" class="status-box status-warn hidden">
            <div id="health-warn-text" style="font-weight:700;">⚠ 公文系統可能改版：部分關鍵選擇器未找到</div>
            <div class="status-actions">
              <button type="button" class="btn-sm" id="btn-copy-health-diag">📋 複製去敏診斷</button>
            </div>
          </div>
          <div id="status-box" class="status-box"></div>
          <div id="overwrite-confirm-box" class="confirm-box hidden">
            <div id="overwrite-confirm-msg" style="font-weight:700;">編輯區 #擬辦 已有內容，請選擇處理方式：</div>
            <div class="status-actions" style="margin-top:0;">
              <button type="button" class="btn-sm btn-primary" id="btn-mode-overwrite">覆蓋原內容</button>
              <button type="button" class="btn-sm" id="btn-mode-append">附加於後方</button>
              <button type="button" class="btn-sm" id="btn-mode-cancel">取消</button>
            </div>
          </div>

          <div class="card-box">
            <div class="section-row">
              <span class="section-label">🤝 會辦單位快速勾選（只代入「敬會{單位}」文字）</span>
              <button type="button" class="link-btn" id="btn-toggle-unit-cfg">⚙ 自訂處室</button>
            </div>
            <div class="unit-grid" id="unit-grid"></div>
            <div class="sub-hint" id="unit-preview">未勾選（套用會辦範本時保留 {單位} 佔位符）</div>
            <div id="tpl-preview-wrap" class="hidden" style="display:flex;flex-direction:column;gap:3px;margin-top:2px;">
              <span class="section-label" id="tpl-preview-label">📝 擬辦預覽（代入後）</span>
              <pre class="preview-pre" id="tpl-preview-text"></pre>
            </div>
            <div id="unit-cfg-box" class="hidden" style="display:flex;flex-direction:column;gap:6px;margin-top:4px;border-top:1px dashed #cbd5e1;padding-top:6px;">
              <input type="text" class="input-sm" id="input-units" placeholder="以頓號或逗號分隔，例：教務處、學務處、總務處、輔導室" />
              <div class="form-row">
                <button type="button" class="btn-sm btn-primary" id="btn-save-units">儲存處室清單</button>
                <button type="button" class="btn-sm" id="btn-reset-units">恢復預設</button>
              </div>
            </div>
          </div>

          <div class="card-box">
            <div class="section-row">
              <span class="section-label">🗂 個人檔號對照表（範本 → 檔號分類／保存年限）</span>
              <button type="button" class="link-btn" id="btn-toggle-filing-cfg">展開設定</button>
            </div>
            <div id="filing-cfg-box" class="hidden" style="display:flex;flex-direction:column;gap:6px;margin-top:2px;">
              <select class="select-sm" id="select-filing-tpl"></select>
              <div class="form-row">
                <input type="text" class="input-sm" id="input-filing-code" placeholder="檔號分類（例：030201）" />
                <input type="text" class="input-sm" id="input-retention-years" placeholder="保存年限（例：5年）" />
              </div>
              <div class="form-row">
                <button type="button" class="btn-sm btn-primary" id="btn-save-filing">儲存對照</button>
                <button type="button" class="btn-sm" id="btn-clear-filing">清除此範本對照</button>
              </div>
            </div>
          </div>

          <div>
            <div class="section-label" id="builtin-label" style="margin-bottom:4px;">內建範本</div>
            <div class="tpl-list" id="builtin-list"></div>
          </div>
          <div>
            <div class="section-label" id="custom-label" style="margin-bottom:4px;">自訂範本（與側邊欄同步）</div>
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
      healthWarnBox: shadow.getElementById('health-warn-box'),
      healthWarnText: shadow.getElementById('health-warn-text'),
      btnCopyHealthDiag: shadow.getElementById('btn-copy-health-diag'),
      overwriteConfirmBox: shadow.getElementById('overwrite-confirm-box'),
      overwriteConfirmMsg: shadow.getElementById('overwrite-confirm-msg'),
      btnModeOverwrite: shadow.getElementById('btn-mode-overwrite'),
      btnModeAppend: shadow.getElementById('btn-mode-append'),
      btnModeCancel: shadow.getElementById('btn-mode-cancel'),
      unitGrid: shadow.getElementById('unit-grid'),
      unitPreview: shadow.getElementById('unit-preview'),
      tplPreviewWrap: shadow.getElementById('tpl-preview-wrap'),
      tplPreviewLabel: shadow.getElementById('tpl-preview-label'),
      tplPreviewText: shadow.getElementById('tpl-preview-text'),
      btnToggleUnitCfg: shadow.getElementById('btn-toggle-unit-cfg'),
      unitCfgBox: shadow.getElementById('unit-cfg-box'),
      inputUnits: shadow.getElementById('input-units'),
      btnSaveUnits: shadow.getElementById('btn-save-units'),
      btnResetUnits: shadow.getElementById('btn-reset-units'),
      btnToggleFilingCfg: shadow.getElementById('btn-toggle-filing-cfg'),
      filingCfgBox: shadow.getElementById('filing-cfg-box'),
      selectFilingTpl: shadow.getElementById('select-filing-tpl'),
      inputFilingCode: shadow.getElementById('input-filing-code'),
      inputRetentionYears: shadow.getElementById('input-retention-years'),
      btnSaveFiling: shadow.getElementById('btn-save-filing'),
      btnClearFiling: shadow.getElementById('btn-clear-filing'),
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

      const needMemoCopy = Boolean(options.showCopyFallback && lastRenderedText);
      const needFilingCopy = Boolean(options.showFilingCopy && lastFilingFallback);
      if (needMemoCopy || needFilingCopy) {
        const actions = document.createElement('div');
        actions.className = 'status-actions';
        if (needMemoCopy) {
          const copyBtn = document.createElement('button');
          copyBtn.type = 'button';
          copyBtn.className = 'btn-sm';
          copyBtn.textContent = '📋 複製擬辦文字（手動貼上）';
          copyBtn.addEventListener('click', async () => {
            const ok = await copyToClipboard(lastRenderedText);
            copyBtn.textContent = ok ? '✅ 已複製擬辦文字' : '⚠ 複製失敗';
          });
          actions.appendChild(copyBtn);
        }
        if (needFilingCopy) {
          const copyFilingBtn = document.createElement('button');
          copyFilingBtn.type = 'button';
          copyFilingBtn.className = 'btn-sm';
          copyFilingBtn.textContent = `📋 複製檔號資訊（${lastFilingFallback}）`;
          copyFilingBtn.addEventListener('click', async () => {
            const ok = await copyToClipboard(lastFilingFallback);
            copyFilingBtn.textContent = ok ? '✅ 已複製檔號資訊' : '⚠ 複製失敗';
          });
          actions.appendChild(copyFilingBtn);
        }
        els.statusBox.appendChild(actions);
      }
    }

    /**
     * 從勾選 DOM 與內部 Set 同步讀取目前勾選的會辦處室（確保不漏掉任何勾選）
     */
    function getCheckedUnits() {
      const checkedInputs = Array.from(els.unitGrid.querySelectorAll('input[type="checkbox"]:checked'));
      const fromDom = checkedInputs.map((inp) => inp.dataset.unit || '').filter(Boolean);
      selectedUnits = new Set(fromDom);
      return fromDom;
    }

    /**
     * 依目前勾選處室與範本即時渲染擬辦預覽文字（供預覽與實際填入共用同一份渲染結果）
     */
    function renderTemplateWithUnits(mod, tpl, subject = '') {
      const checked = getCheckedUnits();
      const unitStr = mod.formatSelectedUnits(checked);
      const rocDate = mod.formatRocDate(new Date());
      const rendered = mod.renderTemplateText(tpl.content, {
        主旨: subject,
        日期: rocDate,
        單位: unitStr,
        會辦單位: unitStr
      });
      const needsUnitWarning = /\{(?:單位|會辦單位)\}/.test(tpl.content) && !unitStr;
      return { rendered, unitStr, needsUnitWarning };
    }

    function updateUnitPreview() {
      const checked = getCheckedUnits();
      const formatted = tplModule ? tplModule.formatSelectedUnits(checked) : checked.join('、');
      els.unitPreview.textContent = formatted
        ? `將代入文字：「敬會${formatted}」（不操作系統會辦選單）`
        : '未勾選（套用會辦範本時保留 {單位} 佔位符並提示）';

      // 若目前有選過範本（或預設會辦範本），即時刷新擬辦預覽文字
      if (tplModule && allTemplates.length > 0) {
        const previewTpl =
          lastSelectedTemplate ||
          (formatted ? allTemplates.find((t) => t.id === 'huiban') : null);
        if (previewTpl) {
          const { rendered } = renderTemplateWithUnits(tplModule, previewTpl, '');
          els.tplPreviewLabel.textContent = `📝 擬辦預覽（${previewTpl.name}）`;
          els.tplPreviewText.textContent = rendered;
          els.tplPreviewWrap.classList.remove('hidden');
        }
      }
    }

    function renderUnitChips() {
      els.unitGrid.textContent = '';
      for (const unit of signUnits) {
        const label = document.createElement('label');
        const checked = selectedUnits.has(unit);
        label.className = `unit-chip${checked ? ' checked' : ''}`;

        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = checked;
        cb.dataset.unit = unit;
        cb.addEventListener('change', () => {
          if (cb.checked) selectedUnits.add(unit);
          else selectedUnits.delete(unit);
          label.classList.toggle('checked', cb.checked);
          updateUnitPreview();
        });

        const span = document.createElement('span');
        span.textContent = unit;
        label.append(cb, span);
        els.unitGrid.appendChild(label);
      }
      els.inputUnits.value = signUnits.join('、');
      updateUnitPreview();
    }

    function syncFilingEditorInputs() {
      const tplId = els.selectFilingTpl.value;
      const tpl = allTemplates.find((t) => t.id === tplId);
      const resolved = tpl && tplModule ? tplModule.resolveTemplateFiling(tpl, filingPresets) : { filingCode: '', retentionYears: '' };
      els.inputFilingCode.value = resolved.filingCode;
      els.inputRetentionYears.value = resolved.retentionYears;
    }

    function renderFilingSelect() {
      const prev = els.selectFilingTpl.value;
      els.selectFilingTpl.textContent = '';
      for (const tpl of allTemplates) {
        const opt = document.createElement('option');
        opt.value = tpl.id;
        opt.textContent = tpl.builtin ? tpl.name : `${tpl.name}（自訂）`;
        els.selectFilingTpl.appendChild(opt);
      }
      if (prev && allTemplates.some((t) => t.id === prev)) {
        els.selectFilingTpl.value = prev;
      }
      syncFilingEditorInputs();
    }

    async function executeFillRequest(payload, tplName, needsUnitWarning) {
      els.overwriteConfirmBox.classList.add('hidden');
      const fillResp = await callMainWorld('FILL_TEMPLATE', payload);

      if (!fillResp?.ok) {
        showStatus(
          'err',
          [`⚠ 無法寫入編輯器：${fillResp?.error || '未知原因'}`, '可改用下方按鈕複製擬辦文字手動貼上。'],
          { showCopyFallback: true, showFilingCopy: Boolean(lastFilingFallback) }
        );
        return;
      }

      // 若 #擬辦 已有內容，先請使用者選擇覆蓋／附加／取消
      if (fillResp.needsConfirm) {
        pendingFillPayload = { payload, tplName, needsUnitWarning };
        els.overwriteConfirmMsg.textContent = `⚠ 編輯區 #${fillResp.targetId || '擬辦'} 已有內容（約 ${fillResp.existingLength || 0} 字），請選擇處理方式：`;
        els.overwriteConfirmBox.classList.remove('hidden');
        return;
      }

      const filled = Array.isArray(fillResp.filled) ? fillResp.filled : [];
      const missing = Array.isArray(fillResp.missing) ? fillResp.missing : [];
      const skipped = Array.isArray(fillResp.skipped) ? fillResp.skipped : [];

      const lines = [`已套用範本「${tplName}」（只填不送）`];
      if (needsUnitWarning) {
        lines.push('ℹ 未勾選會辦單位，已保留 {單位} 佔位符供手動補填。');
      }
      if (filled.length > 0) {
        lines.push(`✔ 已填入：${filled.map((f) => f.field).join('、')}`);
      }
      if (missing.length > 0) {
        lines.push(`⚠ 未找到：${missing.join('、')}`);
      }
      if (
        lastFilingFallback &&
        (missing.includes('檔號分類') || missing.includes('保存年限'))
      ) {
        lines.push(`📋 未自動填入之個人對照：${lastFilingFallback}（可點下方按鈕複製）`);
      }
      if (skipped.length > 0) {
        lines.push(
          `ℹ 略過：${skipped.map((s) => `${s.field}（${s.reason}）`).join('、')}`
        );
      }

      const kind = missing.length > 0 || needsUnitWarning ? 'warn' : 'ok';
      const showFilingCopy =
        Boolean(lastFilingFallback) &&
        (missing.includes('檔號分類') || missing.includes('保存年限'));
      showStatus(kind, lines, {
        showCopyFallback: missing.length > 0 || filled.length === 0,
        showFilingCopy
      });
    }

    async function handleSelectTemplate(tpl) {
      try {
        lastSelectedTemplate = tpl;
        const mod = await loadTemplateModule();
        const ctxResp = await callMainWorld('GET_CONTEXT');
        const subject = ctxResp?.ok && ctxResp.subject ? ctxResp.subject : '';
        const { rendered, needsUnitWarning } = renderTemplateWithUnits(mod, tpl, subject);
        lastRenderedText = rendered;

        els.tplPreviewLabel.textContent = `📝 擬辦預覽（${tpl.name}）`;
        els.tplPreviewText.textContent = rendered;
        els.tplPreviewWrap.classList.remove('hidden');

        const filingInfo = mod.resolveTemplateFiling(tpl, filingPresets);
        const filingParts = [];
        if (filingInfo.filingCode) filingParts.push(`檔號：${filingInfo.filingCode}`);
        if (filingInfo.retentionYears) filingParts.push(`保存年限：${filingInfo.retentionYears}`);
        lastFilingFallback = filingParts.join('／');

        await executeFillRequest(
          {
            templateName: tpl.name,
            content: rendered,
            decisionLevel: tpl.decisionLevel || '',
            filingCode: filingInfo.filingCode,
            retentionYears: filingInfo.retentionYears,
            writeMode: 'ask'
          },
          tpl.name,
          needsUnitWarning
        );
      } catch (err) {
        showStatus(
          'err',
          [`⚠ 套用範本時發生例外：${err?.message || '未知錯誤'}`],
          { showCopyFallback: Boolean(lastRenderedText), showFilingCopy: Boolean(lastFilingFallback) }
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
      const resolved = tplModule ? tplModule.resolveTemplateFiling(tpl, filingPresets) : { filingCode: tpl.filingCode, retentionYears: '' };
      if (resolved.filingCode) {
        const filePill = document.createElement('span');
        filePill.className = 'pill pill-filing';
        filePill.textContent = `檔號：${resolved.filingCode}`;
        meta.appendChild(filePill);
      }
      if (resolved.retentionYears) {
        const retPill = document.createElement('span');
        retPill.className = 'pill pill-retention';
        retPill.textContent = `保存：${resolved.retentionYears}`;
        meta.appendChild(retPill);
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
        await loadAllState();
        renderUnitChips();
        renderFilingSelect();
        renderTemplateLists();
        if (showToast) {
          showStatus('ok', [`已重新載入 ${allTemplates.length} 筆簽辦範本、處室清單與個人檔號對照表。`]);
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

    let lastHealthSig = '';

    async function runEditorSelectorHealthCheck() {
      if (!document.body || document.body.children.length === 0) return;
      try {
        let hMod = null;
        try {
          hMod = await loadHealthModule();
        } catch (impErr) {
          console.warn('[校務快轉] edms-health-check fallback mode:', impErr?.message || 'import failed');
        }

        // 純唯讀 DOM 檢查：絕不點擊、不送出、不改動頁面內容
        const hasMemoDiv = Boolean(
          document.getElementById('擬辦') || document.querySelector('div.Content_F16pt_T2[id*="擬辦"]')
        );
        const hasSubjectDiv = Boolean(document.getElementById('主旨'));
        const hasSignFab = Boolean(els.fab);
        const checks = [
          { key: 'memoDiv', label: 'div#擬辦', ok: hasMemoDiv, critical: true },
          { key: 'subjectDiv', label: 'div#主旨', ok: hasSubjectDiv, critical: false },
          { key: 'signPanelFab', label: '簽辦面板按鈕', ok: hasSignFab, critical: true }
        ];

        const nowTs = Date.now();
        const report = hMod
          ? hMod.evaluateSelectorHealth({
              pageType: 'edmsEditor',
              pathname,
              checks,
              checkedAt: nowTs
            })
          : {
              pageType: 'edmsEditor',
              pageLabel: '公文編輯器（DocEditorHome）',
              pathname: pathname.split(/[?#]/)[0],
              checkedAt: nowTs,
              level: checks.some((c) => !c.ok && c.critical)
                ? 'red'
                : checks.some((c) => !c.ok)
                  ? 'yellow'
                  : 'green',
              summary: checks.some((c) => !c.ok && c.critical)
                ? '主要功能失效'
                : checks.some((c) => !c.ok)
                  ? '部分失效'
                  : '正常',
              needsAttention: checks.some((c) => !c.ok),
              warningMessage: checks.some((c) => !c.ok)
                ? '公文系統可能改版，部分選擇器未找到，請複製去敏診斷回報維修。'
                : '',
              passed: checks.filter((c) => c.ok).map(({ key, label }) => ({ key, label })),
              failed: checks.filter((c) => !c.ok).map(({ key, label, critical }) => ({ key, label, critical }))
            };

        const sig = `${report.pathname}|${report.level}|${report.passed.map((p) => p.key).join(',')}|${report.failed.map((f) => f.key).join(',')}`;
        if (sig !== lastHealthSig) {
          const key = hMod?.STORAGE_KEY_SELECTOR_HEALTH || 'nspsSelectorHealth';
          const stored = await chrome.storage.local.get(key);
          const prev = stored?.[key] && typeof stored[key] === 'object' ? stored[key] : {};
          const nextStore = hMod ? hMod.mergeHealthReport(prev, report) : { ...prev, edmsEditor: report };
          await chrome.storage.local.set({ [key]: nextStore });
          lastHealthSig = sig;
          console.info('[校務快轉] edms-health-check saved:', report.pathname, {
            level: report.level,
            passed: report.passed.length,
            failed: report.failed.length
          });
        }

        if (report.needsAttention) {
          const failedNames = report.failed.map((f) => f.label).join('、');
          els.healthWarnText.textContent = `⚠ 公文系統可能改版（未找到：${failedNames}）`;
          els.healthWarnBox.classList.remove('hidden');
          els.healthWarnBox.classList.add('show');
        } else {
          els.healthWarnBox.classList.add('hidden');
          els.healthWarnBox.classList.remove('show');
        }
      } catch (err) {
        console.warn('[校務快轉] edms-health-check error:', err?.message || 'unknown');
      }
    }

    els.btnCopyHealthDiag.addEventListener('click', async () => {
      try {
        const hMod = await loadHealthModule();
        const stored = await chrome.storage.local.get(hMod.STORAGE_KEY_SELECTOR_HEALTH).catch(() => ({}));
        const healthDiag = hMod.buildSanitizedHealthDiagnostic(stored?.[hMod.STORAGE_KEY_SELECTOR_HEALTH]);
        const domResp = await callMainWorld('DIAGNOSE');
        const combined = {
          selectorHealth: healthDiag,
          editorDiagnostics: domResp?.ok ? domResp.diagnostics : null
        };
        const ok = await copyToClipboard(JSON.stringify(combined, null, 2));
        els.btnCopyHealthDiag.textContent = ok ? '✅ 已複製去敏診斷' : '⚠ 複製失敗';
        setTimeout(() => {
          els.btnCopyHealthDiag.textContent = '📋 複製去敏診斷';
        }, 2000);
      } catch {
        els.btnCopyHealthDiag.textContent = '⚠ 複製失敗';
      }
    });

    els.btnClose.addEventListener('click', () => setPanelOpen(false));
    els.btnRefresh.addEventListener('click', () => {
      refreshTemplates(true);
      runEditorSelectorHealthCheck();
    });

    els.btnModeOverwrite.addEventListener('click', async () => {
      if (!pendingFillPayload) return;
      const { payload, tplName, needsUnitWarning } = pendingFillPayload;
      pendingFillPayload = null;
      await executeFillRequest({ ...payload, writeMode: 'overwrite' }, tplName, needsUnitWarning);
    });

    els.btnModeAppend.addEventListener('click', async () => {
      if (!pendingFillPayload) return;
      const { payload, tplName, needsUnitWarning } = pendingFillPayload;
      pendingFillPayload = null;
      await executeFillRequest({ ...payload, writeMode: 'append' }, tplName, needsUnitWarning);
    });

    els.btnModeCancel.addEventListener('click', () => {
      pendingFillPayload = null;
      els.overwriteConfirmBox.classList.add('hidden');
      showStatus('warn', ['已取消寫入，保留 #擬辦 原有內容。'], {
        showCopyFallback: Boolean(lastRenderedText)
      });
    });

    els.btnToggleUnitCfg.addEventListener('click', () => {
      const hidden = els.unitCfgBox.classList.toggle('hidden');
      els.btnToggleUnitCfg.textContent = hidden ? '⚙ 自訂處室' : '收合處室設定';
    });

    els.btnSaveUnits.addEventListener('click', async () => {
      const mod = await loadTemplateModule();
      const rawList = String(els.inputUnits.value || '')
        .split(/[、,，\n]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const nextUnits = mod.normalizeSignUnits(rawList);
      await chrome.storage.local.set({ [mod.STORAGE_KEY_SIGN_UNITS]: nextUnits });
      signUnits = nextUnits;
      renderUnitChips();
      els.unitCfgBox.classList.add('hidden');
      els.btnToggleUnitCfg.textContent = '⚙ 自訂處室';
      showStatus('ok', [`已儲存 ${nextUnits.length} 個會辦處室至本機。`]);
    });

    els.btnResetUnits.addEventListener('click', async () => {
      const mod = await loadTemplateModule();
      const defaults = [...mod.DEFAULT_SIGN_UNITS];
      await chrome.storage.local.set({ [mod.STORAGE_KEY_SIGN_UNITS]: defaults });
      signUnits = defaults;
      renderUnitChips();
      showStatus('ok', ['已恢復預設處室清單。']);
    });

    els.btnToggleFilingCfg.addEventListener('click', () => {
      const hidden = els.filingCfgBox.classList.toggle('hidden');
      els.btnToggleFilingCfg.textContent = hidden ? '展開設定' : '收合設定';
    });

    els.selectFilingTpl.addEventListener('change', syncFilingEditorInputs);

    els.btnSaveFiling.addEventListener('click', async () => {
      const mod = await loadTemplateModule();
      const tplId = els.selectFilingTpl.value;
      const nextPresets = mod.upsertFilingPreset(filingPresets, tplId, {
        filingCode: els.inputFilingCode.value,
        retentionYears: els.inputRetentionYears.value
      });
      await chrome.storage.local.set({ [mod.STORAGE_KEY_FILING_PRESETS]: nextPresets });
      filingPresets = nextPresets;
      renderTemplateLists();
      showStatus('ok', ['已儲存個人檔號對照表（套用範本時自動帶入）。']);
    });

    els.btnClearFiling.addEventListener('click', async () => {
      const mod = await loadTemplateModule();
      const tplId = els.selectFilingTpl.value;
      const nextPresets = mod.upsertFilingPreset(filingPresets, tplId, {
        filingCode: '',
        retentionYears: ''
      });
      await chrome.storage.local.set({ [mod.STORAGE_KEY_FILING_PRESETS]: nextPresets });
      filingPresets = nextPresets;
      syncFilingEditorInputs();
      renderTemplateLists();
      showStatus('ok', ['已清除此範本之個人檔號對照。']);
    });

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

    // 監聽 chrome.storage.local 變更，與 sidepanel 及其他分頁即時同步
    if (chrome?.storage?.onChanged) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'local') return;
        const watchKeys = [
          tplModule?.STORAGE_KEY_CUSTOM_SIGN_TEMPLATES || 'nspsCustomSignTemplates',
          tplModule?.STORAGE_KEY_SIGN_UNITS || 'nspsSignUnits',
          tplModule?.STORAGE_KEY_FILING_PRESETS || 'nspsSignFilingPresets'
        ];
        if (watchKeys.some((k) => Object.prototype.hasOwnProperty.call(changes, k))) {
          refreshTemplates(false);
        }
      });
    }

    refreshTemplates(false);
    setTimeout(runEditorSelectorHealthCheck, 350);
    setTimeout(runEditorSelectorHealthCheck, 1500);
    window.addEventListener('hashchange', () => setTimeout(runEditorSelectorHealthCheck, 250));
    window.addEventListener('popstate', () => setTimeout(runEditorSelectorHealthCheck, 250));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        setTimeout(runEditorSelectorHealthCheck, 250);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountUi, { once: true });
  } else {
    mountUi();
  }
})();
