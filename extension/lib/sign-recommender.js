/**
 * 簽辦範本關鍵字自動推薦模組（純本機離線運作）
 *
 * 概念參考開源專案 cagoooo/tw-school-gongwen-autofill 的主旨關鍵字推薦設計，
 * 針對臺灣學校公文簽辦情境實作可自訂之純本機規則引擎（存於 chrome.storage.local）。
 *
 * Original inspiration & license notice:
 *   Project: cagoooo/tw-school-gongwen-autofill
 *   Copyright (c) cagoooo
 *   License: MIT License
 */

import { resolveTemplateFiling, getScenarioLabel } from './sign-templates.js';

export const STORAGE_KEY_SIGN_RULES = 'nspsSignKeywordRules';

/**
 * 預設去識別化主旨關鍵字推薦規則（皆不編造學校檔號，由使用者自行於個人檔號對照表或規則中設定）
 * 支援指定嘉義縣承辦情境（archive / reply / paper / create）。
 */
export const DEFAULT_SIGN_KEYWORD_RULES = Object.freeze([
  Object.freeze({
    id: 'rule-budget',
    name: '經費／補助類',
    scenario: 'create',
    keywords: Object.freeze(['經費', '補助', '請購', '核銷', '預算', '採購']),
    templateId: 'chenhe-budget',
    filingCode: '',
    retentionYears: ''
  }),
  Object.freeze({
    id: 'rule-deadline',
    name: '限期填報／函復類',
    scenario: 'reply',
    keywords: Object.freeze(['填報', '函復', '回復', '期限內', '限期', '提報', '回報']),
    templateId: 'reply-deadline',
    filingCode: '',
    retentionYears: ''
  }),
  Object.freeze({
    id: 'rule-paper',
    name: '紙本來文類',
    scenario: 'paper',
    keywords: Object.freeze(['紙本', '實體來文', '郵寄來文', '親送']),
    templateId: 'paper-handle',
    filingCode: '',
    retentionYears: ''
  }),
  Object.freeze({
    id: 'rule-create',
    name: '自創簽稿類',
    scenario: 'create',
    keywords: Object.freeze(['簽請', '自創', '計畫核定', '簽呈']),
    templateId: 'create-general',
    filingCode: '',
    retentionYears: ''
  }),
  Object.freeze({
    id: 'rule-huiban',
    name: '跨處室會辦類',
    scenario: 'create',
    keywords: Object.freeze(['會辦', '會請', '卓參', '協辦', '跨處室']),
    templateId: 'huiban',
    filingCode: '',
    retentionYears: ''
  }),
  Object.freeze({
    id: 'rule-zhuanzhi',
    name: '研習／活動／轉知公告類',
    scenario: 'archive',
    keywords: Object.freeze(['研習', '公告', '轉知', '活動', '比賽', '競賽', '營隊', '宣導', '講座']),
    templateId: 'zhuanzhi',
    filingCode: '',
    retentionYears: ''
  }),
  Object.freeze({
    id: 'rule-cuncha',
    name: '備查／存查類',
    scenario: 'archive',
    keywords: Object.freeze(['知悉', '備查', '存查', '周知', '週知']),
    templateId: 'cuncha',
    filingCode: '',
    retentionYears: ''
  })
]);

/**
 * 解析關鍵字輸入（支援陣列或頓號／逗號／空白分隔字串）
 * @param {string | string[]} raw
 * @returns {string[]}
 */
export function parseKeywords(raw) {
  const arr = Array.isArray(raw)
    ? raw
    : String(raw ?? '').split(/[、,，;；\s\n]+/);
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const k = String(item ?? '').trim();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(k);
  }
  return out;
}

/**
 * 正規化關鍵字規則清單（若尚未設定或傳入非陣列則回傳預設規則淺拷貝）
 * @param {Array<Record<string, any>>} [raw]
 */
export function normalizeKeywordRules(raw) {
  if (!Array.isArray(raw)) {
    return DEFAULT_SIGN_KEYWORD_RULES.map((r) => ({
      ...r,
      keywords: [...r.keywords]
    }));
  }

  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name || '').trim();
    const keywords = parseKeywords(item.keywords);
    const templateId = String(item.templateId || '').trim();
    if (!name || keywords.length === 0 || !templateId) continue;
    const id = String(item.id || '').trim() || `rule-${out.length + 1}-${templateId}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({
      id,
      name,
      scenario: String(item.scenario || '').trim(),
      keywords,
      templateId,
      filingCode: String(item.filingCode || '').trim(),
      retentionYears: String(item.retentionYears || '').trim()
    });
  }
  return out;
}

/**
 * 新增或更新關鍵字推薦規則
 */
export function upsertKeywordRule(rules = [], draft = {}) {
  const existing = normalizeKeywordRules(Array.isArray(rules) ? rules : []);
  const name = String(draft?.name || '').trim();
  const keywords = parseKeywords(draft?.keywords);
  const templateId = String(draft?.templateId || '').trim();

  if (!name) return { ok: false, rules: existing, error: '請輸入規則名稱。' };
  if (keywords.length === 0) return { ok: false, rules: existing, error: '請輸入至少一個主旨關鍵字。' };
  if (!templateId) return { ok: false, rules: existing, error: '請選擇對應的簽辦範本。' };

  const id = String(draft?.id || '').trim() || `rule-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const saved = {
    id,
    name,
    scenario: String(draft?.scenario || '').trim(),
    keywords,
    templateId,
    filingCode: String(draft?.filingCode || '').trim(),
    retentionYears: String(draft?.retentionYears || '').trim()
  };

  const idx = existing.findIndex((r) => r.id === id);
  const next = [...existing];
  if (idx >= 0) next[idx] = saved;
  else next.push(saved);

  return { ok: true, rules: next, saved };
}

/**
 * 刪除指定關鍵字推薦規則
 */
export function deleteKeywordRule(rules = [], id = '') {
  const existing = normalizeKeywordRules(Array.isArray(rules) ? rules : []);
  const targetId = String(id || '').trim();
  const next = existing.filter((r) => r.id !== targetId);
  if (next.length === existing.length) {
    return { ok: false, rules: existing, error: '找不到要刪除的規則。' };
  }
  return { ok: true, rules: next };
}

/**
 * 依公文主旨比對本機規則，回傳最佳推薦範本與建議檔號（未命中時不亂猜）
 *
 * @param {string} subject
 * @param {Array<Record<string, any>>} templates
 * @param {Array<Record<string, any>>} [rules]
 * @param {Record<string, any>} [filingPresets]
 */
export function recommendTemplateBySubject(subject = '', templates = [], rules, filingPresets = {}) {
  const cleanSubject = String(subject ?? '').replace(/\s+/g, ' ').trim();
  if (!cleanSubject || !Array.isArray(templates) || templates.length === 0) {
    return {
      matched: false,
      template: null,
      matchedKeywords: [],
      ruleName: '',
      scenario: '',
      scenarioLabel: '',
      filingCode: '',
      retentionYears: ''
    };
  }

  const ruleList = normalizeKeywordRules(rules);
  let best = null;

  for (const rule of ruleList) {
    const matchedKeywords = rule.keywords.filter((kw) => cleanSubject.includes(kw));
    if (matchedKeywords.length === 0) continue;

    const tpl = templates.find((t) => t.id === rule.templateId);
    if (!tpl) continue;

    // 命中關鍵字數越多、關鍵字總長度越精確者優先
    const score = matchedKeywords.length * 100 + matchedKeywords.reduce((sum, kw) => sum + kw.length, 0);
    if (!best || score > best.score) {
      const presetFiling = resolveTemplateFiling(tpl, filingPresets);
      const scenario = String(rule.scenario || tpl.scenario || '').trim();
      best = {
        score,
        matched: true,
        template: tpl,
        matchedKeywords,
        ruleName: rule.name,
        scenario,
        scenarioLabel: getScenarioLabel(scenario),
        filingCode: rule.filingCode || presetFiling.filingCode,
        retentionYears: rule.retentionYears || presetFiling.retentionYears
      };
    }
  }

  if (!best) {
    return {
      matched: false,
      template: null,
      matchedKeywords: [],
      ruleName: '',
      scenario: '',
      scenarioLabel: '',
      filingCode: '',
      retentionYears: ''
    };
  }

  return {
    matched: true,
    template: best.template,
    matchedKeywords: best.matchedKeywords,
    ruleName: best.ruleName,
    scenario: best.scenario,
    scenarioLabel: best.scenarioLabel,
    filingCode: best.filingCode,
    retentionYears: best.retentionYears
  };
}
