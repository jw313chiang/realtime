/**
 * 嘉義縣公文編輯器（EDMS /DocEditorHome）MAIN World 元件操作腳本（只填不送）
 *
 * 概念與雙世界橋接架構參考開源專案 cagoooo/tw-school-gongwen-autofill 的 edms-main.js，
 * 針對嘉義縣公文整合資訊系統（edmscloud.cyhg.gov.tw/DocEditorHome）重構為防呆探索與去敏診斷版。
 *
 * 安全邊界（嚴格遵守）：
 *   1. 只填入欄位（便簽擬辦內容、決行層級、檔號分類），絕不觸發儲存、傳送、決行、簽章或表單送出。
 *   2. 絕不存取密碼欄、自然人憑證 PIN、Cookie、Token，不進行任何網路連線。
 *   3. 診斷輸出嚴格去敏，不包含文號、姓名、欄位值或認證資訊。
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

(function initNspsEdmsSignMain() {
  'use strict';

  // 雙重網域與路徑檢查（搭配 manifest matches，嚴格限定嘉義縣公文編輯器 /DocEditorHome*）
  const hostname = String(window.location?.hostname || '').toLowerCase();
  const pathname = String(window.location?.pathname || '');
  if (hostname !== 'edmscloud.cyhg.gov.tw' || !pathname.startsWith('/DocEditorHome')) {
    return;
  }

  if (window.__NSPS_EDMS_SIGN_MAIN_LOADED__) return;
  window.__NSPS_EDMS_SIGN_MAIN_LOADED__ = true;
  console.info('[校務快轉] edms-sign-main injected:', pathname);

  const CHANNEL = 'NSPS_EDMS_SIGN_BRIDGE';
  const EXCLUDE_FIELD_RE =
    /(?:search|query|filter|keyword|subject|主旨|docno|doc_no|文號|sender|receiver|user|name|姓名|pin|pass|pwd|token|cert|憑證|captcha|驗證碼)/i;
  const MEMO_ID_RE =
    /(?:memo|note|opinion|comment|signcontent|sign_content|content|drafter|remark|擬辦|便簽|意見|簽辦|內容)/i;
  const MEMO_LABEL_RE = /(?:便簽|擬辦|簽辦內容|簽辦意見|意見|內容)/;
  const DECISION_ID_RE = /(?:decis|decision|level|layer|approv|authlevel|決行|層級)/i;
  const DECISION_LABEL_RE = /(?:決行層級|決行方式|決行|核定層級)/;
  const FILING_ID_RE =
    /(?:fileno|file_no|filecode|file_code|filing|classno|class_no|categoryno|archivecode|檔號|分類號)/i;
  const FILING_LABEL_RE = /(?:檔號|分類號|檔案分類)/;
  const RETENTION_ID_RE = /(?:retention|keepyear|keep_year|saveyear|save_year|preserve|period|保存年限|年限)/i;
  const RETENTION_LABEL_RE = /(?:保存年限|保存期限)/;
  const READONLY_VIEWER_RE = /(?:Viewer_di|Editor_LIB_Viewer|Preview|ViewOnly)/i;
  const FKEDITOR_HINT_RE = /(?:FKEditor|FCKeditor|CKEditor|RadEditor|Memo|Note|Opinion|Sign|Content|Editor)/i;
  const SUBJECT_ID_RE = /(?:subject|title|docsubject|主旨)/i;
  const SUBJECT_LABEL_RE = /(?:主旨)/;

  /**
   * 去除 iframe src 查詢參數與敏感長數字（僅留安全路徑）
   */
  function sanitizeFrameSrcPath(rawSrc) {
    const s = String(rawSrc || '').trim();
    if (!s) return '';
    return s.split(/[?#]/)[0].replace(/\d{5,}/g, '[NUM]');
  }

  /**
   * 收集目前視窗與所有同源 iframe（安全跳過跨網域 iframe）
   * @returns {Array<{ win: Window, doc: Document, frameTag: string, frameSrcPath: string, isTop: boolean }>}
   */
  function collectSameOriginContexts(rootWin = window, depth = 0, prefix = 'top', frameSrcPath = '') {
    const list = [];
    if (!rootWin || depth > 3) return list;

    let doc = null;
    try {
      doc = rootWin.document;
    } catch {
      return list;
    }
    if (!doc) return list;

    list.push({
      win: rootWin,
      doc,
      frameTag: prefix,
      frameSrcPath: frameSrcPath || sanitizeFrameSrcPath(rootWin.location?.pathname || ''),
      isTop: depth === 0
    });

    let frames = [];
    try {
      frames = Array.from(doc.querySelectorAll('iframe, frame'));
    } catch {
      frames = [];
    }

    frames.forEach((frameEl, idx) => {
      try {
        const childWin = frameEl.contentWindow;
        if (!childWin || !childWin.document) return;
        const fid = frameEl.id || frameEl.name || `idx${idx}`;
        const childTag = `${prefix}>iframe#${fid}`;
        const srcPath = sanitizeFrameSrcPath(frameEl.getAttribute?.('src') || childWin.location?.pathname || '');
        list.push(...collectSameOriginContexts(childWin, depth + 1, childTag, srcPath));
      } catch {
        // 忽略跨來源 iframe
      }
    });

    return list;
  }

  /**
   * 檢查 DOM 元素是否可見
   */
  function isElementVisible(el) {
    if (!el || !el.isConnected) return false;
    try {
      const style = el.ownerDocument?.defaultView?.getComputedStyle?.(el);
      if (style && (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0')) {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    } catch {
      return false;
    }
  }

  /**
   * 檢查元素是否可寫入且非敏感欄位（絕不碰密碼／憑證／停用／唯讀欄位）
   */
  function isSafeWritableElement(el) {
    if (!el || el.disabled || el.readOnly) return false;
    const tag = (el.tagName || '').toLowerCase();
    if (tag === 'input') {
      const type = (el.type || 'text').toLowerCase();
      if (['hidden', 'password', 'button', 'submit', 'reset', 'image', 'file', 'checkbox'].includes(type)) {
        return false;
      }
    }
    const idName = `${el.id || ''} ${el.name || ''}`;
    if (/(?:pin|pass|pwd|cert|token|憑證|密碼)/i.test(idName)) {
      return false;
    }
    return true;
  }

  /**
   * 取得視窗內已註冊的 Telerik 元件清單（透過 Sys.Application.getComponents 與 $find）
   */
  function getTelerikComponents(win, doc) {
    const map = new Map();

    // 1. 透過 ASP.NET AJAX Sys.Application.getComponents()
    try {
      const comps = win?.Sys?.Application?.getComponents?.();
      if (Array.isArray(comps)) {
        for (const comp of comps) {
          if (!comp) continue;
          const id = typeof comp.get_id === 'function' ? comp.get_id() : comp._id || '';
          if (id && !map.has(id)) {
            map.set(id, comp);
          }
        }
      }
    } catch {
      // ignore
    }

    // 2. 透過 $find 掃描帶有 id 的 Telerik 常見容器
    try {
      if (typeof win.$find === 'function' && doc) {
        const nodes = doc.querySelectorAll(
          '[id][class*="Rad"], [id][class*="riTextBox"], [id][class*="rcb"], [id][class*="rddl"], [id][class*="reWrapper"]'
        );
        for (const node of nodes) {
          const cid = node.id;
          if (!cid || map.has(cid)) continue;
          const found = win.$find(cid);
          if (found) {
            map.set(cid, found);
          }
        }
      }
    } catch {
      // ignore
    }

    return Array.from(map.entries()).map(([id, comp]) => ({
      id,
      comp,
      typeName: detectTelerikTypeName(win, comp),
      element: typeof comp.get_element === 'function' ? comp.get_element() : doc?.getElementById?.(id) || null
    }));
  }

  /**
   * 辨識 Telerik 元件型別名稱
   */
  function detectTelerikTypeName(win, comp) {
    try {
      if (win?.Object?.getTypeName) {
        const tn = win.Object.getTypeName(comp);
        if (tn) return String(tn);
      }
    } catch {
      // ignore
    }
    if (typeof comp?.set_html === 'function' && typeof comp?.get_html === 'function') {
      return 'Telerik.Web.UI.RadEditor';
    }
    if (typeof comp?.get_items === 'function' && typeof comp?.findItemByText === 'function') {
      return 'Telerik.Web.UI.RadComboBox';
    }
    if (typeof comp?.get_items === 'function' && typeof comp?.get_selectedItem === 'function') {
      return 'Telerik.Web.UI.RadDropDownList';
    }
    if (typeof comp?.set_value === 'function' && typeof comp?.get_value === 'function') {
      return 'Telerik.Web.UI.RadInput';
    }
    return 'UnknownComponent';
  }

  /**
   * HTML 字元跳脫（純文字轉 RadEditor HTML 用）
   */
  function escapeHtml(text) {
    return String(text ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /**
   * 遞迴收集元素內所有文字節點（nodeType === 3），供保留原有格式節點替換文字使用
   */
  function collectTextNodes(root) {
    const out = [];
    if (!root) return out;
    const stack = Array.from(root.childNodes || []).reverse();
    while (stack.length > 0) {
      const node = stack.pop();
      if (!node) continue;
      if (node.nodeType === 3) {
        out.push(node);
      } else if (node.childNodes && node.childNodes.length > 0) {
        const children = Array.from(node.childNodes);
        for (let i = children.length - 1; i >= 0; i--) {
          stack.push(children[i]);
        }
      }
    }
    return out;
  }

  /**
   * 在指定格式容器內插入多行文字節點（以 <br> 換行，不破壞外層格式節點）
   */
  function insertMultilineTextNodes(doc, parentEl, text, insertBeforeNode = null) {
    const lines = String(text ?? '').split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (idx > 0) {
        const br = doc.createElement('br');
        if (insertBeforeNode) parentEl.insertBefore(br, insertBeforeNode);
        else parentEl.appendChild(br);
      }
      const tn = doc.createTextNode(line);
      if (insertBeforeNode) parentEl.insertBefore(tn, insertBeforeNode);
      else parentEl.appendChild(tn);
    });
  }

  /**
   * 保留原有格式節點，只替換／插入文字節點，並觸發 input / change / keyup 事件讓系統感知變更
   * @param {HTMLElement} el
   * @param {string} text
   * @param {'overwrite' | 'append'} [mode='overwrite']
   */
  function writeTextPreservingFormat(el, text, mode = 'overwrite') {
    const doc = el.ownerDocument || document;
    const textNodes = collectTextNodes(el);

    if (mode === 'append') {
      const nonEmptyNodes = textNodes.filter((n) => String(n.nodeValue || '').trim().length > 0);
      const lastNode = nonEmptyNodes[nonEmptyNodes.length - 1] || textNodes[textNodes.length - 1];
      const hostEl = lastNode?.parentNode || el;
      const br = doc.createElement('br');
      hostEl.appendChild(br);
      insertMultilineTextNodes(doc, hostEl, text, null);
    } else {
      // overwrite：保留原有格式元素（如 span/p/font），只替換文字節點
      if (textNodes.length > 0) {
        const firstNonEmpty = textNodes.find((n) => String(n.nodeValue || '').trim().length > 0) || textNodes[0];
        const hostEl = firstNonEmpty.parentNode || el;
        // 清空其他舊文字節點，不動外層格式標籤
        for (const tn of textNodes) {
          if (tn !== firstNonEmpty) {
            tn.nodeValue = '';
          }
        }
        const lines = String(text ?? '').split(/\r?\n/);
        firstNonEmpty.nodeValue = lines[0] || '';
        if (lines.length > 1) {
          let anchor = firstNonEmpty.nextSibling || null;
          for (let i = 1; i < lines.length; i++) {
            const br = doc.createElement('br');
            const extraText = doc.createTextNode(lines[i]);
            if (anchor) {
              hostEl.insertBefore(br, anchor);
              hostEl.insertBefore(extraText, anchor);
            } else {
              hostEl.appendChild(br);
              hostEl.appendChild(extraText);
            }
          }
        }
      } else {
        // 容器內尚無文字節點：若有內層格式元素則寫入最內層格式元素，否則直接插入文字節點
        let targetHost = el;
        while (
          targetHost.firstElementChild &&
          /^(span|p|div|font|b|strong|i|em)$/i.test(targetHost.firstElementChild.tagName || '')
        ) {
          targetHost = targetHost.firstElementChild;
        }
        insertMultilineTextNodes(doc, targetHost, text, null);
      }
    }

    dispatchEditorChangeEvents(el);
  }

  /**
   * 派發原生輸入與按鍵事件，確保公文編輯器感知變更（不觸發送出）
   */
  function dispatchEditorChangeEvents(el) {
    if (!el) return;
    try {
      const win = el.ownerDocument?.defaultView || window;
      el.dispatchEvent(new win.Event('input', { bubbles: true }));
      el.dispatchEvent(new win.Event('change', { bubbles: true }));
      const KeyEv = win.KeyboardEvent || win.Event;
      el.dispatchEvent(new KeyEv('keyup', { bubbles: true }));
    } catch {
      // ignore
    }
  }

  /**
   * 派發原生輸入事件，確保 ASP.NET / Telerik 狀態同步（不觸發送出）
   */
  function dispatchInputEvents(el) {
    if (!el) return;
    try {
      const win = el.ownerDocument?.defaultView || window;
      el.dispatchEvent(new win.Event('input', { bubbles: true }));
      el.dispatchEvent(new win.Event('change', { bubbles: true }));
    } catch {
      // ignore
    }
  }

  /**
   * 取得欄位鄰近標籤文字（用於標籤對齊探索）
   */
  function getNearbyLabelText(el) {
    if (!el || !el.ownerDocument) return '';
    const doc = el.ownerDocument;
    const parts = [];

    if (el.id) {
      try {
        const lbl = doc.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (lbl?.textContent) parts.push(lbl.textContent.trim());
      } catch {
        // ignore
      }
    }
    if (el.getAttribute?.('aria-label')) {
      parts.push(el.getAttribute('aria-label').trim());
    }
    if (el.getAttribute?.('placeholder')) {
      parts.push(el.getAttribute('placeholder').trim());
    }

    // 同一表格列的前一個儲存格（ASP.NET 表格表單極常見）
    const td = el.closest?.('td');
    if (td) {
      const prev = td.previousElementSibling;
      if (prev?.textContent) parts.push(prev.textContent.trim());
    }

    // 前一個兄弟元素
    const prevSib = el.previousElementSibling;
    if (prevSib && /^(label|span|div|th|td|strong|b)$/i.test(prevSib.tagName) && prevSib.textContent) {
      parts.push(prevSib.textContent.trim());
    }

    return parts.join(' ').replace(/\s+/g, ' ').trim();
  }

  /**
   * 依標籤文字尋找鄰近的表單元素
   */
  function findFieldsNearLabel(doc, labelRegex, selector) {
    const candidates = [];
    const seen = new Set();
    const labelNodes = doc.querySelectorAll('label, th, td, span, div, legend');

    for (const node of labelNodes) {
      // 避免掃到大型容器，只看短標籤文字
      if (node.children.length > 3) continue;
      const txt = (node.textContent || '').replace(/\s+/g, ' ').trim();
      if (!txt || txt.length > 24 || !labelRegex.test(txt)) continue;

      const scopes = [];
      if (node.tagName === 'LABEL' && node.htmlFor) {
        const linked = doc.getElementById(node.htmlFor);
        if (linked) scopes.push(linked);
      }
      if (node.nextElementSibling) scopes.push(node.nextElementSibling);
      const tr = node.closest('tr');
      if (tr) scopes.push(tr);
      if (node.parentElement) scopes.push(node.parentElement);

      for (const scope of scopes) {
        if (!scope) continue;
        const matched = scope.matches?.(selector)
          ? [scope]
          : Array.from(scope.querySelectorAll?.(selector) || []);
        for (const el of matched) {
          if (!seen.has(el)) {
            seen.add(el);
            candidates.push(el);
          }
        }
      }
    }

    return candidates;
  }

  /**
   * 建構決行層級比對關鍵字清單
   */
  function buildDecisionMatchKeywords(decisionLevel) {
    const raw = String(decisionLevel || '').trim();
    if (!raw) return [];
    const list = [raw];

    if (/一層|校長|第一層/.test(raw)) {
      list.push('一層決行', '第一層決行', '一層', '第一層', '校長');
    } else if (/二層|主任|第二層/.test(raw)) {
      list.push('二層決行', '第二層決行', '二層', '第二層', '主任');
    } else if (/三層|組長|第三層/.test(raw)) {
      list.push('三層決行', '第三層決行', '三層', '第三層', '組長');
    } else if (/分層負責/.test(raw)) {
      list.push('依分層負責表核定', '分層負責', '核定');
    }

    // 去除括號內文字再加一組
    const withoutParen = raw.replace(/[（(][^）)]*[）)]/g, '').trim();
    if (withoutParen && !list.includes(withoutParen)) {
      list.push(withoutParen);
    }
    return list;
  }

  /**
   * 尋找嘉義縣 EDMS 頂層擬辦／便簽編輯區 div：
   *   - 「簽」模式：div#擬辦（class="Content_F16pt_T2"）可見
   *   - 「便簽」模式：div#擬辦 隱藏，真正可見的編輯區為 div#不分段有項次（class="Content_F16pt_T0"）
   */
  function findPrimaryMemoDiv() {
    const memoById = document.getElementById('擬辦') || document.querySelector('div.Content_F16pt_T2[id*="擬辦"]');
    const simpleMemoById =
      document.getElementById('不分段有項次') ||
      document.querySelector('div.Content_F16pt_T0[contenteditable="true"]');

    // 優先選取畫面上「可見」的編輯區，避免便簽模式下誤寫進隱藏的 div#擬辦
    if (memoById && isElementVisible(memoById)) return memoById;
    if (simpleMemoById && isElementVisible(simpleMemoById)) return simpleMemoById;

    // 備援（例如測試環境無 layout 寬高時）
    return memoById || simpleMemoById || null;
  }

  /**
   * 填入：便簽擬辦內容
   * 優先寫入頂層 document.getElementById('擬辦')（保留原有格式節點，只替換／插入文字節點）；
   * 若已有內容且 writeMode === 'ask'，先回報 needsConfirm 由面板確認（覆蓋／附加／取消）。
   * 注意：FKEditor iframe 為唯讀公文檢視器，絕不寫入。
   */
  function fillMemoContent(contexts, contentText, writeMode = 'ask') {
    const text = String(contentText || '').trim();
    if (!text) {
      return { status: 'skipped', reason: '內容為空' };
    }

    // 策略 0（最優先）：頂層 document.getElementById('擬辦')
    const memoDiv = findPrimaryMemoDiv();
    if (memoDiv) {
      const existing = String(memoDiv.textContent || '').trim();
      if (existing.length > 0 && writeMode === 'ask') {
        return {
          status: 'needsConfirm',
          targetId: memoDiv.id || '擬辦',
          existingLength: existing.length
        };
      }
      const effectiveMode = writeMode === 'append' ? 'append' : 'overwrite';
      writeTextPreservingFormat(memoDiv, text, effectiveMode);
      return {
        status: 'filled',
        via: `div#${memoDiv.id || '擬辦'}(${effectiveMode})`,
        frame: 'top'
      };
    }

    // 策略 1：Telerik RadEditor / RadTextBox（ID 含關鍵字或標籤鄰近）
    for (const ctx of contexts) {
      if (!ctx.isTop && READONLY_VIEWER_RE.test(`${ctx.frameTag} ${ctx.frameSrcPath}`)) continue;
      const comps = getTelerikComponents(ctx.win, ctx.doc);
      // 優先 ID 匹配且非排除欄位
      const sorted = comps
        .filter((c) => {
          const hay = `${c.id} ${getNearbyLabelText(c.element)}`;
          if (EXCLUDE_FIELD_RE.test(c.id)) return false;
          const isEditor = /RadEditor/i.test(c.typeName) || typeof c.comp?.set_html === 'function';
          const isInput = /RadTextBox|RadInput/i.test(c.typeName) || typeof c.comp?.set_value === 'function';
          if (!isEditor && !isInput) return false;
          return MEMO_ID_RE.test(hay) || MEMO_LABEL_RE.test(hay) || isEditor;
        })
        .sort((a, b) => {
          const aScore = (MEMO_ID_RE.test(a.id) ? 4 : 0) + (isElementVisible(a.element) ? 2 : 0);
          const bScore = (MEMO_ID_RE.test(b.id) ? 4 : 0) + (isElementVisible(b.element) ? 2 : 0);
          return bScore - aScore;
        });

      for (const item of sorted) {
        try {
          if (typeof item.comp.set_html === 'function') {
            const html = escapeHtml(text).replace(/\r?\n/g, '<br/>');
            item.comp.set_html(html);
            return {
              status: 'filled',
              via: `${item.typeName}#${item.id}`,
              frame: ctx.frameTag
            };
          }
          if (typeof item.comp.set_value === 'function') {
            const domEl = item.element;
            const isTextarea =
              domEl?.tagName === 'TEXTAREA' || Boolean(domEl?.querySelector?.('textarea'));
            if (isTextarea || MEMO_ID_RE.test(item.id)) {
              item.comp.set_value(text);
              const innerTa = domEl?.tagName === 'TEXTAREA' ? domEl : domEl?.querySelector?.('textarea, input');
              dispatchEditorChangeEvents(innerTa);
              return {
                status: 'filled',
                via: `${item.typeName}#${item.id}`,
                frame: ctx.frameTag
              };
            }
          }
        } catch {
          // 繼續嘗試下一個候選元件
        }
      }
    }

    // 策略 2：原生 <textarea>（ID / name / placeholder / aria-label 含關鍵字）
    for (const ctx of contexts) {
      if (!ctx.isTop && READONLY_VIEWER_RE.test(`${ctx.frameTag} ${ctx.frameSrcPath}`)) continue;
      const textareas = Array.from(ctx.doc.querySelectorAll('textarea')).filter(isSafeWritableElement);
      const matched = textareas
        .filter((ta) => {
          const hay = `${ta.id || ''} ${ta.name || ''} ${ta.placeholder || ''} ${ta.getAttribute('aria-label') || ''}`;
          return !EXCLUDE_FIELD_RE.test(hay) && MEMO_ID_RE.test(hay);
        })
        .sort((a, b) => Number(isElementVisible(b)) - Number(isElementVisible(a)));

      if (matched.length > 0) {
        const target = matched[0];
        target.value = text;
        dispatchEditorChangeEvents(target);
        return {
          status: 'filled',
          via: `textarea#${target.id || target.name || 'unnamed'}`,
          frame: ctx.frameTag
        };
      }
    }

    // 策略 3：標籤文字鄰近欄位（<textarea> 或頂層 contenteditable，絕不寫入 FKEditor 唯讀 iframe）
    for (const ctx of contexts) {
      if (!ctx.isTop) continue;
      const nearFields = findFieldsNearLabel(
        ctx.doc,
        MEMO_LABEL_RE,
        'textarea, [contenteditable="true"]'
      ).filter((el) => {
        if (el.tagName === 'TEXTAREA') return isSafeWritableElement(el);
        return isElementVisible(el);
      });

      if (nearFields.length > 0) {
        const target = nearFields[0];
        if (target.tagName === 'TEXTAREA') {
          target.value = text;
          dispatchEditorChangeEvents(target);
          return {
            status: 'filled',
            via: `label-near textarea#${target.id || target.name || 'unnamed'}`,
            frame: ctx.frameTag
          };
        }
        writeTextPreservingFormat(target, text, writeMode === 'append' ? 'append' : 'overwrite');
        return {
          status: 'filled',
          via: `label-near contenteditable#${target.id || 'unnamed'}`,
          frame: ctx.frameTag
        };
      }
    }

    // 策略 4：備援——尋找編輯區內唯一或最大的可見 <textarea>（排除主旨／搜尋）
    const fallbackTextareas = [];
    for (const ctx of contexts) {
      const tas = Array.from(ctx.doc.querySelectorAll('textarea')).filter((ta) => {
        if (!isSafeWritableElement(ta) || !isElementVisible(ta)) return false;
        const hay = `${ta.id || ''} ${ta.name || ''} ${getNearbyLabelText(ta)}`;
        return !EXCLUDE_FIELD_RE.test(hay);
      });
      for (const ta of tas) {
        const rect = ta.getBoundingClientRect();
        fallbackTextareas.push({ ta, area: rect.width * rect.height, frame: ctx.frameTag });
      }
    }
    if (fallbackTextareas.length > 0) {
      fallbackTextareas.sort((a, b) => b.area - a.area);
      const best = fallbackTextareas[0];
      best.ta.value = text;
      dispatchInputEvents(best.ta);
      return {
        status: 'filled',
        via: `fallback textarea#${best.ta.id || best.ta.name || 'unnamed'}`,
        frame: best.frame
      };
    }

    return { status: 'missing', label: '便簽擬辦內容' };
  }

  /**
   * 填入：決行層級
   */
  function fillDecisionLevel(contexts, decisionLevel) {
    const keywords = buildDecisionMatchKeywords(decisionLevel);
    if (keywords.length === 0) {
      return { status: 'skipped', reason: '範本未設定決行層級' };
    }

    const matchOptionText = (optText) => {
      const normalized = String(optText || '').replace(/\s+/g, '').trim();
      if (!normalized) return -1;
      for (let i = 0; i < keywords.length; i++) {
        const kw = keywords[i].replace(/\s+/g, '');
        if (normalized === kw) return i;
        if (normalized.includes(kw)) return i + 10;
      }
      return -1;
    };

    // 策略 1：Telerik RadComboBox / RadDropDownList
    for (const ctx of contexts) {
      const comps = getTelerikComponents(ctx.win, ctx.doc);
      const comboCandidates = comps.filter((c) => {
        if (typeof c.comp?.get_items !== 'function') return false;
        const hay = `${c.id} ${getNearbyLabelText(c.element)}`;
        return DECISION_ID_RE.test(hay) || DECISION_LABEL_RE.test(hay);
      });

      for (const item of comboCandidates) {
        try {
          const itemsCol = item.comp.get_items();
          const count = typeof itemsCol?.get_count === 'function' ? itemsCol.get_count() : 0;
          let bestItem = null;
          let bestScore = Infinity;

          for (let i = 0; i < count; i++) {
            const opt = itemsCol.getItem(i);
            const optText = typeof opt?.get_text === 'function' ? opt.get_text() : '';
            const score = matchOptionText(optText);
            if (score >= 0 && score < bestScore) {
              bestScore = score;
              bestItem = opt;
            }
          }

          if (bestItem && typeof bestItem.select === 'function') {
            bestItem.select();
            if (typeof item.comp.commitChanges === 'function') {
              item.comp.commitChanges();
            }
            return {
              status: 'filled',
              via: `${item.typeName}#${item.id}`,
              frame: ctx.frameTag
            };
          }
        } catch {
          // continue
        }
      }
    }

    // 策略 2：原生 <select>（ID/name 匹配、標籤鄰近、或選項內含「一層」「二層」「決行」）
    for (const ctx of contexts) {
      const selects = Array.from(ctx.doc.querySelectorAll('select')).filter(isSafeWritableElement);
      const nearSelects = new Set(findFieldsNearLabel(ctx.doc, DECISION_LABEL_RE, 'select'));

      const matchedSelects = selects.filter((sel) => {
        const hay = `${sel.id || ''} ${sel.name || ''} ${getNearbyLabelText(sel)}`;
        if (DECISION_ID_RE.test(hay) || DECISION_LABEL_RE.test(hay) || nearSelects.has(sel)) {
          return true;
        }
        const optTexts = Array.from(sel.options || []).map((o) => o.textContent || '').join(' ');
        return /(?:一層|二層|三層|決行)/.test(optTexts);
      });

      for (const sel of matchedSelects) {
        let bestOpt = null;
        let bestScore = Infinity;
        for (const opt of Array.from(sel.options || [])) {
          const score = matchOptionText(opt.textContent);
          if (score >= 0 && score < bestScore) {
            bestScore = score;
            bestOpt = opt;
          }
        }
        if (bestOpt) {
          sel.value = bestOpt.value;
          dispatchInputEvents(sel);
          return {
            status: 'filled',
            via: `select#${sel.id || sel.name || 'unnamed'}`,
            frame: ctx.frameTag
          };
        }
      }
    }

    // 策略 3：Radio 群組（位於決行層級標籤鄰近或 name 含關鍵字）
    for (const ctx of contexts) {
      const radios = Array.from(ctx.doc.querySelectorAll('input[type="radio"]')).filter(
        (r) => !r.disabled
      );
      const nearRadios = new Set(
        findFieldsNearLabel(ctx.doc, DECISION_LABEL_RE, 'input[type="radio"]')
      );
      let bestRadio = null;
      let bestScore = Infinity;

      for (const radio of radios) {
        const hay = `${radio.id || ''} ${radio.name || ''}`;
        if (!DECISION_ID_RE.test(hay) && !nearRadios.has(radio)) continue;
        const lblText = getNearbyLabelText(radio) || radio.parentElement?.textContent || '';
        const score = matchOptionText(lblText);
        if (score >= 0 && score < bestScore) {
          bestScore = score;
          bestRadio = radio;
        }
      }

      if (bestRadio) {
        bestRadio.checked = true;
        dispatchInputEvents(bestRadio);
        return {
          status: 'filled',
          via: `radio#${bestRadio.id || bestRadio.name || 'unnamed'}`,
          frame: ctx.frameTag
        };
      }
    }

    return { status: 'missing', label: '決行層級' };
  }

  /**
   * 填入：檔號分類（僅當範本有設定非空 filingCode 時才執行）
   */
  function fillFilingCode(contexts, filingCode) {
    const code = String(filingCode || '').trim();
    if (!code) {
      return { status: 'skipped', reason: '範本未設定檔號分類' };
    }

    // 策略 1：Telerik RadTextBox / RadComboBox
    for (const ctx of contexts) {
      const comps = getTelerikComponents(ctx.win, ctx.doc);
      const matched = comps.filter((c) => {
        const hay = `${c.id} ${getNearbyLabelText(c.element)}`;
        return FILING_ID_RE.test(hay) || FILING_LABEL_RE.test(hay);
      });

      for (const item of matched) {
        try {
          if (typeof item.comp.set_value === 'function') {
            item.comp.set_value(code);
            const inner = item.element?.querySelector?.('input') || item.element;
            dispatchInputEvents(inner);
            return {
              status: 'filled',
              via: `${item.typeName}#${item.id}`,
              frame: ctx.frameTag
            };
          }
          if (typeof item.comp.set_text === 'function') {
            item.comp.set_text(code);
            return {
              status: 'filled',
              via: `${item.typeName}#${item.id}`,
              frame: ctx.frameTag
            };
          }
        } catch {
          // continue
        }
      }
    }

    // 策略 2：原生 <input>（ID/name/placeholder 匹配）
    for (const ctx of contexts) {
      const inputs = Array.from(ctx.doc.querySelectorAll('input')).filter(isSafeWritableElement);
      const matched = inputs
        .filter((inp) => {
          const hay = `${inp.id || ''} ${inp.name || ''} ${inp.placeholder || ''} ${getNearbyLabelText(inp)}`;
          return FILING_ID_RE.test(hay) || FILING_LABEL_RE.test(hay);
        })
        .sort((a, b) => Number(isElementVisible(b)) - Number(isElementVisible(a)));

      if (matched.length > 0) {
        const target = matched[0];
        target.value = code;
        dispatchInputEvents(target);
        return {
          status: 'filled',
          via: `input#${target.id || target.name || 'unnamed'}`,
          frame: ctx.frameTag
        };
      }
    }

    // 策略 3：標籤文字鄰近欄位
    for (const ctx of contexts) {
      const nearInputs = findFieldsNearLabel(ctx.doc, FILING_LABEL_RE, 'input, select').filter(
        isSafeWritableElement
      );
      if (nearInputs.length > 0) {
        const target = nearInputs[0];
        if (target.tagName === 'SELECT') {
          const opt = Array.from(target.options || []).find(
            (o) => o.value === code || (o.textContent || '').includes(code)
          );
          if (opt) {
            target.value = opt.value;
            dispatchInputEvents(target);
            return {
              status: 'filled',
              via: `label-near select#${target.id || target.name || 'unnamed'}`,
              frame: ctx.frameTag
            };
          }
        } else {
          target.value = code;
          dispatchInputEvents(target);
          return {
            status: 'filled',
            via: `label-near input#${target.id || target.name || 'unnamed'}`,
            frame: ctx.frameTag
          };
        }
      }
    }

    return { status: 'missing', label: '檔號分類' };
  }

  /**
   * 填入：保存年限（僅當個人檔號對照表有設定非空 retentionYears 時才執行）
   */
  function fillRetentionYears(contexts, retentionYears) {
    const years = String(retentionYears || '').trim();
    if (!years) {
      return { status: 'skipped', reason: '未設定保存年限' };
    }

    const numericPart = years.replace(/[^\d]/g, '');
    const matchText = (optText) => {
      const norm = String(optText || '').replace(/\s+/g, '').trim();
      if (!norm) return false;
      if (norm === years || norm.includes(years)) return true;
      if (numericPart && (norm === numericPart || norm === `${numericPart}年`)) return true;
      return false;
    };

    // 策略 1：Telerik 元件（RadComboBox / RadDropDownList / RadTextBox）
    for (const ctx of contexts) {
      const comps = getTelerikComponents(ctx.win, ctx.doc);
      const matched = comps.filter((c) => {
        const hay = `${c.id} ${getNearbyLabelText(c.element)}`;
        return RETENTION_ID_RE.test(hay) || RETENTION_LABEL_RE.test(hay);
      });

      for (const item of matched) {
        try {
          if (typeof item.comp.get_items === 'function') {
            const itemsCol = item.comp.get_items();
            const count = typeof itemsCol?.get_count === 'function' ? itemsCol.get_count() : 0;
            for (let i = 0; i < count; i++) {
              const opt = itemsCol.getItem(i);
              const txt = typeof opt?.get_text === 'function' ? opt.get_text() : '';
              if (matchText(txt) && typeof opt.select === 'function') {
                opt.select();
                if (typeof item.comp.commitChanges === 'function') item.comp.commitChanges();
                return { status: 'filled', via: `${item.typeName}#${item.id}`, frame: ctx.frameTag };
              }
            }
          }
          if (typeof item.comp.set_value === 'function') {
            item.comp.set_value(years);
            const inner = item.element?.querySelector?.('input') || item.element;
            dispatchInputEvents(inner);
            return { status: 'filled', via: `${item.typeName}#${item.id}`, frame: ctx.frameTag };
          }
        } catch {
          // continue
        }
      }
    }

    // 策略 2：原生 <select> 或 <input>（ID/name/鄰近標籤含保存年限）
    for (const ctx of contexts) {
      const controls = Array.from(ctx.doc.querySelectorAll('select, input')).filter(isSafeWritableElement);
      const nearSet = new Set(findFieldsNearLabel(ctx.doc, RETENTION_LABEL_RE, 'select, input'));
      const matched = controls.filter((el) => {
        const hay = `${el.id || ''} ${el.name || ''} ${getNearbyLabelText(el)}`;
        return RETENTION_ID_RE.test(hay) || RETENTION_LABEL_RE.test(hay) || nearSet.has(el);
      });

      for (const el of matched) {
        if (el.tagName === 'SELECT') {
          const opt = Array.from(el.options || []).find((o) => matchText(o.textContent) || o.value === years);
          if (opt) {
            el.value = opt.value;
            dispatchInputEvents(el);
            return { status: 'filled', via: `select#${el.id || el.name || 'unnamed'}`, frame: ctx.frameTag };
          }
        } else {
          el.value = years;
          dispatchInputEvents(el);
          return { status: 'filled', via: `input#${el.id || el.name || 'unnamed'}`, frame: ctx.frameTag };
        }
      }
    }

    return { status: 'missing', label: '保存年限' };
  }

  /**
   * 嘗試從編輯器頁面安全讀取目前公文主旨（僅供本機渲染 {主旨}，不外傳）
   */
  function extractCurrentSubject(contexts) {
    // 0. 最優先：嘉義縣 /DocEditorHome 頂層 div#主旨
    const subjectDiv = document.getElementById('主旨');
    if (subjectDiv) {
      const val = String(subjectDiv.textContent || '').replace(/\s+/g, ' ').trim();
      if (val && val.length >= 2 && val.length <= 300) {
        return val;
      }
    }

    for (const ctx of contexts) {
      // 1. 依 ID/name 尋找主旨輸入框
      const inputs = Array.from(ctx.doc.querySelectorAll('input, textarea')).filter((el) => {
        const type = (el.type || '').toLowerCase();
        if (type === 'hidden' || type === 'password') return false;
        const hay = `${el.id || ''} ${el.name || ''} ${getNearbyLabelText(el)}`;
        return SUBJECT_ID_RE.test(hay) || SUBJECT_LABEL_RE.test(hay);
      });
      for (const inp of inputs) {
        const val = String(inp.value || '').trim();
        if (val && val.length >= 2 && val.length <= 300) {
          return val;
        }
      }

      // 2. 從預覽區純文字尋找「主旨：...」
      try {
        const bodyText = ctx.doc.body?.innerText || '';
        const m = bodyText.match(/主\s*旨\s*[：:]\s*([^\r\n]{2,200})/);
        if (m && m[1]) {
          return m[1].trim();
        }
      } catch {
        // ignore
      }
    }
    return '';
  }

  /**
   * 診斷文字去敏函式（移除文號、日期、長數字、Email、Token 與可能姓名，只保留安全短標籤）
   * @param {string} raw
   * @returns {string}
   */
  function sanitizeDiagnosticText(raw) {
    let s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';

    // 遮罩可能含文號格式（如 府教國字第1150012345號）
    s = s.replace(/[\u4e00-\u9fff]{1,6}字第\s*[0-9A-Za-z-]{4,20}\s*號/g, '[DOC_NO]');
    // 遮罩 Email / Token / 長英數亂碼
    s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]');
    s = s.replace(/(?:Bearer\s+)?[A-Za-z0-9_-]{24,}/g, '[TOKEN]');
    // 遮罩日期與 5 碼以上數字（文號、電話、身分證、統一編號等）
    s = s.replace(/\d{2,4}[年/.-]\d{1,2}[月/.-]\d{1,2}日?/g, '[DATE]');
    s = s.replace(/\d{5,}/g, '[NUM]');
    // 遮罩「承辦人：XXX」「姓名：XXX」後面的文字
    s = s.replace(/((?:承辦人?|聯絡人|姓名|簽核人|決行者|發文者)\s*[：:]\s*)[^\s,，;；|]{1,10}/g, '$1[NAME]');

    // 嚴格截斷為短標籤（最多 16 字），避免外洩公文內文
    if (s.length > 16) {
      s = `${s.slice(0, 16)}…`;
    }
    return s;
  }

  /**
   * 產出去敏元件清單供後續對齊使用（絕不含值、文號、姓名、Cookie、Token、QueryString）
   */
  function buildSanitizedDiagnostics(contexts) {
    const telerikList = [];
    const formFields = [];
    const frameSummary = [];

    for (const ctx of contexts) {
      const isEditableFrame =
        !ctx.isTop &&
        Boolean(ctx.doc?.body) &&
        !READONLY_VIEWER_RE.test(`${ctx.frameTag} ${ctx.frameSrcPath}`) &&
        (String(ctx.doc.designMode || '').toLowerCase() === 'on' ||
          Boolean(ctx.doc.body.isContentEditable) ||
          String(ctx.doc.body.getAttribute?.('contenteditable') || '').toLowerCase() === 'true');

      frameSummary.push({
        frame: ctx.frameTag,
        srcPath: ctx.frameSrcPath,
        hasDollarFind: typeof ctx.win.$find === 'function',
        hasSysApp: Boolean(ctx.win?.Sys?.Application?.getComponents),
        hasFCKeditorAPI: Boolean(ctx.win?.FCKeditorAPI),
        isEditableFrame
      });

      const comps = getTelerikComponents(ctx.win, ctx.doc);
      for (const c of comps) {
        telerikList.push({
          frame: ctx.frameTag,
          type: c.typeName,
          id: c.id,
          visible: isElementVisible(c.element),
          nearLabel: sanitizeDiagnosticText(getNearbyLabelText(c.element))
        });
      }

      const nodes = ctx.doc.querySelectorAll('textarea, select, input, [contenteditable="true"]');
      for (const el of nodes) {
        const tag = el.tagName.toLowerCase();
        const type = tag === 'input' ? (el.type || 'text').toLowerCase() : tag;
        // 略過 hidden 與 password，避免雜訊與任何憑證敏感欄位資訊
        if (type === 'hidden' || type === 'password') continue;

        const clsList = String(el.className || '')
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 3)
          .join(' ');

        formFields.push({
          frame: ctx.frameTag,
          tag,
          type,
          id: el.id || '',
          name: el.name || '',
          className: clsList,
          visible: isElementVisible(el),
          disabled: Boolean(el.disabled),
          readOnly: Boolean(el.readOnly),
          nearLabel: sanitizeDiagnosticText(getNearbyLabelText(el))
        });
      }
    }

    const hasMemoDiv = Boolean(
      document.getElementById('擬辦') || document.querySelector('div.Content_F16pt_T2[id*="擬辦"]')
    );
    const hasSubjectDiv = Boolean(document.getElementById('主旨'));
    const editorPane =
      document.getElementById('ctl00_MainContent_RadPane_Editor') ||
      document.getElementById('ctl00_MainContent_RadPane_EditorMain');
    const editorMode = hasMemoDiv || isElementVisible(editorPane) ? 'editing' : 'preview';

    const priorityRe = /(?:ucDoc_Manage|Sign|Filing|FileNo|Keep|Year|Decision|Level|Approve|ComboBox|DropDown|TextBox|檔號|保存|決行|擬辦)/i;
    const scoreTelerik = (item) => {
      let s = 0;
      if (priorityRe.test(`${item.id} ${item.type} ${item.nearLabel}`)) s += 100;
      if (item.visible) s += 50;
      if (/RadComboBox|RadDropDownList|RadTextBox|RadInput|RadNumericTextBox|RadAutoCompleteBox/i.test(item.type)) {
        s += 30;
      }
      return s;
    };

    const sortedTelerik = [...telerikList].sort((a, b) => scoreTelerik(b) - scoreTelerik(a));
    const manageComponents = sortedTelerik.filter((item) =>
      /(?:ucDoc_Manage|Sign|Filing|FileNo|Keep|Year|Decision|Level|檔號|保存|決行|擬辦)/i.test(
        `${item.id} ${item.nearLabel}`
      )
    );

    const sortedFormFields = [...formFields].sort(
      (a, b) =>
        (Number(b.visible) * 50 + Number(priorityRe.test(`${b.id} ${b.name} ${b.nearLabel}`)) * 100) -
        (Number(a.visible) * 50 + Number(priorityRe.test(`${a.id} ${a.name} ${a.nearLabel}`)) * 100)
    );

    return {
      schemaVersion: 2,
      sanitized: true,
      note: '已去敏：不含欄位值、文號、姓名、Cookie、Token 或網址查詢參數',
      path: window.location.pathname,
      editorMode,
      hasMemoDiv,
      hasSubjectDiv,
      frames: frameSummary,
      telerikCount: telerikList.length,
      manageComponentCount: manageComponents.length,
      manageComponents: manageComponents.slice(0, 80),
      telerikComponents: sortedTelerik.slice(0, 160),
      formFieldCount: formFields.length,
      formFields: sortedFormFields.slice(0, 120)
    };
  }

  /**
   * 監聽來自 ISOLATED world 面板腳本的訊息
   */
  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    if (event.origin !== window.location.origin) return;

    const msg = event.data;
    if (!msg || msg.channel !== CHANNEL || msg.direction !== 'TO_MAIN') return;

    const reply = (payload) => {
      window.postMessage(
        {
          channel: CHANNEL,
          direction: 'TO_PANEL',
          requestId: msg.requestId,
          ...payload
        },
        window.location.origin
      );
    };

    try {
      const contexts = collectSameOriginContexts(window);

      if (msg.action === 'PING') {
        reply({
          ok: true,
          hasDollarFind: typeof window.$find === 'function',
          frameCount: contexts.length
        });
        return;
      }

      if (msg.action === 'GET_CONTEXT') {
        reply({
          ok: true,
          subject: extractCurrentSubject(contexts)
        });
        return;
      }

      if (msg.action === 'FILL_TEMPLATE') {
        const data = msg.payload || {};
        const writeMode = data.writeMode || 'ask';
        const memoRes = fillMemoContent(contexts, data.content, writeMode);

        // 若 #擬辦 已有內容且尚未經使用者確認覆蓋／附加，先回報 needsConfirm，不寫入任何欄位
        if (memoRes.status === 'needsConfirm') {
          reply({
            ok: true,
            needsConfirm: true,
            targetId: memoRes.targetId,
            existingLength: memoRes.existingLength
          });
          return;
        }

        const decisionRes = fillDecisionLevel(contexts, data.decisionLevel);
        const filingRes = fillFilingCode(contexts, data.filingCode);
        const retentionRes = fillRetentionYears(contexts, data.retentionYears);

        const filled = [];
        const missing = [];
        const skipped = [];

        const record = (name, res) => {
          if (res.status === 'filled') {
            filled.push({ field: name, via: res.via, frame: res.frame });
          } else if (res.status === 'missing') {
            missing.push(name);
          } else {
            skipped.push({ field: name, reason: res.reason || '略過' });
          }
        };

        record('便簽擬辦內容', memoRes);
        record('決行層級', decisionRes);
        record('檔號分類', filingRes);
        record('保存年限', retentionRes);

        reply({
          ok: true,
          needsConfirm: false,
          filled,
          missing,
          skipped
        });
        return;
      }

      if (msg.action === 'DIAGNOSE') {
        reply({
          ok: true,
          diagnostics: buildSanitizedDiagnostics(contexts)
        });
        return;
      }

      reply({ ok: false, error: '不支援的操作類型' });
    } catch (err) {
      reply({
        ok: false,
        error: err?.message || '執行元件操作時發生未預期錯誤'
      });
    }
  });
})();
