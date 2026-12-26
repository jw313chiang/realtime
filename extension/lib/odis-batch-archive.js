/**
 * 嘉義縣公文系統（ODIS）批次歸檔核對核心邏輯模組（純本機離線運作）
 *
 * 概念與三道安全機制參考開源專案 cagoooo/tw-school-gongwen-autofill 的 extension/odis.js，
 * 針對嘉義縣公文清單系統（odiscloud.cyhg.gov.tw）抽離為可單元測試的 ES Module。
 *
 * 三道不可省略的安全機制：
 *   1. 安全預設：全部不勾選；「只勾如擬」僅勾選決行結果整句為「如擬」者（子字串不算）。
 *   2. 二次確認：送出前必須顯示件數與完整文號清單供人工確認。
 *   3. 逐件送出、待確認不重送：逐件等待成功回報，未收到成功回報列「待確認」清單，
 *      絕不自動重送；中途可停止，已送出者不回滾並清楚分類（成功／待確認／未送）。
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

/**
 * 嚴格判斷決行結果是否「整句為『如擬』」（子字串不算，例如「如擬，請照辦」「照如擬辦理」「不准如擬」皆為 false）
 * @param {string} decisionText
 * @returns {boolean}
 */
export function isExactRuNi(decisionText) {
  const normalized = String(decisionText ?? '')
    .replace(/[\s\u3000\u00a0]+/g, ' ')
    .trim();
  return normalized === '如擬';
}

/**
 * 截斷主旨顯示文字（供核對視窗防爆版）
 * @param {string} subject
 * @param {number} [maxLen=36]
 * @returns {string}
 */
export function truncateSubject(subject, maxLen = 36) {
  const clean = String(subject ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '（無主旨）';
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(1, maxLen - 1))}…`;
}

/**
 * 建立清單勾選狀態（安全預設：全部不勾選）
 * @param {Array<{ id: string }>} _items
 * @returns {Set<string>}
 */
export function createDefaultSelection(_items = []) {
  return new Set();
}

/**
 * 「只勾如擬」：僅勾選決行結果整句為「如擬」的公文（子字串不算）
 * @param {Array<{ id: string, decision?: string }>} items
 * @returns {Set<string>}
 */
export function selectOnlyExactRuNi(items = []) {
  const selected = new Set();
  if (!Array.isArray(items)) return selected;
  for (const item of items) {
    if (item?.id && isExactRuNi(item.decision)) {
      selected.add(item.id);
    }
  }
  return selected;
}

/**
 * 產生送出前二次確認視窗所需資訊（件數與文號清單）
 * @param {Array<{ id: string, docNo?: string, subject?: string, decision?: string }>} items
 * @param {Set<string> | Array<string>} selectedIds
 * @returns {{ count: number, docNumbers: string[], items: Array<any> }}
 */
export function buildConfirmationSummary(items = [], selectedIds = new Set()) {
  const idSet = selectedIds instanceof Set ? selectedIds : new Set(selectedIds || []);
  const picked = Array.isArray(items) ? items.filter((item) => item && idSet.has(item.id)) : [];
  const docNumbers = picked.map((item, idx) => String(item.docNo || '').trim() || `（未識別文號 #${idx + 1}）`);
  return {
    count: picked.length,
    docNumbers,
    items: picked
  };
}

/**
 * 逐件批次歸檔執行器：
 * - 逐件呼叫 triggerArchive(item) 與 waitForSuccess(item)
 * - 絕不自動重送（每件最多觸發 1 次）
 * - 未收到明確成功回報者列「待確認」清單
 * - 中途可透過 shouldStop() 停止；已送出的不回滾，剩餘歸類為「未送」
 *
 * @param {{
 *   items: Array<{ id: string, docNo?: string, subject?: string, decision?: string }>,
 *   triggerArchive: (item: any) => Promise<{ ok: boolean, reason?: string }> | { ok: boolean, reason?: string },
 *   waitForSuccess: (item: any) => Promise<{ ok: boolean, reason?: string }> | { ok: boolean, reason?: string },
 *   shouldStop?: () => boolean,
 *   onProgress?: (info: { index: number, total: number, current: any, status: string, reason?: string }) => void
 * }} params
 * @returns {Promise<{
 *   succeeded: Array<{ item: any, reason?: string }>,
 *   pendingConfirm: Array<{ item: any, reason: string }>,
 *   notSent: Array<{ item: any, reason: string }>,
 *   stopped: boolean
 * }>}
 */
export async function runBatchArchiveQueue({
  items = [],
  triggerArchive,
  waitForSuccess,
  shouldStop = () => false,
  onProgress = () => {}
}) {
  const list = Array.isArray(items) ? items : [];
  const succeeded = [];
  const pendingConfirm = [];
  const notSent = [];
  let stopped = false;

  for (let i = 0; i < list.length; i++) {
    const item = list[i];

    if (shouldStop()) {
      stopped = true;
      for (let j = i; j < list.length; j++) {
        notSent.push({ item: list[j], reason: '使用者中途停止' });
      }
      onProgress({
        index: i,
        total: list.length,
        current: item,
        status: 'stopped',
        reason: '使用者中途停止（已送出項目不回滾）'
      });
      break;
    }

    onProgress({
      index: i + 1,
      total: list.length,
      current: item,
      status: 'sending'
    });

    // 步驟 1：單次觸發系統原有歸檔動作（絕不自動重送）
    let triggerResult = null;
    try {
      triggerResult = await triggerArchive(item);
    } catch (err) {
      triggerResult = { ok: false, reason: err?.message || '觸發歸檔動作發生例外' };
    }

    if (!triggerResult?.ok) {
      const reason = triggerResult?.reason || '找不到或無法觸發系統歸檔按鈕';
      pendingConfirm.push({ item, reason });
      onProgress({
        index: i + 1,
        total: list.length,
        current: item,
        status: 'pendingConfirm',
        reason
      });
      continue;
    }

    // 步驟 2：等待系統成功回報（未收到成功回報一律列待確認，絕不自動重送）
    let confirmResult = null;
    try {
      confirmResult = await waitForSuccess(item);
    } catch (err) {
      confirmResult = { ok: false, reason: err?.message || '等待系統回報時發生例外' };
    }

    if (confirmResult?.ok) {
      succeeded.push({ item, reason: confirmResult.reason || '已收到系統歸檔成功訊號' });
      onProgress({
        index: i + 1,
        total: list.length,
        current: item,
        status: 'succeeded',
        reason: confirmResult.reason
      });
    } else {
      const reason = confirmResult?.reason || '未收到系統成功回報，已列待確認（未重送）';
      pendingConfirm.push({ item, reason });
      onProgress({
        index: i + 1,
        total: list.length,
        current: item,
        status: 'pendingConfirm',
        reason
      });
    }
  }

  return {
    succeeded,
    pendingConfirm,
    notSent,
    stopped
  };
}

/**
 * 診斷文字嚴格去敏（移除文號、主旨長文、姓名、Email、Token、日期、長數字）
 * @param {string} raw
 * @returns {string}
 */
export function sanitizeOdisDiagnosticText(raw) {
  let s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return '';

  // 移除公文文號（如 府教國字第1150012345號、南新國教字第1150000123號）
  s = s.replace(/[\u4e00-\u9fff]{1,8}字第\s*[0-9A-Za-z-]{4,20}\s*號/g, '[DOC_NO]');
  // 移除 Email / Token / 長英數碼
  s = s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]');
  s = s.replace(/(?:Bearer\s+)?[A-Za-z0-9_-]{24,}/g, '[TOKEN]');
  // 移除日期與 5 碼以上連續數字（文號、身分證、電話等）
  s = s.replace(/\d{2,4}[年/.-]\d{1,2}[月/.-]\d{1,2}日?/g, '[DATE]');
  s = s.replace(/\d{5,}/g, '[NUM]');
  // 移除常見人名標記
  s = s.replace(/((?:承辦人?|聯絡人|姓名|決行者|發文者|簽核人)\s*[：:]\s*)[^\s,，;；|]{1,10}/g, '$1[NAME]');
  // 移除主旨前綴後文字
  s = s.replace(/(主\s*旨\s*[：:]\s*).+$/g, '$1[SUBJECT]');

  // 嚴格截斷為安全短標籤（最多 16 字）
  if (s.length > 16) {
    s = `${s.slice(0, 16)}…`;
  }
  return s;
}

const ARCHIVE_SHOW_KEYWORD_RE = /(?:決行|待歸檔|檔案點收)/;

/**
 * 判斷目前視窗是否為嘉義縣 ODIS 清單內容框架（僅允許 main iframe，排除頂層、head、left）
 * @param {{ isTop?: boolean, windowName?: string, frameId?: string, frameName?: string }} info
 * @returns {boolean}
 */
export function isOdisMainFrame({ isTop = true, windowName = '', frameId = '', frameName = '' } = {}) {
  if (isTop) return false;
  const candidates = [windowName, frameId, frameName]
    .map((v) => String(v ?? '').trim().toLowerCase())
    .filter(Boolean);
  return candidates.includes('main');
}

/**
 * 判斷目前頁面內容是否符合顯示批次歸檔核對按鈕的條件：
 * 存在清單表格（table 且列數 >= 2）或頁面文字含「決行」「待歸檔」「檔案點收」任一關鍵字
 * @param {{ hasListTable?: boolean, bodyText?: string }} info
 * @returns {boolean}
 */
export function shouldShowOdisArchiveButton({ hasListTable = false, bodyText = '' } = {}) {
  if (hasListTable) return true;
  return ARCHIVE_SHOW_KEYWORD_RE.test(String(bodyText ?? ''));
}

/**
 * 去除 URL 查詢參數與敏感數值，只保留安全路徑（供分頁識別與診斷輸出）
 * @param {string} rawSrc
 * @returns {string}
 */
export function sanitizeTabSrc(rawSrc) {
  const s = String(rawSrc ?? '').trim();
  if (!s) return '';
  const withoutQuery = s.split(/[?#]/)[0];
  return withoutQuery.replace(/\d{5,}/g, '[NUM]');
}

/**
 * 判斷目前 location.pathname 是否為決行公文清單頁（USER_LIST_WORK_Commit.aspx）
 * - 僅以 USER_LIST_WORK_Commit.aspx 結尾者回傳 true
 * - 其他 USER_LIST_WORK_*.aspx、USER_LIST_WORK.aspx 外層、Home_Splitter.aspx 一律回傳 false
 * @param {string} pathname
 * @returns {boolean}
 */
export function isOdisCommitListPathname(pathname = '') {
  const clean = sanitizeTabSrc(pathname);
  return /(?:^|\/)USER_LIST_WORK_Commit\.aspx$/i.test(clean);
}

/**
 * 依分頁 iframe 的 src 判斷清單類型：
 * - Commit = 決行公文（唯一允許啟用批次歸檔按鈕與送出功能）
 * - 其餘依檔名對應主辦／受會／會核／其他（archiveEnabled 一律為 false）
 *
 * @param {string} src
 * @param {string} [tabTitle='']
 * @returns {{ type: string, label: string, archiveEnabled: boolean, sanitizedSrc: string }}
 */
export function classifyOdisListTab(src = '', tabTitle = '') {
  const sanitizedSrc = sanitizeTabSrc(src);
  const fileName = sanitizedSrc.split('/').pop() || '';
  const lower = fileName.toLowerCase();
  const title = String(tabTitle ?? '').trim();

  // 決行公文（Commit）：唯一啟用批次歸檔與送出
  if (/(?:^|_)commit(?:\.aspx)?$/i.test(lower) || /commit/i.test(lower)) {
    return { type: 'commit', label: '決行公文', archiveEnabled: true, sanitizedSrc };
  }

  // 主辦公文
  if (
    /(?:host|owner|undertake|sponsor|manage|main|todo|handle|draft)/i.test(lower) ||
    /主辦/.test(title)
  ) {
    return { type: 'host', label: '主辦公文', archiveEnabled: false, sanitizedSrc };
  }

  // 會核公文
  if (
    /(?:concur|verify|approve|audit|check|countersigncheck|jointcheck)/i.test(lower) ||
    /會核/.test(title)
  ) {
    return { type: 'concur', label: '會核公文', archiveEnabled: false, sanitizedSrc };
  }

  // 受會公文
  if (
    /(?:countersign|cosign|joint|consult|review|meeting|sub|receive|notify)/i.test(lower) ||
    /受會/.test(title)
  ) {
    return { type: 'countersign', label: '受會公文', archiveEnabled: false, sanitizedSrc };
  }

  return {
    type: 'other',
    label: title ? `${title}清單` : '其他清單',
    archiveEnabled: false,
    sanitizedSrc
  };
}

const HEADER_DOCNO_MAP_RE = /(?:公文文號|總收文號|收文號|發文號|文號|公文編號|案號)/;
const HEADER_SUBJECT_MAP_RE = /(?:主旨|案由|標題)/;
const HEADER_DECISION_DATE_MAP_RE = /(?:決行日期|核定日期|批示日期)/;
// 排除「決行日期」「決行單位」「決行長官」，只比對結案方式／決行結果欄
const HEADER_DECISION_MAP_RE = /(?:結案方式|決行結果|決行意見|決行方式|批示|核示|擬辦結果)/;

/**
 * 嚴格依表頭文字對應欄位索引（不寫死欄位順序）
 * @param {string[]} headers
 * @returns {{ docNoIdx: number, subjectIdx: number, decisionDateIdx: number, decisionIdx: number }}
 */
export function mapHeaderColumns(headers = []) {
  const list = Array.isArray(headers)
    ? headers.map((h) => String(h ?? '').replace(/\s+/g, ' ').trim())
    : [];
  return {
    docNoIdx: list.findIndex((h) => HEADER_DOCNO_MAP_RE.test(h)),
    subjectIdx: list.findIndex((h) => HEADER_SUBJECT_MAP_RE.test(h)),
    decisionDateIdx: list.findIndex((h) => HEADER_DECISION_DATE_MAP_RE.test(h)),
    decisionIdx: list.findIndex((h) => HEADER_DECISION_MAP_RE.test(h))
  };
}

/**
 * 判斷表頭是否包含「結案方式／決行結果」欄；不存在時應停用「只勾如擬」按鈕
 * @param {{ decisionIdx?: number } | null | undefined} headerMap
 * @returns {boolean}
 */
export function canUseSelectOnlyRuNi(headerMap) {
  return Boolean(headerMap && typeof headerMap.decisionIdx === 'number' && headerMap.decisionIdx >= 0);
}

/**
 * 依表頭索引擷取單列公文欄位；表頭找不到的欄位一律標示「未辨識」絕不亂填
 * @param {string[]} cellTexts
 * @param {{ docNoIdx: number, subjectIdx: number, decisionDateIdx?: number, decisionIdx: number }} headerMap
 * @returns {{ docNo: string, subject: string, decisionDate: string, decision: string }}
 */
export function extractRowByHeaderMap(
  cellTexts = [],
  headerMap = { docNoIdx: -1, subjectIdx: -1, decisionDateIdx: -1, decisionIdx: -1 }
) {
  const cells = Array.isArray(cellTexts) ? cellTexts : [];
  const readCell = (idx) => {
    if (typeof idx !== 'number' || idx < 0 || idx >= cells.length) return '未辨識';
    const val = String(cells[idx] ?? '').replace(/\s+/g, ' ').trim();
    return val || '（空白）';
  };
  return {
    docNo: readCell(headerMap.docNoIdx),
    subject: readCell(headerMap.subjectIdx),
    decisionDate: readCell(headerMap.decisionDateIdx),
    decision: readCell(headerMap.decisionIdx)
  };
}

/**
 * 即時關鍵字篩選批次歸檔清單（比對文號、主旨、決行日期、結案方式／決行結果，不分大小寫）
 * @param {Array<{ id: string, docNo?: string, subject?: string, decisionDate?: string, decision?: string }>} items
 * @param {string} [query='']
 */
export function filterArchiveItems(items = [], query = '') {
  if (!Array.isArray(items)) return [];
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return [...items];
  const tokens = q.split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const hay = [item?.docNo, item?.subject, item?.decisionDate, item?.decision]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return tokens.every((tk) => hay.includes(tk));
  });
}
