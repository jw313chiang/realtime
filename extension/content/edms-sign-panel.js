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
  let recModule = null;
  let healthModule = null;
  let opinionCacheModule = null;
  let allTemplates = [];
  let directorOpinions = [];
  let customDirectorOpinions = [];
  let activeDirectorGroup = 'all';
  let signRole = 'section_chief';
  let builtinOverrides = {};
  let keywordRules = [];
  let currentRecommendation = null;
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

  async function loadRecommenderModule() {
    if (recModule) return recModule;
    recModule = await import(chrome.runtime.getURL('lib/sign-recommender.js'));
    return recModule;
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
    const rMod = await loadRecommenderModule();
    const kTpl = mod.STORAGE_KEY_CUSTOM_SIGN_TEMPLATES;
    const kDirTpl = mod.STORAGE_KEY_DIRECTOR_TEMPLATES;
    const kUnits = mod.STORAGE_KEY_SIGN_UNITS;
    const kFiling = mod.STORAGE_KEY_FILING_PRESETS;
    const kRole = mod.STORAGE_KEY_SIGN_ROLE;
    const kOverrides = mod.STORAGE_KEY_BUILTIN_OVERRIDES;
    const kRules = rMod.STORAGE_KEY_SIGN_RULES;

    const stored = await chrome.storage.local.get([kTpl, kDirTpl, kUnits, kFiling, kRole, kOverrides, kRules]).catch(() => ({}));
    const customList = Array.isArray(stored?.[kTpl]) ? stored[kTpl] : [];
    customDirectorOpinions = Array.isArray(stored?.[kDirTpl]) ? stored[kDirTpl] : [];
    directorOpinions = mod.getDirectorOpinions ? mod.getDirectorOpinions(customDirectorOpinions) : [];
    signRole = typeof stored?.[kRole] === 'string' ? stored[kRole] : 'section_chief';
    builtinOverrides = mod.normalizeBuiltinOverrides(stored?.[kOverrides]);
    allTemplates = mod.getTemplatesForRole(signRole, customList, builtinOverrides);
    signUnits = mod.normalizeSignUnits(stored?.[kUnits]);
    filingPresets = mod.normalizeFilingPresets(stored?.[kFiling]);
    keywordRules = rMod.normalizeKeywordRules(stored?.[kRules]);

    // 清理已不在清單中的勾選單位
    const unitSet = new Set(signUnits);
    for (const u of Array.from(selectedUnits)) {
      if (!unitSet.has(u)) selectedUnits.delete(u);
    }
    return { allTemplates, signUnits, filingPresets, keywordRules };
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
        --green: #157353;
        --green-hover: #105b41;
        --green-lip: 0 2px 6px rgba(21, 115, 83, 0.2);
        --teal: #146c7e;
        --teal-hover: #0e5361;
        --teal-lip: 0 2px 6px rgba(20, 108, 126, 0.2);
        --save-lip: none;
        --danger: #b83232;
        --danger-soft: #fbeaea;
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
        --shadow-sm: 0 1px 2px rgba(24, 30, 38, 0.06);
        --shadow-md: 0 6px 18px rgba(24, 30, 38, 0.09), 0 1px 3px rgba(24, 30, 38, 0.06);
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
        --green: #0d8258;
        --green-hover: #096846;
        --green-lip: 0 2px 7px rgba(13, 130, 88, 0.22);
        --teal: #0b7a8c;
        --teal-hover: #08606e;
        --teal-lip: 0 2px 7px rgba(11, 122, 140, 0.22);
        --save-lip: none;
        --danger: #c63636;
        --danger-soft: #feecec;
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
        --shadow-sm: 0 1px 3px rgba(15, 23, 42, 0.06);
        --shadow-md: 0 8px 24px rgba(15, 23, 42, 0.09), 0 2px 6px rgba(15, 23, 42, 0.05);
        --shadow-modal: 0 20px 44px rgba(15, 23, 42, 0.2);
        --transition: 160ms cubic-bezier(0.2, 0.8, 0.2, 1);
        --press: scale(0.96);
      }
      * { box-sizing: border-box; }
      svg { display: inline-block; vertical-align: middle; flex-shrink: 0; }
      .fab {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        height: 38px;
        padding: 0 16px;
        border: 0;
        border-radius: var(--radius-sm);
        background: var(--primary);
        color: #ffffff;
        font-size: 13px;
        font-weight: 700;
        cursor: pointer;
        box-shadow: var(--primary-lip), var(--shadow-md);
        transition: all var(--transition);
      }
      .fab:hover { background: var(--primary-hover); }
      .fab:active { transform: var(--press); }
      .panel {
        width: 376px;
        max-width: calc(100vw - 32px);
        max-height: min(82vh, 680px);
        display: none;
        flex-direction: column;
        background: var(--surface);
        color: var(--text);
        border: 1px solid var(--border);
        border-radius: var(--radius-lg);
        box-shadow: var(--shadow-modal);
        overflow: hidden;
        margin-bottom: 10px;
      }
      .panel.open { display: flex; }
      .header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 10px 14px;
        background: var(--surface-muted);
        border-bottom: 1px solid var(--border);
        color: var(--text);
      }
      .title {
        font-size: 13.5px;
        font-weight: 700;
        display: flex;
        align-items: center;
        gap: 7px;
      }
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
      .header-actions {
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .theme-mini-btn {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        height: 24px;
        padding: 0 7px;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--surface);
        color: var(--text-muted);
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        transition: all var(--transition);
      }
      .theme-mini-btn:hover { background: var(--surface-hover); color: var(--text); border-color: var(--border-strong); }
      .icon-btn {
        width: 26px;
        height: 26px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border: 1px solid transparent;
        background: transparent;
        color: var(--text-muted);
        font-size: 14px;
        line-height: 1;
        cursor: pointer;
        border-radius: var(--radius-sm);
        transition: all var(--transition);
      }
      .icon-btn:hover { background: var(--surface-hover); color: var(--text); }
      .notice {
        padding: 6px 14px;
        background: var(--primary-soft);
        color: var(--primary);
        font-size: 11px;
        font-weight: 500;
        border-bottom: 1px solid var(--border);
      }
      .body {
        padding: 12px 14px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .card-box {
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        padding: 9px 10px;
        background: var(--surface-muted);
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
        font-size: 11.5px;
        font-weight: 700;
        color: var(--text-muted);
      }
      .link-btn {
        border: none;
        background: transparent;
        color: var(--primary);
        font-size: 11.5px;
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
        padding: 3px 9px;
        border: 1px solid var(--border);
        border-radius: 999px;
        background: var(--surface);
        font-size: 11.5px;
        font-weight: 600;
        color: var(--text);
        cursor: pointer;
        user-select: none;
        transition: all var(--transition);
      }
      .unit-chip:hover { border-color: var(--border-strong); background: var(--surface-hover); }
      .unit-chip.checked {
        border-color: var(--teal);
        background: var(--teal);
        color: #ffffff;
      }
      .unit-chip input { margin: 0; accent-color: #ffffff; }
      .sub-hint {
        font-size: 11px;
        color: var(--text-muted);
      }
      .form-row {
        display: flex;
        gap: 6px;
        align-items: center;
      }
      .input-sm, .select-sm {
        width: 100%;
        height: 29px;
        padding: 0 8px;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--surface);
        color: var(--text);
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
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--surface);
        color: var(--text);
        cursor: pointer;
        transition: border-color var(--transition), background var(--transition);
      }
      .tpl-item:hover {
        border-color: var(--primary);
        background: var(--primary-soft);
      }
      .tpl-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        font-size: 12.5px;
        font-weight: 700;
      }
      .tpl-meta {
        margin-top: 3px;
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        font-size: 11px;
        color: var(--text-muted);
      }
      .pill {
        display: inline-block;
        padding: 1px 6px;
        border-radius: 999px;
        background: var(--surface-muted);
        border: 1px solid var(--border);
        color: var(--text-muted);
        font-size: 10px;
        font-weight: 600;
      }
      .pill-custom { background: var(--warn-bg); border-color: var(--warn-border); color: var(--warn-text); }
      .pill-filing { background: var(--safe-bg); border-color: var(--safe-border); color: var(--safe-text); }
      .pill-retention { background: var(--primary-soft); border-color: var(--border); color: var(--primary); }
      .status-box {
        display: none;
        padding: 8px 10px;
        border-radius: var(--radius-sm);
        font-size: 12px;
        line-height: 1.5;
        border: 1px solid var(--border);
        background: var(--surface-muted);
      }
      .status-box.show { display: block; }
      .status-ok { border-color: var(--safe-border); background: var(--safe-bg); color: var(--safe-text); }
      .status-warn { border-color: var(--warn-border); background: var(--warn-bg); color: var(--warn-text); }
      .status-err { border-color: #f3b5b5; background: var(--danger-soft); color: var(--danger); }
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
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        padding: 8px;
        background: var(--surface-muted);
      }
      .diag-box.show { display: flex; }
      .preview-pre {
        margin: 0;
        max-height: 110px;
        overflow-y: auto;
        padding: 6px 8px;
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: var(--radius-xs);
        font-size: 11px;
        line-height: 1.5;
        color: var(--text);
        white-space: pre-wrap;
        word-break: break-word;
      }
      .confirm-box {
        padding: 9px 10px;
        border: 1.5px solid var(--warn-border);
        border-radius: var(--radius-md);
        background: var(--warn-bg);
        color: var(--warn-text);
        font-size: 12px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .rec-box {
        padding: 9px 11px;
        border: 1px solid var(--primary);
        border-radius: var(--radius-md);
        background: var(--primary-soft);
        color: var(--primary);
        font-size: 12px;
        display: flex;
        flex-direction: column;
        gap: 5px;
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
        padding: 9px 14px;
        border-top: 1px solid var(--border);
        background: var(--surface-muted);
      }
      .btn-sm {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        height: 29px;
        padding: 0 11px;
        border: 1px solid var(--border);
        border-radius: var(--radius-sm);
        background: var(--surface);
        color: var(--text);
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
        white-space: nowrap;
        box-shadow: var(--save-lip);
        transition: all var(--transition);
      }
      .btn-sm:hover { background: var(--surface-hover); border-color: var(--border-strong); }
      .btn-sm:active { transform: var(--press); box-shadow: none; }
      .btn-primary { background: var(--primary); border-color: var(--primary); color: #ffffff; box-shadow: var(--primary-lip); }
      .btn-primary:hover { background: var(--primary-hover); border-color: var(--primary-hover); }
      .btn-green { background: var(--green); border-color: var(--green); color: #ffffff; box-shadow: var(--green-lip); }
      .btn-green:hover { background: var(--green-hover); border-color: var(--green-hover); }
      .empty-hint {
        font-size: 12px;
        color: var(--text-muted);
        padding: 4px 2px;
      }
      .step-guide-box {
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        padding: 8px 10px;
        background: var(--surface-muted);
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .step-track {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 3px;
      }
      .step-chip {
        border: 1px solid var(--border);
        border-radius: 999px;
        background: var(--surface);
        color: var(--text-muted);
        font-size: 10.5px;
        font-weight: 600;
        padding: 2px 7px;
        cursor: pointer;
        transition: all var(--transition);
      }
      .step-chip:hover { border-color: var(--border-strong); color: var(--text); }
      .step-chip.done {
        background: var(--safe-bg);
        border-color: var(--safe-border);
        color: var(--safe-text);
      }
      .step-chip.active {
        background: var(--primary);
        border-color: var(--primary);
        color: #ffffff;
      }
      .step-arrow {
        font-size: 10px;
        color: var(--border-strong);
        user-select: none;
      }
      .step-hint {
        font-size: 11px;
        line-height: 1.45;
        color: var(--text);
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: var(--radius-xs);
        padding: 5px 8px;
      }
      .scenario-tabs {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        margin-bottom: 6px;
      }
      .scenario-tab {
        border: 1px solid var(--border);
        border-radius: 999px;
        background: var(--surface);
        color: var(--text-muted);
        font-size: 11px;
        font-weight: 600;
        padding: 3px 9px;
        cursor: pointer;
        transition: all var(--transition);
      }
      .scenario-tab:hover { background: var(--surface-hover); color: var(--text); }
      .scenario-tab.active {
        background: var(--primary);
        border-color: var(--primary);
        color: #ffffff;
      }
      .exception-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-top: 2px;
      }
      .exception-item {
        background: var(--surface);
        border: 1px solid var(--border);
        border-radius: var(--radius-xs);
        padding: 6px 8px;
        font-size: 11.5px;
        line-height: 1.45;
      }
      .exception-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        font-weight: 700;
        color: var(--text);
        margin-bottom: 2px;
      }
      .exception-path {
        font-size: 10.5px;
        font-weight: 600;
        color: var(--primary);
        background: var(--primary-soft);
        padding: 1px 6px;
        border-radius: 999px;
      }
      .hidden { display: none !important; }
    `;

    const wrapper = document.createElement('div');
    wrapper.innerHTML = `
      <div class="panel" id="panel" role="dialog" aria-label="簽辦範本面板">
        <div class="header">
          <div class="title">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
            <span>簽辦範本</span>
            <span class="badge-safe">
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
              只填不送
            </span>
          </div>
          <div class="header-actions">
            <button type="button" class="theme-mini-btn" id="btn-theme-toggle" title="切換風格：溫潤公務極簡風 ↔ 現代教育清新風（跨頁同步）">溫潤公務</button>
            <button type="button" class="icon-btn" id="btn-close" title="收合面板">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
            </button>
          </div>
        </div>
        <div class="notice">
          點選範本自動填入便簽擬辦、決行層級、檔號分類與保存年限；絕不按儲存、傳送、簽章，亦不操作系統會辦選單。
        </div>
        <div class="body">
          <div id="step-guide-box" class="step-guide-box" aria-label="嘉義縣官方簽辦步驟引導">
            <div class="section-row">
              <span class="section-label">📍 官方流程引導（只提示、不代按，PIN 永遠手動）</span>
              <span class="sub-hint" id="step-next-badge">目前：繕打</span>
            </div>
            <div class="step-track" id="step-track"></div>
            <div class="step-hint" id="step-hint-text"></div>
          </div>
          <div id="health-warn-box" class="status-box status-warn hidden">
            <div id="health-warn-text" style="font-weight:700;">⚠ 公文系統可能改版：部分關鍵選擇器未找到</div>
            <div class="status-actions">
              <button type="button" class="btn-sm" id="btn-copy-health-diag">📋 複製去敏診斷</button>
            </div>
          </div>
          <div id="status-box" class="status-box"></div>
          <div id="rec-box" class="rec-box hidden">
            <div style="font-weight:700;" id="rec-title">✨ 智慧推薦範本</div>
            <div class="sub-hint" id="rec-reason" style="color:#1e40af;"></div>
            <div class="status-actions" style="margin-top:2px;">
              <button type="button" class="btn-sm btn-primary" id="btn-apply-rec">✨ 一鍵套用推薦</button>
            </div>
          </div>
          <div id="overwrite-confirm-box" class="confirm-box hidden">
            <div id="overwrite-confirm-msg" style="font-weight:700;">編輯區 #擬辦 已有內容，請選擇處理方式：</div>
            <div class="status-actions" style="margin-top:0;">
              <button type="button" class="btn-sm btn-primary" id="btn-mode-overwrite">覆蓋原內容</button>
              <button type="button" class="btn-sm" id="btn-mode-append">附加於後方</button>
              <button type="button" class="btn-sm" id="btn-mode-cancel">取消</button>
            </div>
          </div>

          <div class="card-box">
            <div class="form-row">
              <span class="section-label" style="white-space:nowrap;">👤 職務：</span>
              <select class="select-sm" id="select-edms-role" title="依職務彈性切換簽辦用語與決行層級"></select>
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
              <span class="section-label">🗂 個人檔號與決行層級設定（各範本彈性調整）</span>
              <button type="button" class="link-btn" id="btn-toggle-filing-cfg">展開設定</button>
            </div>
            <div id="filing-cfg-box" class="hidden" style="display:flex;flex-direction:column;gap:6px;margin-top:2px;">
              <select class="select-sm" id="select-filing-tpl"></select>
              <input type="text" class="input-sm" id="input-edms-decision" list="edms-decision-list" placeholder="個人決行層級（可點選或自由輸入，例：一層決行（校長））" />
              <datalist id="edms-decision-list">
                <option value="一層決行（校長）"></option>
                <option value="二層決行（主任）"></option>
                <option value="三層決行（組長）"></option>
                <option value="依分層負責表核定"></option>
              </datalist>
              <select class="select-sm" id="select-filing-ref" title="參考一般學校常見單位與檔號，點選後自動帶入下方欄位，仍可自由修改">
                <option value="">🏫 學校一般公文單位／檔號參考（點選帶入，可自改）…</option>
              </select>
              <div class="form-row">
                <input type="text" class="input-sm" id="input-filing-code" placeholder="檔號分類（例：030201，可自訂）" />
                <input type="text" class="input-sm" id="input-retention-years" list="edms-retention-list" placeholder="保存年限（例：5年）" />
                <datalist id="edms-retention-list">
                  <option value="1年"></option>
                  <option value="3年"></option>
                  <option value="5年"></option>
                  <option value="10年"></option>
                  <option value="永久"></option>
                </datalist>
              </div>
              <div class="sub-hint">※ 單位檔號僅供一般學校參考，實際分類號與決行層級請依貴校規定自由調整。</div>
              <div class="form-row">
                <button type="button" class="btn-sm btn-primary" id="btn-save-filing">儲存對照</button>
                <button type="button" class="btn-sm" id="btn-clear-filing">清除此範本對照</button>
              </div>
            </div>
          </div>

          <div>
            <div class="section-row" style="margin-bottom:4px;">
              <span class="section-label" id="builtin-label">情境與內建範本</span>
              <span class="sub-hint" id="scenario-desc">四情境分組＋主任會辦／核稿</span>
            </div>
            <div class="scenario-tabs" id="scenario-tabs" role="tablist" aria-label="公文情境與主任分組"></div>
            <div id="director-section" class="card-box hidden" style="margin-bottom:6px;">
              <div class="section-row">
                <span class="section-label">🏛 主任會辦／核稿意見（只填不送）</span>
                <button type="button" class="link-btn" id="btn-toggle-add-director">＋ 新增自訂意見</button>
              </div>
              <div class="scenario-tabs" id="director-group-tabs" role="tablist" aria-label="主任意見分組" style="margin-top:4px;"></div>
              <div id="director-add-form" class="hidden" style="margin-top:6px;display:flex;flex-direction:column;gap:5px;">
                <div class="form-row">
                  <input type="text" id="input-dir-name" class="input-sm" placeholder="意見標題（如：請補強佐證）" />
                  <select id="select-dir-group" class="input-sm" style="max-width:92px;">
                    <option value="countersign">會辦</option>
                    <option value="review">核稿</option>
                  </select>
                </div>
                <input type="text" id="input-dir-content" class="input-sm" placeholder="填入內容（如：請補強經費佐證資料後再陳核。）" />
                <div class="form-row">
                  <button type="button" class="btn-sm btn-primary" id="btn-save-director">儲存主任意見</button>
                  <button type="button" class="btn-sm" id="btn-cancel-director">取消</button>
                </div>
              </div>
              <div class="tpl-list" id="director-list" style="margin-top:6px;"></div>
            </div>
            <div class="tpl-list" id="builtin-list"></div>
          </div>
          <div>
            <div class="section-label" id="custom-label" style="margin-bottom:4px;">自訂範本（與側邊欄同步）</div>
            <div class="tpl-list" id="custom-list"></div>
          </div>

          <div class="card-box" id="exception-card">
            <div class="section-row">
              <span class="section-label">🧭 例外處理引導卡（取回／取消決行／檔號／退件／查詢）</span>
              <button type="button" class="link-btn" id="btn-toggle-exceptions">展開說明</button>
            </div>
            <div id="exception-list" class="exception-list hidden"></div>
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
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn-sm btn-green" id="btn-send-bulletin" title="擷取本頁公文並開啟校務快轉預填校網公佈欄（絕不自動發布）">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><path d="M2 12h20M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
              貼校網公告
            </button>
            <button type="button" class="btn-sm" id="btn-diagnose">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>
              欄位診斷
            </button>
          </div>
          <button type="button" class="btn-sm" id="btn-refresh">↻ 重新載入</button>
        </div>
      </div>
      <button type="button" class="fab" id="nsps-edms-sign-fab" aria-expanded="false">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 20h9M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>
        簽辦範本
      </button>
    `;

    shadow.appendChild(style);
    shadow.appendChild(wrapper);

    const els = {
      panel: shadow.getElementById('panel'),
      fab: shadow.getElementById('nsps-edms-sign-fab'),
      btnClose: shadow.getElementById('btn-close'),
      btnThemeToggle: shadow.getElementById('btn-theme-toggle'),
      statusBox: shadow.getElementById('status-box'),
      recBox: shadow.getElementById('rec-box'),
      recTitle: shadow.getElementById('rec-title'),
      recReason: shadow.getElementById('rec-reason'),
      btnApplyRec: shadow.getElementById('btn-apply-rec'),
      btnSendBulletin: shadow.getElementById('btn-send-bulletin'),
      selectEdmsRole: shadow.getElementById('select-edms-role'),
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
      selectFilingRef: shadow.getElementById('select-filing-ref'),
      inputEdmsDecision: shadow.getElementById('input-edms-decision'),
      inputFilingCode: shadow.getElementById('input-filing-code'),
      inputRetentionYears: shadow.getElementById('input-retention-years'),
      btnSaveFiling: shadow.getElementById('btn-save-filing'),
      btnClearFiling: shadow.getElementById('btn-clear-filing'),
      builtinLabel: shadow.getElementById('builtin-label'),
      scenarioDesc: shadow.getElementById('scenario-desc'),
      scenarioTabs: shadow.getElementById('scenario-tabs'),
      directorSection: shadow.getElementById('director-section'),
      directorGroupTabs: shadow.getElementById('director-group-tabs'),
      directorList: shadow.getElementById('director-list'),
      btnToggleAddDirector: shadow.getElementById('btn-toggle-add-director'),
      directorAddForm: shadow.getElementById('director-add-form'),
      inputDirName: shadow.getElementById('input-dir-name'),
      selectDirGroup: shadow.getElementById('select-dir-group'),
      inputDirContent: shadow.getElementById('input-dir-content'),
      btnSaveDirector: shadow.getElementById('btn-save-director'),
      btnCancelDirector: shadow.getElementById('btn-cancel-director'),
      builtinList: shadow.getElementById('builtin-list'),
      customLabel: shadow.getElementById('custom-label'),
      customList: shadow.getElementById('custom-list'),
      stepTrack: shadow.getElementById('step-track'),
      stepNextBadge: shadow.getElementById('step-next-badge'),
      stepHintText: shadow.getElementById('step-hint-text'),
      btnToggleExceptions: shadow.getElementById('btn-toggle-exceptions'),
      exceptionList: shadow.getElementById('exception-list'),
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
      if (els.inputEdmsDecision) els.inputEdmsDecision.value = tpl?.decisionLevel || '';
      els.inputFilingCode.value = resolved.filingCode;
      els.inputRetentionYears.value = resolved.retentionYears;
    }

    function renderFilingRefSelect() {
      if (!els.selectFilingRef || !tplModule?.SCHOOL_FILING_REFERENCES) return;
      els.selectFilingRef.textContent = '';
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = '🏫 學校一般公文單位／檔號參考（點選帶入，可自改）…';
      els.selectFilingRef.appendChild(placeholder);
      for (const group of tplModule.SCHOOL_FILING_REFERENCES) {
        const optgroup = document.createElement('optgroup');
        optgroup.label = group.unit;
        for (const item of group.items) {
          const opt = document.createElement('option');
          opt.value = `${item.code}|${item.retentionYears}`;
          opt.textContent = `${item.code}｜${item.category}（${item.retentionYears}）`;
          optgroup.appendChild(opt);
        }
        els.selectFilingRef.appendChild(optgroup);
      }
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
      renderFilingRefSelect();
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
        renderStepGuide('save');
      }
      if (missing.length > 0) {
        lines.push(`⚠ 未找到：${missing.join('、')}`);
        const inPreviewOnly =
          missing.includes('便簽擬辦內容') &&
          !document.getElementById('擬辦') &&
          !document.getElementById('不分段有項次') &&
          Boolean(document.getElementById('ctl00_MainContent_RadPane_EDOC'));
        if (inPreviewOnly) {
          lines.push('💡 目前在公文預覽模式，請先點開便簽／編輯區再套用，或點下方按鈕複製擬辦文字貼上。');
        }
        const onlyPopupFieldsMissing = missing.every((m) =>
          ['決行層級', '檔號分類', '保存年限'].includes(m)
        );
        if (onlyPopupFieldsMissing) {
          lines.push('💡 嘉義縣系統的檔號／保存年限／決行層級係於文稿或右側樹狀面板點選彈窗設定（下方已提供複製備援）。');
        }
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

    let activeScenario = 'all';
    let activeStepId = 'type';

    function renderStepGuide(stepId = activeStepId) {
      const steps = tplModule?.OFFICIAL_EDITOR_STEPS || [];
      if (!steps.length || !els.stepTrack) return;
      const idx = Math.max(0, steps.findIndex((s) => s.id === stepId));
      activeStepId = steps[idx].id;

      els.stepTrack.textContent = '';
      steps.forEach((step, i) => {
        if (i > 0) {
          const arrow = document.createElement('span');
          arrow.className = 'step-arrow';
          arrow.textContent = '→';
          els.stepTrack.appendChild(arrow);
        }
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `step-chip${i < idx ? ' done' : ''}${i === idx ? ' active' : ''}`;
        chip.textContent = step.label;
        chip.title = step.hint;
        chip.addEventListener('click', () => renderStepGuide(step.id));
        els.stepTrack.appendChild(chip);
      });

      const cur = steps[idx];
      const next = steps[idx + 1];
      if (els.stepNextBadge) {
        els.stepNextBadge.textContent = next ? `目前：${cur.label} → 下一步：${next.label}` : `目前：${cur.label}（最後一步）`;
      }
      if (els.stepHintText) {
        els.stepHintText.textContent = `${cur.label}：${cur.hint}`;
      }
    }

    function renderScenarioTabs() {
      if (!els.scenarioTabs) return;
      const scenarios = tplModule?.SIGN_SCENARIOS || [];
      const tabs = [
        { id: 'all', label: '全部', desc: '全部內建與情境範本（既有範本皆保留）' },
        ...scenarios,
        { id: 'director', label: '🏛 主任會辦／核稿', desc: '主任常用白話意見（分會辦／核稿兩組，只填不送）' }
      ];
      els.scenarioTabs.textContent = '';
      for (const tab of tabs) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `scenario-tab${activeScenario === tab.id ? ' active' : ''}`;
        btn.textContent = tab.label;
        btn.title = tab.desc || tab.label;
        btn.addEventListener('click', () => {
          activeScenario = tab.id;
          renderScenarioTabs();
          renderTemplateLists();
        });
        els.scenarioTabs.appendChild(btn);
      }
      const activeObj = tabs.find((t) => t.id === activeScenario) || tabs[0];
      if (els.scenarioDesc && activeObj) {
        els.scenarioDesc.textContent = activeObj.desc || '';
      }
    }

    function renderDirectorSection() {
      if (!els.directorSection || !els.directorGroupTabs || !els.directorList) return;
      const isDirectorTab = activeScenario === 'director';
      els.directorSection.classList.toggle('hidden', !isDirectorTab);
      if (!isDirectorTab) return;

      const groups = [
        { id: 'all', label: '全部' },
        ...(tplModule?.DIRECTOR_OPINION_GROUPS || [
          { id: 'countersign', label: '會辦' },
          { id: 'review', label: '核稿' }
        ])
      ];
      els.directorGroupTabs.textContent = '';
      for (const g of groups) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `scenario-tab${activeDirectorGroup === g.id ? ' active' : ''}`;
        btn.textContent = g.label;
        btn.addEventListener('click', () => {
          activeDirectorGroup = g.id;
          renderDirectorSection();
        });
        els.directorGroupTabs.appendChild(btn);
      }

      const filtered = tplModule?.filterDirectorOpinionsByGroup
        ? tplModule.filterDirectorOpinionsByGroup(directorOpinions, activeDirectorGroup)
        : directorOpinions;

      els.directorList.textContent = '';
      for (const op of filtered) {
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:stretch;gap:4px;';

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tpl-btn';
        btn.style.flex = '1';
        const grpLabel = op.group === 'review' ? '核稿' : '會辦';
        const top = document.createElement('div');
        top.className = 'tpl-top';
        const nameEl = document.createElement('span');
        nameEl.className = 'tpl-name';
        nameEl.textContent = op.name;
        const badge = document.createElement('span');
        badge.className = 'tpl-badge';
        badge.textContent = `${grpLabel}${op.builtin ? '' : '・自訂'}`;
        top.append(nameEl, badge);

        const prev = document.createElement('div');
        prev.className = 'tpl-preview';
        prev.textContent = op.content;
        btn.append(top, prev);
        btn.addEventListener('click', () => handleTemplateClick(op));
        row.appendChild(btn);

        if (!op.builtin) {
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'btn-sm';
          delBtn.textContent = '刪';
          delBtn.title = `刪除自訂主任意見「${op.name}」`;
          delBtn.addEventListener('click', async () => {
            if (!tplModule?.deleteDirectorOpinion) return;
            const res = tplModule.deleteDirectorOpinion(customDirectorOpinions, op.id);
            if (!res.ok) return;
            customDirectorOpinions = res.opinions;
            directorOpinions = tplModule.getDirectorOpinions(customDirectorOpinions);
            await chrome.storage.local
              .set({ [tplModule.STORAGE_KEY_DIRECTOR_TEMPLATES]: customDirectorOpinions })
              .catch(() => {});
            renderDirectorSection();
            showStatus('ok', [`已刪除自訂主任意見「${op.name}」。`]);
          });
          row.appendChild(delBtn);
        }

        els.directorList.appendChild(row);
      }
    }

    function renderExceptionGuides() {
      if (!els.exceptionList) return;
      const guides = tplModule?.OFFICIAL_EXCEPTION_GUIDES || [];
      els.exceptionList.textContent = '';
      for (const item of guides) {
        const card = document.createElement('div');
        card.className = 'exception-item';
        const head = document.createElement('div');
        head.className = 'exception-head';
        const title = document.createElement('span');
        title.textContent = item.title;
        const pathTag = document.createElement('span');
        pathTag.className = 'exception-path';
        pathTag.textContent = item.path;
        head.append(title, pathTag);

        const desc = document.createElement('div');
        desc.textContent = item.detail;
        card.append(head, desc);
        els.exceptionList.appendChild(card);
      }
    }

    function renderTemplateLists() {
      renderDirectorSection();
      if (activeScenario === 'director') {
        els.builtinLabel.textContent = `主任會辦／核稿意見（${directorOpinions.length}）`;
        els.builtinList.textContent = '';
        return;
      }

      const allBuiltins = allTemplates.filter((t) => t.builtin);
      const builtins = tplModule?.filterTemplatesByScenario
        ? tplModule.filterTemplatesByScenario(allBuiltins, activeScenario)
        : allBuiltins;
      const customs = allTemplates.filter((t) => !t.builtin);

      const scenLabel = activeScenario === 'all' ? '全部情境' : (tplModule?.getScenarioLabel?.(activeScenario) || activeScenario);
      els.builtinLabel.textContent = `${scenLabel}範本（${builtins.length}）`;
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

    async function refreshRecommendation(fallbackSubject = '') {
      try {
        const rMod = await loadRecommenderModule();
        const ctxResp = await callMainWorld('GET_CONTEXT');
        const subject = (ctxResp?.ok && ctxResp.subject ? ctxResp.subject : '') || fallbackSubject;
        const rec = rMod.recommendTemplateBySubject(subject, allTemplates, keywordRules, filingPresets);
        currentRecommendation = rec.matched ? rec : null;

        if (currentRecommendation) {
          const metaParts = [];
          if (rec.scenarioLabel) metaParts.push(`推薦情境：${rec.scenarioLabel}`);
          metaParts.push(`命中關鍵字：${rec.matchedKeywords.join('、')}`);
          if (rec.filingCode) metaParts.push(`檔號：${rec.filingCode}`);
          if (rec.retentionYears) metaParts.push(`保存：${rec.retentionYears}`);
          els.recTitle.textContent = `✨ 依主旨推薦：${rec.template.name}`;
          els.recReason.textContent = metaParts.join('｜');
          els.recBox.classList.remove('hidden');
          if (rec.scenario && activeScenario === 'all') {
            activeScenario = rec.scenario;
            renderScenarioTabs();
            renderTemplateLists();
          }
        } else {
          els.recBox.classList.add('hidden');
        }
      } catch {
        els.recBox.classList.add('hidden');
      }
    }

    /**
     * 若從清單頁「✍ 簽辦」按鈕進入編輯器，自動展開面板並帶出該筆公文的推薦範本（只填不送）
     */
    async function consumePendingSignHint() {
      const HINT_KEY = 'nspsPendingSignHint';
      try {
        const stored = await chrome.storage.local.get(HINT_KEY);
        const hint = stored?.[HINT_KEY];
        if (!hint || typeof hint !== 'object') return;
        await chrome.storage.local.remove(HINT_KEY).catch(() => {});
        // 僅處理 5 分鐘內的簽辦引導
        if (hint.createdAt && Date.now() - Number(hint.createdAt) > 5 * 60 * 1000) return;

        await loadAllState();
        renderRoleSelect();
        renderUnitChips();
        renderFilingSelect();
        if (hint.mode === 'director') {
          activeScenario = 'director';
          activeDirectorGroup = 'countersign';
        }
        renderScenarioTabs();
        renderTemplateLists();
        await refreshRecommendation(String(hint.subject || ''));
        setPanelOpen(true);
      } catch {
        // ignore
      }
    }

    function renderRoleSelect() {
      if (!els.selectEdmsRole || !tplModule?.ROLE_PROFILES) return;
      els.selectEdmsRole.textContent = '';
      for (const role of tplModule.ROLE_PROFILES) {
        const opt = document.createElement('option');
        opt.value = role.id;
        opt.textContent = role.label;
        els.selectEdmsRole.appendChild(opt);
      }
      els.selectEdmsRole.value = signRole || 'section_chief';
    }

    async function refreshTemplates(showToast = false) {
      try {
        await loadAllState();
        renderStepGuide(activeStepId);
        renderRoleSelect();
        renderUnitChips();
        renderFilingSelect();
        renderScenarioTabs();
        renderTemplateLists();
        renderExceptionGuides();
        await refreshRecommendation();
        if (showToast) {
          showStatus('ok', [`已重新載入 ${allTemplates.length} 筆簽辦範本、關鍵字規則與個人檔號對照表。`]);
        }
      } catch (err) {
        showStatus('err', [`無法讀取簽辦範本：${err?.message || '未知錯誤'}`]);
      }
    }

    els.fab.addEventListener('click', () => {
      setPanelOpen(!isPanelOpen);
      if (isPanelOpen) {
        if (allTemplates.length === 0) refreshTemplates(false);
        else refreshRecommendation();
      }
    });

    els.btnToggleAddDirector?.addEventListener('click', () => {
      els.directorAddForm?.classList.toggle('hidden');
      if (!els.directorAddForm?.classList.contains('hidden')) {
        els.inputDirName?.focus();
      }
    });

    els.btnCancelDirector?.addEventListener('click', () => {
      els.directorAddForm?.classList.add('hidden');
    });

    els.btnSaveDirector?.addEventListener('click', async () => {
      if (!tplModule?.upsertDirectorOpinion) return;
      const res = tplModule.upsertDirectorOpinion(customDirectorOpinions, {
        name: els.inputDirName?.value || '',
        group: els.selectDirGroup?.value || 'countersign',
        content: els.inputDirContent?.value || ''
      });
      if (!res.ok) {
        showStatus('warn', [res.error || '請填寫主任意見名稱與內容。']);
        return;
      }
      customDirectorOpinions = res.opinions;
      directorOpinions = tplModule.getDirectorOpinions(customDirectorOpinions);
      await chrome.storage.local
        .set({ [tplModule.STORAGE_KEY_DIRECTOR_TEMPLATES]: customDirectorOpinions })
        .catch(() => {});
      if (els.inputDirName) els.inputDirName.value = '';
      if (els.inputDirContent) els.inputDirContent.value = '';
      els.directorAddForm?.classList.add('hidden');
      renderDirectorSection();
      showStatus('ok', [`已新增自訂主任意見「${res.saved.name}」（只填不送）。`]);
    });

    els.selectEdmsRole?.addEventListener('change', async () => {
      const mod = await loadTemplateModule();
      signRole = els.selectEdmsRole.value || 'section_chief';
      await chrome.storage.local.set({ [mod.STORAGE_KEY_SIGN_ROLE]: signRole }).catch(() => {});
      await refreshTemplates(false);
      showStatus('ok', ['已切換職務角色，簽辦範本與決行層級已即時更新。']);
    });

    els.btnApplyRec.addEventListener('click', () => {
      if (!currentRecommendation?.template) return;
      const recTpl = {
        ...currentRecommendation.template,
        filingCode: currentRecommendation.filingCode || currentRecommendation.template.filingCode
      };
      handleSelectTemplate(recTpl);
    });

    els.btnSendBulletin.addEventListener('click', () => {
      try {
        chrome.runtime.sendMessage({ type: 'OPEN_BULLETIN_FROM_EDITOR' }, (resp) => {
          if (chrome.runtime.lastError || !resp?.ok) {
            showStatus('warn', ['無法自動喚醒校務快轉，請點瀏覽器工具列圖示或按 Alt+Shift+N。']);
            return;
          }
          showStatus('ok', ['已將本公文送至「校務快轉」公佈欄預填（絕不自動發布）。']);
        });
      } catch {
        showStatus('warn', ['無法自動喚醒校務快轉，請按 Alt+Shift+N 擷取本頁。']);
      }
    });

    let lastHealthSig = '';

    function isExtensionContextValid() {
      try {
        return Boolean(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id);
      } catch {
        return false;
      }
    }

    async function runEditorSelectorHealthCheck() {
      if (!isExtensionContextValid()) return;
      if (!document.body || document.body.children.length === 0) return;
      try {
        let hMod = null;
        try {
          hMod = await loadHealthModule();
        } catch (impErr) {
          const msg = String(impErr?.message || '');
          if (/Extension context invalidated/i.test(msg) || !isExtensionContextValid()) return;
          console.warn('[校務快轉] edms-health-check fallback mode:', msg || 'import failed');
        }

        // 純唯讀 DOM 檢查：絕不點擊、不送出、不改動頁面內容
        const hasMemoDiv = Boolean(
          document.getElementById('擬辦') ||
            document.querySelector('div.Content_F16pt_T2[id*="擬辦"]') ||
            document.getElementById('不分段有項次') ||
            document.querySelector('div.Content_F16pt_T0[contenteditable="true"]')
        );
        const hasSubjectDiv = Boolean(document.getElementById('主旨'));
        const hasSignFab = Boolean(els.fab);
        const editorPane =
          document.getElementById('ctl00_MainContent_RadPane_Editor') ||
          document.getElementById('ctl00_MainContent_RadPane_EditorMain');
        const edocPane = document.getElementById('ctl00_MainContent_RadPane_EDOC');
        const isEditorPaneVisible = Boolean(
          editorPane &&
            window.getComputedStyle(editorPane).display !== 'none' &&
            editorPane.getBoundingClientRect().width > 0
        );
        const isPreviewOnlyMode = !isEditorPaneVisible && !hasMemoDiv && Boolean(edocPane);

        const checks = isPreviewOnlyMode
          ? [
              { key: 'edocPreviewPane', label: '公文預覽區（尚未切入便簽編輯）', ok: Boolean(edocPane), critical: true },
              { key: 'signPanelFab', label: '簽辦面板按鈕', ok: hasSignFab, critical: true }
            ]
          : [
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
          await chrome.storage.local.set({
            [key]: nextStore,
            nspsActiveDocPageState: {
              pathname: report.pathname || '/DocEditorHome',
              pendingArchiveCount: null,
              updatedAt: nowTs
            }
          });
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
        const msg = String(err?.message || '');
        if (/Extension context invalidated/i.test(msg) || !isExtensionContextValid()) return;
        console.warn('[校務快轉] edms-health-check error:', msg || 'unknown');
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

    els.btnToggleExceptions?.addEventListener('click', () => {
      const hidden = els.exceptionList.classList.toggle('hidden');
      els.btnToggleExceptions.textContent = hidden ? '展開說明' : '收合說明';
    });

    els.selectFilingTpl.addEventListener('change', syncFilingEditorInputs);

    els.selectFilingRef?.addEventListener('change', () => {
      const val = String(els.selectFilingRef.value || '').trim();
      if (!val) return;
      const [code, retention] = val.split('|');
      if (code && els.inputFilingCode) els.inputFilingCode.value = code;
      if (retention && els.inputRetentionYears) els.inputRetentionYears.value = retention;
      els.selectFilingRef.value = '';
    });

    els.btnSaveFiling.addEventListener('click', async () => {
      const mod = await loadTemplateModule();
      const tplId = els.selectFilingTpl.value;
      const tpl = allTemplates.find((t) => t.id === tplId);
      const nextDecision = String(els.inputEdmsDecision?.value || '').trim();
      const nextFiling = String(els.inputFilingCode.value || '').trim();
      const nextRetention = String(els.inputRetentionYears.value || '').trim();

      const nextPresets = mod.upsertFilingPreset(filingPresets, tplId, {
        filingCode: nextFiling,
        retentionYears: nextRetention
      });
      const toSave = { [mod.STORAGE_KEY_FILING_PRESETS]: nextPresets };
      filingPresets = nextPresets;

      if (tpl && nextDecision) {
        if (tpl.builtin) {
          builtinOverrides = mod.upsertBuiltinOverride(builtinOverrides, tplId, {
            content: tpl.content,
            decisionLevel: nextDecision,
            filingCode: nextFiling
          });
          toSave[mod.STORAGE_KEY_BUILTIN_OVERRIDES] = builtinOverrides;
        } else {
          const customList = allTemplates.filter((t) => !t.builtin);
          const up = mod.upsertCustomTemplate(customList, {
            ...tpl,
            decisionLevel: nextDecision,
            filingCode: nextFiling
          });
          if (up.ok) {
            toSave[mod.STORAGE_KEY_CUSTOM_SIGN_TEMPLATES] = up.templates;
          }
        }
      }

      await chrome.storage.local.set(toSave);
      await refreshTemplates(false);
      showStatus('ok', ['已儲存決行層級、檔號分類與保存年限設定（套用範本時自動帶入）。']);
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
        if (changes.nspsUiTheme) {
          applyPanelTheme(changes.nspsUiTheme.newValue);
        }
        const watchKeys = [
          tplModule?.STORAGE_KEY_CUSTOM_SIGN_TEMPLATES || 'nspsCustomSignTemplates',
          tplModule?.STORAGE_KEY_SIGN_UNITS || 'nspsSignUnits',
          tplModule?.STORAGE_KEY_FILING_PRESETS || 'nspsSignFilingPresets',
          tplModule?.STORAGE_KEY_SIGN_ROLE || 'nspsSignRoleProfile',
          tplModule?.STORAGE_KEY_BUILTIN_OVERRIDES || 'nspsSignBuiltinOverrides',
          recModule?.STORAGE_KEY_SIGN_RULES || 'nspsSignKeywordRules'
        ];
        if (watchKeys.some((k) => Object.prototype.hasOwnProperty.call(changes, k))) {
          refreshTemplates(false);
        }
      });
    }

    const THEME_STORAGE_KEY = 'nspsUiTheme';
    const PANEL_THEME_ORDER = ['warm', 'fresh'];
    const PANEL_THEME_LABELS = { warm: '溫潤公務', fresh: '教育清新' };
    let currentUiTheme = 'warm';
    function applyPanelTheme(theme) {
      currentUiTheme = (theme === 'fresh' || theme === 'vibrant') ? 'fresh' : 'warm';
      if (currentUiTheme === 'warm') {
        host.removeAttribute('data-sf-theme');
      } else {
        host.setAttribute('data-sf-theme', currentUiTheme);
      }
      if (els.btnThemeToggle) {
        els.btnThemeToggle.textContent = PANEL_THEME_LABELS[currentUiTheme];
      }
    }
    chrome.storage.local.get(THEME_STORAGE_KEY).then((res) => {
      applyPanelTheme(res?.[THEME_STORAGE_KEY]);
    }).catch(() => {});
    if (els.btnThemeToggle) {
      els.btnThemeToggle.addEventListener('click', () => {
        const idx = PANEL_THEME_ORDER.indexOf(currentUiTheme);
        const next = PANEL_THEME_ORDER[(idx + 1) % PANEL_THEME_ORDER.length];
        applyPanelTheme(next);
        chrome.storage.local.set({ [THEME_STORAGE_KEY]: next }).catch(() => {});
      });
    }

    async function loadOpinionCacheModule() {
      if (!opinionCacheModule) {
        opinionCacheModule = await import(chrome.runtime.getURL('lib/decision-opinion-cache.js'));
      }
      return opinionCacheModule;
    }

    /**
     * 純唯讀擷取 /DocEditorHome 畫面的「文號」與「統整意見（最高裁決者批示）」，
     * 存於本機 chrome.storage.local 供決行公文清單頁與批次歸檔核對視窗顯示（零背景連網）。
     */
    async function captureDecisionOpinionIfPresent() {
      if (!isExtensionContextValid() || !document.body) return;
      try {
        const opMod = await loadOpinionCacheModule();
        const navText = document.getElementById('ctl00_mainNavigation')?.textContent || '';

        // 策略 1：找 DOM 葉節點「統整意見：／決行意見：」及其相鄰節點（收集全部，並保留完整容器文字供編號簽辦人解析）
        const domConsolidated = [];
        const consolidatedContainerTexts = [];
        const leaves = Array.from(document.querySelectorAll('td, th, span, div, label'));
        for (const el of leaves) {
          if (el.children.length > 0) continue;
          const t = String(el.textContent || '').replace(/\s+/g, ' ').trim();
          if (!t || t.length > 20) continue;
          if (/^(?:統整意見|決行意見)\s*[：:]?$/.test(t)) {
            const container =
              el.nextElementSibling ||
              el.closest('td')?.nextElementSibling ||
              el.closest('tr') ||
              el.parentElement;
            const rawBlockText = container?.innerText || container?.textContent || '';
            if (rawBlockText) consolidatedContainerTexts.push(rawBlockText);
            const cleaned = opMod.normalizeOpinionText(rawBlockText);
            if (
              cleaned &&
              !opMod.isSignerHeaderLine?.(cleaned) &&
              !/^\d+\.\s*[^\r\n]{2,60}[：:]\s*\d{2,3}\/\d{1,2}\/\d{1,2}/.test(cleaned) &&
              !domConsolidated.includes(cleaned)
            ) {
              domConsolidated.push(cleaned);
            }
          }
        }
        const domOpinion = domConsolidated.length > 0 ? domConsolidated[domConsolidated.length - 1] : '';

        // 策略 2：從右側滑動區（RadSlidingZone_Right / RadSlidingPane_Sign / RadListView_Sign）
        // 與含簽辦身分／意見表頭的表格擷取各級簽辦身分與批示（讀 textContent 涵蓋收合面板）
        const domUnitOpinions = [];
        const ROLE_TITLE_RE = /(?:副?校長|會計主任|人事主任|教務主任|學務主任|總務主任|輔導主任|主計主任|[\u4e00-\u9fff]{1,4}主任|[\u4e00-\u9fff]{1,4}組長|幹事|護理師|承辦|教務處|學務處|總務處|輔導室|人事室|會計室|校長室|幼兒園)/;
        const NOISE_CELL_RE = /^(?:統整意見|決行意見|簽核意見|批示|意見|簽核紀錄|批核紀錄|文稿總管|已決行|決行|存查|陳核|會辦|核章|簽核)[：:\s]*$/;
        const OPINION_HINT_RE = /(?:如擬|照辦|同意|准|可|敬悉|請|依|辦理|修正|核示|勿|支應|預算|採購|存查)/;
        const signZoneEl = document.getElementById('ctl00_MainContent_RadSlidingZone_Right');
        const signPaneEl = document.getElementById('ctl00_MainContent_RadSlidingPane_Sign');
        const signListEl = document.getElementById('ctl00_MainContent_ucDoc_Sign_RadListView_Sign');
        const signContainers = [signZoneEl, signListEl, signPaneEl].filter(Boolean);
        for (const container of signContainers) {
          const rows = Array.from(container.querySelectorAll('tr, li, .rlvI, .rlvA, [class*="Sign"], [class*="sign"]'));
          for (const row of rows) {
            if (row.querySelector('tr')) continue;
            const cells = Array.from(row.querySelectorAll('td, span, div, label, p'))
              .filter((c) => c.children.length === 0)
              .map((c) => String(c.textContent || '').replace(/\s+/g, ' ').trim())
              .filter((t) => t && !NOISE_CELL_RE.test(t));
            if (cells.length >= 2) {
              const roleCell = cells.find((c) => ROLE_TITLE_RE.test(c));
              if (!roleCell) continue;
              const roleMatch = roleCell.match(ROLE_TITLE_RE);
              const cleanRole = roleMatch ? roleMatch[0] : roleCell;
              const candidates = cells.filter(
                (c) =>
                  c !== roleCell &&
                  !/^時間\s*[：:]/.test(c) &&
                  !/^\d{2,4}[/-]\d{1,2}/.test(c) &&
                  !/^\d{1,2}:\d{2}/.test(c) &&
                  !NOISE_CELL_RE.test(c)
              );
              const opCell =
                candidates.find((c) => OPINION_HINT_RE.test(c)) ||
                candidates[candidates.length - 1] ||
                '';
              if (cleanRole && opCell) {
                domUnitOpinions.push({ unit: cleanRole, opinion: opCell });
              }
            }
          }
        }
        const scanTables = Array.from(document.querySelectorAll('table')).filter((t) => {
          const txt = t.textContent || '';
          return /(?:簽核紀錄|批核紀錄|簽核意見|批示)/.test(txt) && t.querySelectorAll('tr').length >= 2;
        });
        for (const tbl of scanTables) {
          const trs = Array.from(tbl.querySelectorAll('tr'));
          const headerCells = Array.from(trs[0]?.querySelectorAll('th, td') || []).map((c) =>
            String(c.textContent || '').replace(/\s+/g, ' ').trim()
          );
          const roleIdx = headerCells.findIndex((h) => /(?:職稱|身分|簽核人|承辦人|關卡|單位|處室)/.test(h));
          const opIdx = headerCells.findIndex((h) => /(?:意見|批示|決行結果|簽核內容)/.test(h));
          if (opIdx < 0 || roleIdx < 0) continue;
          for (const tr of trs.slice(1)) {
            const tds = Array.from(tr.querySelectorAll(':scope > td'));
            if (tds.length <= Math.max(opIdx, roleIdx)) continue;
            const roleTxt = String(tds[roleIdx]?.textContent || '').replace(/\s+/g, ' ').trim();
            const opTxt = opMod.normalizeOpinionText(tds[opIdx]?.textContent || '');
            if (roleTxt && opTxt && !NOISE_CELL_RE.test(roleTxt) && !NOISE_CELL_RE.test(opTxt)) {
              const roleMatch = roleTxt.match(ROLE_TITLE_RE);
              domUnitOpinions.push({ unit: roleMatch ? roleMatch[0] : roleTxt, opinion: opTxt });
            }
          }
        }

        // 合併可見頁面文字、右側滑動區（含簽核紀錄與時間區塊）文字與同源檢視 iframe 文字（純唯讀）
        const iframeTexts = [];
        for (const fr of Array.from(document.querySelectorAll('iframe'))) {
          try {
            const fTxt = fr.contentDocument?.body?.innerText || fr.contentDocument?.body?.textContent || '';
            if (fTxt && /(?:校長|會計主任|主任|組長|批示|如擬|簽核|決行)/.test(fTxt)) {
              iframeTexts.push(fTxt);
            }
          } catch {
            // 跨源 iframe 忽略
          }
        }
        const hiddenSignText = [
          ...consolidatedContainerTexts,
          signZoneEl?.innerText || signZoneEl?.textContent || '',
          signPaneEl?.textContent || '',
          signListEl?.textContent || '',
          ...iframeTexts
        ]
          .filter(Boolean)
          .join('\n');
        const bodyText = `${document.body.innerText || ''}\n${hiddenSignText}`;
        const extracted = opMod.extractDocNoAndOpinionFromText(navText, bodyText);
        const docNo = extracted.docNo;

        // 合併各級簽辦身分，並將額外非標題行的統整意見保留不遺漏
        const unitOpinions = opMod.normalizeUnitOpinions([...domUnitOpinions, ...(extracted.unitOpinions || [])]);
        const allConsolidated = Array.from(new Set([...domConsolidated, ...(extracted.consolidatedOpinions || [])]));
        for (const cOp of allConsolidated) {
          if (opMod.isSignerHeaderLine?.(cOp)) continue;
          const normC = cOp.replace(/\s+/g, '');
          if (!unitOpinions.some((u) => u.opinion.replace(/\s+/g, '') === normC)) {
            unitOpinions.push({ unit: '統整意見', opinion: cOp });
          }
        }
        // 若已擷取到校長批示，將校長置頂並優先作為最高決策者批示
        const principalIdx = unitOpinions.findIndex((u) => /校長/.test(u.unit));
        if (principalIdx > 0) {
          const [p] = unitOpinions.splice(principalIdx, 1);
          unitOpinions.unshift(p);
        }
        const opinion =
          (principalIdx >= 0 ? unitOpinions[0].opinion : '') ||
          domOpinion ||
          extracted.opinion ||
          (unitOpinions.length > 0 ? unitOpinions[unitOpinions.length - 1].opinion : '');
        if (!docNo || (!opinion && unitOpinions.length === 0)) return;

        // 同步擷取公文主旨重點（供側邊欄「查批示」顯示，方便辨識）
        let rawSubject = String(document.querySelector('div#主旨')?.innerText || '').trim();
        if (!rawSubject) {
          const allTextForSub = `${iframeTexts.join('\n')}\n${document.body.innerText || ''}`;
          const subMatch = allTextForSub.match(/主旨\s*[：:]\s*([^\r\n]{4,120})/);
          if (subMatch) rawSubject = subMatch[1].trim();
        }

        const key = opMod.STORAGE_KEY_DECISION_OPINIONS;
        const stored = await chrome.storage.local.get(key);
        const res = opMod.upsertOpinionCache(stored?.[key], docNo, opinion, Date.now(), unitOpinions, rawSubject);
        if (res.changed) {
          await chrome.storage.local.set({ [key]: res.cache });
          console.info('[校務快轉] cached decision opinion (sanitized):', {
            hasDocNo: true,
            opinionLen: opinion.length,
            unitCount: unitOpinions.length
          });
        }
        // 若本次是由「預讀本頁批示」所開啟的背景分頁，通知背景腳本完成擷取並自動關閉該分頁
        chrome.runtime.sendMessage({ type: 'PREFETCH_OPINION_CAPTURED', docNo, opinion }, () => {});
      } catch {
        // 靜默失敗避免干擾編輯器本身
      }
    }

    refreshTemplates(false).then(() => consumePendingSignHint());
    setTimeout(captureDecisionOpinionIfPresent, 600);
    setTimeout(captureDecisionOpinionIfPresent, 1800);
    setTimeout(runEditorSelectorHealthCheck, 350);
    setTimeout(runEditorSelectorHealthCheck, 1500);
    window.addEventListener('hashchange', () => setTimeout(runEditorSelectorHealthCheck, 250));
    window.addEventListener('popstate', () => setTimeout(runEditorSelectorHealthCheck, 250));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        setTimeout(runEditorSelectorHealthCheck, 250);
      }
    });

    // 從公文預覽模式切換進便簽編輯區時，自動重新執行純唯讀健康檢查
    if (document.documentElement) {
      let healthMutTimer = null;
      const healthObs = new MutationObserver(() => {
        if (!isExtensionContextValid()) {
          healthObs.disconnect();
          return;
        }
        clearTimeout(healthMutTimer);
        healthMutTimer = setTimeout(() => {
          runEditorSelectorHealthCheck();
          captureDecisionOpinionIfPresent();
        }, 500);
      });
      healthObs.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class']
      });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountUi, { once: true });
  } else {
    mountUi();
  }
})();
