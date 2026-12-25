/**
 * 簽辦範本管理與渲染模組（純本機離線運作）
 *
 * 概念參考開源專案 cagoooo/tw-school-gongwen-autofill 的 sign-templates.js，
 * 針對臺灣學校行政公文簽辦情境改寫為 ES Module。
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

export const STORAGE_KEY_CUSTOM_SIGN_TEMPLATES = 'nspsCustomSignTemplates';

export const DECISION_LEVEL_OPTIONS = [
  '一層決行（校長）',
  '二層決行（主任）',
  '三層決行（組長）',
  '依分層負責表核定'
];

/**
 * 內建常用學校公文簽辦範本（建議檔號分類一律留空，由各校依本機關檔號表自行填寫）
 * @type {ReadonlyArray<{
 *   id: string,
 *   name: string,
 *   content: string,
 *   decisionLevel: string,
 *   filingCode: string,
 *   builtin: true
 * }>}
 */
export const BUILTIN_SIGN_TEMPLATES = Object.freeze([
  Object.freeze({
    id: 'chenhe-general',
    name: '陳核（一般）',
    content: '一、本案「{主旨}」，業於{日期}收文並檢視相關內容。\n二、擬依來文規定配合辦理相關事宜。\n三、陳請 鈞長核示。',
    decisionLevel: '一層決行（校長）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'chenhe-budget',
    name: '陳核（經費）',
    content: '一、本案「{主旨}」（{日期}），涉及經費支用／補助申請事宜。\n二、擬先會請會計室及相關處室審核經費項目與核銷規定後，依規定辦理請購／核銷作業。\n三、陳請 鈞長核示。',
    decisionLevel: '一層決行（校長）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'huiban',
    name: '會辦',
    content: '一、有關「{主旨}」乙案（{日期}），因涉貴處室業務權責，檢附原件會請卓參並惠賜卓見。\n二、會畢請賜還本處室彙辦。',
    decisionLevel: '二層決行（主任）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'cuncha',
    name: '存查',
    content: '一、本案「{主旨}」（{日期}），業已悉知相關內容，無須另行回復或辦理後續事項。\n二、擬請准予存查。',
    decisionLevel: '二層決行（主任）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'zhuanzhi',
    name: '轉知公告',
    content: '一、有關「{主旨}」乙案（{日期}），擬公告於本校校網公佈欄並轉知全校教職員工生／相關人員週知。\n二、奉核後即辦理公告事宜，原件存查。',
    decisionLevel: '二層決行（主任）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'reply-deadline',
    name: '限期回覆',
    content: '一、本案「{主旨}」（{日期}），來文請於期限內填報／函復。\n二、擬請相關業務承辦人彙整資料後，於期限前完成填報（或擬具函稿陳核後函復）。\n三、陳請 鈞長核示。',
    decisionLevel: '一層決行（校長）',
    filingCode: '',
    builtin: true
  })
]);

const BUILTIN_ID_SET = new Set(BUILTIN_SIGN_TEMPLATES.map((t) => t.id));

/**
 * 將西元 Date 轉為臺灣公文常用民國年日期格式（例：115年12月25日）
 * @param {Date} [date]
 * @returns {string}
 */
export function formatRocDate(date = new Date()) {
  const dt = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const rocYear = dt.getFullYear() - 1911;
  const month = dt.getMonth() + 1;
  const day = dt.getDate();
  return `${rocYear}年${month}月${day}日`;
}

/**
 * 標準化單筆使用者自訂範本資料
 * @param {Record<string, any>} input
 * @returns {{ id: string, name: string, content: string, decisionLevel: string, filingCode: string, builtin: false } | null}
 */
export function normalizeCustomTemplate(input) {
  if (!input || typeof input !== 'object') return null;
  const name = String(input.name || '').trim();
  const content = String(input.content || '').trim();
  if (!name || !content) return null;

  let id = String(input.id || '').trim();
  if (!id || BUILTIN_ID_SET.has(id)) {
    id = `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  }

  return {
    id,
    name,
    content,
    decisionLevel: String(input.decisionLevel || '').trim() || '一層決行（校長）',
    filingCode: String(input.filingCode || '').trim(),
    builtin: false
  };
}

/**
 * 取得完整簽辦範本清單（內建範本＋使用者自訂範本，互不覆蓋）
 * @param {Array<Record<string, any>>} [customTemplates]
 * @returns {Array<{ id: string, name: string, content: string, decisionLevel: string, filingCode: string, builtin: boolean }>}
 */
export function getTemplates(customTemplates = []) {
  const builtins = BUILTIN_SIGN_TEMPLATES.map((t) => ({ ...t }));
  const seen = new Set(builtins.map((t) => t.id));
  const customs = [];

  if (Array.isArray(customTemplates)) {
    for (const raw of customTemplates) {
      const normalized = normalizeCustomTemplate(raw);
      if (!normalized || seen.has(normalized.id)) continue;
      seen.add(normalized.id);
      customs.push(normalized);
    }
  }

  return [...builtins, ...customs];
}

/**
 * 依範本內容字串與變數表進行佔位符替換（例如 {主旨}、{日期}）
 * 未提供或為空值的變數會保留原佔位符，方便使用者辨識與手填。
 * @param {string} templateText
 * @param {Record<string, string | number | null | undefined>} [vars]
 * @returns {string}
 */
export function renderTemplateText(templateText = '', vars = {}) {
  const text = String(templateText ?? '');
  if (!text) return '';
  const map = vars && typeof vars === 'object' ? vars : {};

  return text.replace(/\{([^{}]+)\}/g, (match, rawKey) => {
    const key = String(rawKey).trim();
    if (!Object.prototype.hasOwnProperty.call(map, key)) {
      return match;
    }
    const val = map[key];
    if (val === undefined || val === null) {
      return match;
    }
    const strVal = String(val).trim();
    return strVal ? strVal : match;
  });
}

/**
 * 依範本 ID 渲染簽辦擬辦文字
 * @param {string} id
 * @param {Record<string, string | number | null | undefined>} [vars]
 * @param {Array<Record<string, any>>} [customTemplates]
 * @returns {string}
 */
export function renderTemplate(id, vars = {}, customTemplates = []) {
  const targetId = String(id || '').trim();
  if (!targetId) return '';
  const all = getTemplates(customTemplates);
  const found = all.find((t) => t.id === targetId);
  if (!found) return '';
  return renderTemplateText(found.content, vars);
}

/**
 * 新增或更新使用者自訂範本（不更動內建範本清單）
 * @param {Array<Record<string, any>>} customTemplates
 * @param {Record<string, any>} draft
 * @returns {{ ok: boolean, templates: Array<any>, saved?: any, error?: string }}
 */
export function upsertCustomTemplate(customTemplates = [], draft = {}) {
  const existing = Array.isArray(customTemplates)
    ? customTemplates.map(normalizeCustomTemplate).filter(Boolean)
    : [];

  const normalized = normalizeCustomTemplate(draft);
  if (!normalized) {
    return {
      ok: false,
      templates: existing,
      error: '請填寫範本名稱與擬辦文字。'
    };
  }

  const idx = existing.findIndex((t) => t.id === normalized.id);
  const next = [...existing];
  if (idx >= 0) {
    next[idx] = normalized;
  } else {
    next.push(normalized);
  }

  return { ok: true, templates: next, saved: normalized };
}

/**
 * 刪除使用者自訂範本（內建範本受保護不可刪除）
 * @param {Array<Record<string, any>>} customTemplates
 * @param {string} id
 * @returns {{ ok: boolean, templates: Array<any>, error?: string }}
 */
export function deleteCustomTemplate(customTemplates = [], id = '') {
  const targetId = String(id || '').trim();
  const existing = Array.isArray(customTemplates)
    ? customTemplates.map(normalizeCustomTemplate).filter(Boolean)
    : [];

  if (!targetId || BUILTIN_ID_SET.has(targetId)) {
    return {
      ok: false,
      templates: existing,
      error: '內建範本無法刪除。'
    };
  }

  const next = existing.filter((t) => t.id !== targetId);
  if (next.length === existing.length) {
    return {
      ok: false,
      templates: existing,
      error: '找不到要刪除的自訂範本。'
    };
  }

  return { ok: true, templates: next };
}
