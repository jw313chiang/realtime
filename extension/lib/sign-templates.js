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
export const STORAGE_KEY_SIGN_UNITS = 'nspsSignUnits';
export const STORAGE_KEY_FILING_PRESETS = 'nspsSignFilingPresets';
export const STORAGE_KEY_SIGN_ROLE = 'nspsSignRoleProfile';
export const STORAGE_KEY_BUILTIN_OVERRIDES = 'nspsSignBuiltinOverrides';

/**
 * 職務角色預設組（依不同學校職務彈性調整內建範本內容與建議決行層級）
 */
export const ROLE_PROFILES = Object.freeze([
  Object.freeze({
    id: 'section_chief',
    label: '組長／承辦人（預設）',
    overrides: Object.freeze({})
  }),
  Object.freeze({
    id: 'director',
    label: '處室主任',
    overrides: Object.freeze({
      'chenhe-general': Object.freeze({
        content: '本案擬依來文辦理，陳請校長核示。',
        decisionLevel: '一層決行（校長）'
      }),
      'chenhe-budget': Object.freeze({
        content: '本案經費擬由本處室相關預算支應，陳請校長核示。',
        decisionLevel: '一層決行（校長）'
      }),
      huiban: Object.freeze({
        content: '本案擬敬會{單位}表示意見後，再陳請校長核示。',
        decisionLevel: '一層決行（校長）'
      }),
      cuncha: Object.freeze({
        content: '本案業已審閱，擬存查備參。',
        decisionLevel: '二層決行（主任）'
      }),
      zhuanzhi: Object.freeze({
        content: '本案擬請相關人員公告周知並配合辦理。',
        decisionLevel: '二層決行（主任）'
      }),
      'reply-deadline': Object.freeze({
        content: '本案擬督請承辦人依限回覆，陳請校長核示。',
        decisionLevel: '一層決行（校長）'
      })
    })
  }),
  Object.freeze({
    id: 'staff',
    label: '幹事／職員／護理師',
    overrides: Object.freeze({
      'chenhe-general': Object.freeze({
        content: '本案擬依來文規定辦理，敬陳核示。',
        decisionLevel: '二層決行（主任）'
      }),
      'chenhe-budget': Object.freeze({
        content: '本案所需經費擬由相關預算支應，敬陳核示。',
        decisionLevel: '一層決行（校長）'
      }),
      huiban: Object.freeze({
        content: '本案擬敬會{單位}協助提供意見後，再陳核示。',
        decisionLevel: '二層決行（主任）'
      }),
      cuncha: Object.freeze({
        content: '本案業已登錄備查，擬存查備參。',
        decisionLevel: '二層決行（主任）'
      }),
      zhuanzhi: Object.freeze({
        content: '本案擬協助公告周知，請相關人員配合辦理。',
        decisionLevel: '二層決行（主任）'
      }),
      'reply-deadline': Object.freeze({
        content: '本案擬依來文期限完成填報回覆，敬陳核示。',
        decisionLevel: '一層決行（校長）'
      })
    })
  }),
  Object.freeze({
    id: 'accounting_hr',
    label: '會計／人事人員',
    overrides: Object.freeze({
      'chenhe-general': Object.freeze({
        content: '本案擬依相關法令規定辦理，陳請核示。',
        decisionLevel: '一層決行（校長）'
      }),
      'chenhe-budget': Object.freeze({
        content: '本案經費擬依預算及會計相關規定辦理支應與核銷，陳請核示。',
        decisionLevel: '一層決行（校長）'
      }),
      huiban: Object.freeze({
        content: '本案擬敬會{單位}確認相關事項後，再陳請核示。',
        decisionLevel: '一層決行（校長）'
      }),
      cuncha: Object.freeze({
        content: '本案規定已悉，擬存查備參。',
        decisionLevel: '一層決行（校長）'
      }),
      zhuanzhi: Object.freeze({
        content: '本案擬轉知全校教職員工知悉並依規定辦理。',
        decisionLevel: '一層決行（校長）'
      }),
      'reply-deadline': Object.freeze({
        content: '本案擬依限彙整並完成線上填報／函復，陳請核示。',
        decisionLevel: '一層決行（校長）'
      })
    })
  })
]);

export const DEFAULT_SIGN_UNITS = Object.freeze([
  '教務處',
  '學務處',
  '總務處',
  '輔導室',
  '人事室',
  '會計室',
  '幼兒園',
  '校長室'
]);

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
    content: '本案擬依來文辦理，陳請核示。',
    decisionLevel: '一層決行（校長）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'chenhe-budget',
    name: '陳核（經費）',
    content: '本案所需經費擬由相關預算支應，陳請核示。',
    decisionLevel: '一層決行（校長）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'huiban',
    name: '會辦',
    content: '本案擬敬會{單位}表示意見後，再陳請核示。',
    decisionLevel: '二層決行（主任）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'cuncha',
    name: '存查',
    content: '本案擬存查備參。',
    decisionLevel: '二層決行（主任）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'zhuanzhi',
    name: '轉知公告',
    content: '本案擬公告周知，並請相關人員配合辦理。',
    decisionLevel: '二層決行（主任）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'reply-deadline',
    name: '限期回覆',
    content: '本案擬依限回覆，陳請核示。',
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

/**
 * 標準化可自訂之會辦處室／單位清單（去空白、去重；若無有效項目則回退預設處室清單）
 * @param {Array<string>} [units]
 * @returns {string[]}
 */
export function normalizeSignUnits(units) {
  if (!Array.isArray(units)) return [...DEFAULT_SIGN_UNITS];
  const seen = new Set();
  const list = [];
  for (const raw of units) {
    const u = String(raw ?? '').trim();
    if (!u || seen.has(u)) continue;
    seen.add(u);
    list.push(u);
  }
  return list.length > 0 ? list : [...DEFAULT_SIGN_UNITS];
}

/**
 * 將勾選的會辦單位陣列格式化為「敬會{單位}」可代入字串（例：教務處、會計室）
 * @param {Array<string>} [selectedUnits]
 * @returns {string}
 */
export function formatSelectedUnits(selectedUnits = []) {
  if (!Array.isArray(selectedUnits)) return '';
  const seen = new Set();
  const clean = [];
  for (const raw of selectedUnits) {
    const u = String(raw ?? '').trim();
    if (!u || seen.has(u)) continue;
    seen.add(u);
    clean.push(u);
  }
  return clean.join('、');
}

/**
 * 標準化個人檔號對照表（範本 ID -> { filingCode, retentionYears }）
 * @param {Record<string, any>} [raw]
 * @returns {Record<string, { filingCode: string, retentionYears: string }>}
 */
export function normalizeFilingPresets(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [tplId, entry] of Object.entries(raw)) {
    const id = String(tplId || '').trim();
    if (!id || !entry || typeof entry !== 'object') continue;
    const filingCode = String(entry.filingCode ?? '').trim();
    const retentionYears = String(entry.retentionYears ?? '').trim();
    if (!filingCode && !retentionYears) continue;
    out[id] = { filingCode, retentionYears };
  }
  return out;
}

/**
 * 新增或更新單一範本的個人檔號對照（兩欄皆空時刪除該筆對照）
 * @param {Record<string, any>} presets
 * @param {string} templateId
 * @param {{ filingCode?: string, retentionYears?: string }} entry
 * @returns {Record<string, { filingCode: string, retentionYears: string }>}
 */
export function upsertFilingPreset(presets = {}, templateId = '', entry = {}) {
  const next = normalizeFilingPresets(presets);
  const id = String(templateId || '').trim();
  if (!id) return next;
  const filingCode = String(entry?.filingCode ?? '').trim();
  const retentionYears = String(entry?.retentionYears ?? '').trim();
  if (!filingCode && !retentionYears) {
    delete next[id];
  } else {
    next[id] = { filingCode, retentionYears };
  }
  return next;
}

/**
 * 依範本與個人檔號對照表解析實際應填入的檔號分類與保存年限
 * （個人對照表優先，未設定時回退範本本身 filingCode）
 * @param {{ id?: string, filingCode?: string }} template
 * @param {Record<string, any>} [presets]
 * @returns {{ filingCode: string, retentionYears: string }}
 */
export function resolveTemplateFiling(template = {}, presets = {}) {
  const map = normalizeFilingPresets(presets);
  const id = String(template?.id || '').trim();
  const preset = id ? map[id] : null;
  return {
    filingCode: preset?.filingCode || String(template?.filingCode || '').trim(),
    retentionYears: preset?.retentionYears || ''
  };
}

/**
 * 取得指定職務角色設定（找不到時回退預設組長／承辦人）
 * @param {string} [roleId='section_chief']
 */
export function getRoleProfile(roleId = 'section_chief') {
  const target = String(roleId || '').trim();
  return ROLE_PROFILES.find((r) => r.id === target) || ROLE_PROFILES[0];
}

/**
 * 正規化使用者對內建範本的個別調整覆寫表
 * @param {Record<string, any>} [raw]
 */
export function normalizeBuiltinOverrides(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [id, patch] of Object.entries(raw)) {
    if (!BUILTIN_ID_SET.has(id) || !patch || typeof patch !== 'object') continue;
    const entry = {};
    if (typeof patch.content === 'string' && patch.content.trim()) {
      entry.content = patch.content.trim();
    }
    if (typeof patch.decisionLevel === 'string' && patch.decisionLevel.trim()) {
      entry.decisionLevel = patch.decisionLevel.trim();
    }
    if (typeof patch.filingCode === 'string') {
      entry.filingCode = patch.filingCode.trim();
    }
    if (Object.keys(entry).length > 0) {
      out[id] = entry;
    }
  }
  return out;
}

/**
 * 更新單一內建範本的個人微調覆寫（不更動 BUILTIN_SIGN_TEMPLATES 原始常數）
 */
export function upsertBuiltinOverride(overrides = {}, templateId = '', patch = {}) {
  const next = normalizeBuiltinOverrides(overrides);
  const id = String(templateId || '').trim();
  if (!BUILTIN_ID_SET.has(id)) return next;
  const normalizedPatch = normalizeBuiltinOverrides({ [id]: patch })[id];
  if (normalizedPatch) next[id] = normalizedPatch;
  else delete next[id];
  return next;
}

/**
 * 依「職務角色」＋「個人內建微調覆寫」＋「使用者自訂範本」取得完整簽辦範本清單
 * @param {string} [roleId='section_chief']
 * @param {Array<Record<string, any>>} [customTemplates=[]]
 * @param {Record<string, any>} [builtinOverrides={}]
 */
export function getTemplatesForRole(roleId = 'section_chief', customTemplates = [], builtinOverrides = {}) {
  const role = getRoleProfile(roleId);
  const userOverrides = normalizeBuiltinOverrides(builtinOverrides);
  const base = getTemplates(customTemplates);

  return base.map((tpl) => {
    if (!tpl.builtin) return tpl;
    const rolePatch = role.overrides?.[tpl.id] || {};
    const userPatch = userOverrides[tpl.id] || {};
    return {
      ...tpl,
      content: userPatch.content || rolePatch.content || tpl.content,
      decisionLevel: userPatch.decisionLevel || rolePatch.decisionLevel || tpl.decisionLevel,
      filingCode: userPatch.filingCode !== undefined ? userPatch.filingCode : tpl.filingCode,
      overridden: Boolean(userOverrides[tpl.id])
    };
  });
}
