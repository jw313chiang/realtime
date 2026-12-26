/**
 * 嘉義縣公文清單頁（FKI_GRID1）表格內嵌操作純邏輯模組（純本機離線運作）
 *
 * 介面設計與表格內嵌膠囊按鈕概念參考開源專案 cagoooo/tw-school-gongwen-autofill，
 * 針對嘉義縣公文系統（odiscloud.cyhg.gov.tw / FKI_GRID1）實作。
 *
 * Original inspiration & license notice:
 *   Project: cagoooo/tw-school-gongwen-autofill
 *   Copyright (c) cagoooo
 *   License: MIT License
 */

export const STORAGE_KEY_INLINE_PREFS = 'nspsOdisInlinePrefs';
export const STORAGE_KEY_PENDING_SIGN_HINT = 'nspsPendingSignHint';

const HEADER_DOCNO_RE = /(?:公文文號|總收文號|收文號|發文號|文號|公文編號|案號)/;
const HEADER_AGENCY_RE = /(?:來文機關|發文機關|來文單位|機關名稱|承辦單位)/;
const HEADER_SUBJECT_RE = /(?:主旨|案由|標題)/;
const HEADER_SPEED_RE = /(?:速別|急迫)/;

/**
 * 正規化表格內嵌顯示偏好（隱藏按鈕／精簡模式）
 * @param {Record<string, any>} [raw]
 * @returns {{ hidden: boolean, compact: boolean }}
 */
export function normalizeInlinePrefs(raw) {
  return {
    hidden: Boolean(raw?.hidden),
    compact: Boolean(raw?.compact)
  };
}

/**
 * 依表頭文字對應清單欄位索引（不寫死欄位順序）
 * @param {string[]} headers
 * @returns {{ docNoIdx: number, agencyIdx: number, subjectIdx: number, speedIdx: number }}
 */
export function mapInlineListHeaders(headers = []) {
  const list = Array.isArray(headers)
    ? headers.map((h) => String(h ?? '').replace(/\s+/g, ' ').trim())
    : [];
  return {
    docNoIdx: list.findIndex((h) => HEADER_DOCNO_RE.test(h)),
    agencyIdx: list.findIndex((h) => HEADER_AGENCY_RE.test(h)),
    subjectIdx: list.findIndex((h) => HEADER_SUBJECT_RE.test(h)),
    speedIdx: list.findIndex((h) => HEADER_SPEED_RE.test(h))
  };
}

/**
 * 判斷公文列對應的「處理」選單是否僅包含「承辦資訊」與「併辦/彙辦」兩個項目
 * （此類公文無電子本文與線上簽核動作，表內僅需保留「轉寄」按鈕）
 * @param {string[]} menuItems
 * @returns {boolean}
 */
export function isForwardOnlyActionMenu(menuItems = []) {
  if (!Array.isArray(menuItems) || menuItems.length === 0) return false;
  const cleaned = Array.from(
    new Set(
      menuItems
        .map((s) => String(s ?? '').replace(/\s+/g, '').trim())
        .filter((s) => s && s !== '處理')
    )
  );
  if (cleaned.length !== 2) return false;
  return cleaned.includes('承辦資訊') && cleaned.some((s) => /^併辦[\/／]彙辦$/.test(s));
}

/**
 * 決定單列應顯示的內嵌膠囊按鈕清單（對齊截圖編排，統一固定顯示不再切換精簡／完整）：
 * - 若 onlyForward 為 true（處理選單僅有「承辦資訊」與「併辦/彙辦」兩項）：僅保留「轉寄」
 * - 決行公文頁（USER_LIST_WORK_Commit.aspx）：貼網（綠）、存檔（白）、轉寄（青）、歸檔（深藍，開啟二次確認）
 * - 受會公文頁（USER_LIST_WORK_Support.aspx）：貼網（綠）、轉寄（青）、簽辦（棕）、會辦（紫，帶出主任會辦範本）
 * - 主辦／會核公文頁：貼網（綠）、轉寄（青）、簽辦（棕）
 * @param {{ isCommitPage?: boolean, isSupportPage?: boolean, onlyForward?: boolean }} options
 */
export function getRowActionConfig({ isCommitPage = false, isSupportPage = false, onlyForward = false } = {}) {
  if (onlyForward) {
    return [{ key: 'forward', icon: '✉️', label: '轉寄', variant: 'teal' }];
  }
  if (isCommitPage) {
    return [
      { key: 'bulletin', icon: '📢', label: '貼網', variant: 'green' },
      { key: 'save', icon: '💾', label: '存檔', variant: 'light' },
      { key: 'forward', icon: '✉️', label: '轉寄', variant: 'teal' },
      { key: 'archive', icon: '📦', label: '歸檔', variant: 'navy' }
    ];
  }
  if (isSupportPage) {
    return [
      { key: 'bulletin', icon: '📢', label: '貼網', variant: 'green' },
      { key: 'forward', icon: '✉️', label: '轉寄', variant: 'teal' },
      { key: 'sign', icon: '✍', label: '簽辦', variant: 'amber' },
      { key: 'countersign', icon: '🏛', label: '會辦', variant: 'purple' }
    ];
  }
  return [
    { key: 'bulletin', icon: '📢', label: '貼網', variant: 'green' },
    { key: 'forward', icon: '✉️', label: '轉寄', variant: 'teal' },
    { key: 'sign', icon: '✍', label: '簽辦', variant: 'amber' }
  ];
}

/**
 * 組合「送校網」單筆公文文字，直接交給校務快轉公佈欄預填管線（只預填，絕不自動發布）
 * @param {{ docNo?: string, agency?: string, subject?: string, speed?: string }} item
 * @returns {string}
 */
export function buildInlineBulletinText(item = {}) {
  const lines = [];
  if (item.agency) lines.push(`發文機關：${String(item.agency).trim()}`);
  if (item.docNo) lines.push(`發文字號：${String(item.docNo).trim()}`);
  if (item.speed) lines.push(`速別：${String(item.speed).trim()}`);
  if (item.subject) lines.push(`主旨：${String(item.subject).trim()}`);
  return lines.join('\n');
}

/**
 * 組合「📋 複製清單」輸出文字（TSV 格式，可直接貼入 Excel、試算表或筆記）
 * @param {Array<{ docNo?: string, agency?: string, subject?: string }>} items
 * @returns {string}
 */
export function formatDocListForCopy(items = []) {
  if (!Array.isArray(items) || items.length === 0) return '';
  const header = '公文文號\t來文機關\t主旨';
  const rows = items.map((it) => {
    const clean = (v) => String(v ?? '').replace(/[\r\n\t]+/g, ' ').trim();
    return `${clean(it.docNo)}\t${clean(it.agency)}\t${clean(it.subject)}`;
  });
  return [header, ...rows].join('\n');
}

/**
 * 產出決行頁「存檔」按鈕下載的純文字摘要（UTF-8 BOM，防 Windows 記事本亂碼）與安全檔名
 * @param {{ docNo?: string, agency?: string, subject?: string }} item
 * @param {Date} [now=new Date()]
 * @returns {{ filename: string, content: string }}
 */
export function buildArchiveSummaryTxt(item = {}, now = new Date()) {
  const dt = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  const ymd = `${dt.getFullYear()}${String(dt.getMonth() + 1).padStart(2, '0')}${String(dt.getDate()).padStart(2, '0')}`;
  const safePart = (s, max = 24) =>
    String(s ?? '')
      .replace(/[\\/:*?"<>|\r\n\t]+/g, '_')
      .trim()
      .slice(0, max);

  const docPart = safePart(item.docNo || '公文', 24);
  const subPart = safePart(item.subject || '決行摘要', 24);
  const filename = `${ymd}_${docPart}_${subPart}.txt`;

  const lines = [
    `公文文號：${String(item.docNo || '').trim()}`,
    `來文機關：${String(item.agency || '').trim()}`,
    `主旨：${String(item.subject || '').trim()}`,
    `匯出時間：${dt.toLocaleString('zh-TW', { hour12: false })}`
  ];
  return {
    filename,
    content: `\uFEFF${lines.join('\r\n')}\r\n`
  };
}
