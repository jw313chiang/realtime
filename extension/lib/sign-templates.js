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
        content: '本案已審閱，擬陳閱後存查。',
        decisionLevel: '二層決行（主任）'
      }),
      zhuanzhi: Object.freeze({
        content: '本案擬請相關人員公告周知並配合辦理。',
        decisionLevel: '二層決行（主任）'
      }),
      'reply-deadline': Object.freeze({
        content: '本案擬請承辦人依限完成回覆，陳請校長核示。',
        decisionLevel: '一層決行（校長）'
      })
    })
  }),
  Object.freeze({
    id: 'staff',
    label: '幹事／職員／護理師',
    overrides: Object.freeze({
      'chenhe-general': Object.freeze({
        content: '本案擬依來文規定辦理，陳請核示。',
        decisionLevel: '二層決行（主任）'
      }),
      'chenhe-budget': Object.freeze({
        content: '本案所需經費擬由相關預算支應，陳請核示。',
        decisionLevel: '一層決行（校長）'
      }),
      huiban: Object.freeze({
        content: '本案擬敬會{單位}協助提供意見後，再陳請核示。',
        decisionLevel: '二層決行（主任）'
      }),
      cuncha: Object.freeze({
        content: '本案已登錄備查，擬陳閱後存查。',
        decisionLevel: '二層決行（主任）'
      }),
      zhuanzhi: Object.freeze({
        content: '本案擬協助公告周知，並請相關人員配合辦理。',
        decisionLevel: '二層決行（主任）'
      }),
      'reply-deadline': Object.freeze({
        content: '本案擬依來文期限完成填報回覆，陳請核示。',
        decisionLevel: '一層決行（校長）'
      })
    })
  }),
  Object.freeze({
    id: 'accounting_hr',
    label: '會計／人事人員',
    overrides: Object.freeze({
      'chenhe-general': Object.freeze({
        content: '本案擬依相關規定辦理，陳請核示。',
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
        content: '本案規定已悉，擬陳閱後存查。',
        decisionLevel: '一層決行（校長）'
      }),
      zhuanzhi: Object.freeze({
        content: '本案擬轉知全校教職員工知悉並依規定辦理。',
        decisionLevel: '一層決行（校長）'
      }),
      'reply-deadline': Object.freeze({
        content: '本案擬依限彙整並完成線上填報或函復，陳請核示。',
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

export const RETENTION_YEAR_OPTIONS = Object.freeze(['1年', '3年', '5年', '10年', '永久']);

/**
 * 學校一般公文書常見單位、檔號分類與保存年限參考表
 * 注意：僅供承辦人快速帶入與參考，各校實際分類號與保存年限請依本校「檔案分類及保存年限區分表」彈性修改。
 */
export const SCHOOL_FILING_REFERENCES = Object.freeze([
  Object.freeze({
    unit: '教務處',
    items: Object.freeze([
      Object.freeze({ id: 'edu-curriculum', category: '課程計畫與教學業務', code: '0101', retentionYears: '3年' }),
      Object.freeze({ id: 'edu-registry', category: '學籍註冊與轉學業務', code: '0102', retentionYears: '永久' }),
      Object.freeze({ id: 'edu-training', category: '教師研習進修與競賽', code: '0103', retentionYears: '3年' }),
      Object.freeze({ id: 'edu-it', category: '資訊設備與數位學習', code: '0104', retentionYears: '5年' })
    ])
  }),
  Object.freeze({
    unit: '學務處',
    items: Object.freeze([
      Object.freeze({ id: 'stu-activity', category: '訓育與學生活動比賽', code: '0201', retentionYears: '3年' }),
      Object.freeze({ id: 'stu-safety', category: '生活教育與校園防災安全', code: '0202', retentionYears: '5年' }),
      Object.freeze({ id: 'stu-health', category: '體育衛生與營養午餐', code: '0203', retentionYears: '5年' })
    ])
  }),
  Object.freeze({
    unit: '總務處',
    items: Object.freeze([
      Object.freeze({ id: 'gen-procure', category: '財產管理與物品採購', code: '0301', retentionYears: '10年' }),
      Object.freeze({ id: 'gen-facility', category: '校舍修繕與工程案件', code: '0302', retentionYears: '10年' }),
      Object.freeze({ id: 'gen-docs', category: '文書檔案與一般庶務', code: '0303', retentionYears: '5年' }),
      Object.freeze({ id: 'gen-cashier', category: '出納業務與代收代辦', code: '0304', retentionYears: '5年' })
    ])
  }),
  Object.freeze({
    unit: '輔導室',
    items: Object.freeze([
      Object.freeze({ id: 'cou-guide', category: '學生輔導與親職教育', code: '0401', retentionYears: '3年' }),
      Object.freeze({ id: 'cou-sped', category: '特殊教育與資源班業務', code: '0402', retentionYears: '5年' })
    ])
  }),
  Object.freeze({
    unit: '人事室',
    items: Object.freeze([
      Object.freeze({ id: 'hr-staff', category: '教職員任免考核與敘薪', code: '0501', retentionYears: '10年' }),
      Object.freeze({ id: 'hr-leave', category: '差勤福利與進修補助', code: '0502', retentionYears: '5年' })
    ])
  }),
  Object.freeze({
    unit: '會計室',
    items: Object.freeze([
      Object.freeze({ id: 'acc-budget', category: '預算編列與經費補助核銷', code: '0601', retentionYears: '10年' })
    ])
  }),
  Object.freeze({
    unit: '幼兒園／行政通用',
    items: Object.freeze([
      Object.freeze({ id: 'kinder-edu', category: '幼兒園教保與補助業務', code: '0701', retentionYears: '5年' }),
      Object.freeze({ id: 'common-notice', category: '一般轉知宣導與存查公文', code: '0001', retentionYears: '3年' })
    ])
  })
]);

/**
 * 嘉義縣公文承辦四大情境分組（v4.0）
 */
export const SIGN_SCENARIOS = Object.freeze([
  Object.freeze({
    id: 'archive',
    label: '來文存查',
    desc: '收到來文無須回函，陳核或轉知後存查歸檔'
  }),
  Object.freeze({
    id: 'reply',
    label: '來文函復',
    desc: '須依限填報、彙整資料或正式函復來文機關'
  }),
  Object.freeze({
    id: 'paper',
    label: '紙本來文',
    desc: '紙本收文建檔、陳核辦理或會辦相關單位'
  }),
  Object.freeze({
    id: 'create',
    label: '自創簽稿',
    desc: '校內主動簽請核示、經費支應或跨處室會辦'
  })
]);

const VALID_SCENARIO_IDS = new Set(SIGN_SCENARIOS.map((s) => s.id));

/**
 * 嘉義縣官方公文編輯器步驟引導（純文字提示，絕不代按任何按鈕，PIN 永遠手動）
 */
export const OFFICIAL_EDITOR_STEPS = Object.freeze([
  Object.freeze({
    id: 'sign',
    label: '簽',
    hint: '確認收文內容與附件，決定辦理方式（存查／函復／會辦）。',
    manualOnly: true
  }),
  Object.freeze({
    id: 'type',
    label: '繕打',
    hint: '可點下方情境範本自動填入「擬辦」與檔號（只填不送），再視需要微調文字。',
    manualOnly: true
  }),
  Object.freeze({
    id: 'save',
    label: '儲存',
    hint: '確認擬辦、決行層級與檔號無誤後，請手動點擊公文系統的「儲存」按鈕。',
    manualOnly: true
  }),
  Object.freeze({
    id: 'send',
    label: '傳送',
    hint: '請手動點公文系統「傳送」並選擇下一關承辦／主管或會辦單位。',
    manualOnly: true
  }),
  Object.freeze({
    id: 'pin',
    label: '憑證 PIN',
    hint: '插入自然人憑證並由本人手動輸入憑證 PIN 碼（本工具絕不碰觸 PIN）。',
    manualOnly: true
  }),
  Object.freeze({
    id: 'confirm',
    label: '確定',
    hint: '核對送出訊息後手動點「確定」，確認公文已移出待辦清單即完成。',
    manualOnly: true
  })
]);

/**
 * 嘉義縣官方清單頁步驟引導文字（純提示，絕不代按）
 */
export const OFFICIAL_LIST_GUIDES = Object.freeze({
  work: Object.freeze({
    title: '承辦步驟引導',
    steps: Object.freeze(['開啟公文', '簽辦（只填不送）']),
    text: '開啟公文 → 簽辦'
  }),
  commit: Object.freeze({
    title: '決行歸檔引導',
    steps: Object.freeze(['傳送至下一關', '看批示', '傳送歸檔', '手動輸入 PIN']),
    text: '傳送至下一關 → 看批示 → 傳送歸檔 → PIN（手動）'
  })
});

/**
 * 嘉義縣官方常見例外處理引導卡（內建離線速查，不連網）
 */
export const OFFICIAL_EXCEPTION_GUIDES = Object.freeze([
  Object.freeze({
    id: 'retrieve',
    title: '取回作業',
    path: '作業 > 傳送取回作業',
    detail: '公文已傳送但下一關尚未點開簽收時，可至「作業 > 傳送取回作業」勾選該文號取回修改。'
  }),
  Object.freeze({
    id: 'cancel-decision',
    title: '取消決行',
    path: '決行異動／承辦撤銷',
    detail: '已決行公文若發現內容或流程有誤，請依校內權限先申請取消決行（撤銷決行）後，再重新陳核。'
  }),
  Object.freeze({
    id: 'fix-filing',
    title: '分類號修正',
    path: '文稿區直接點「檔號」重選',
    detail: '若檔號分類或保存年限有誤，直接於編輯器文稿畫面點選「檔號」欄位重選正確分類號並手動儲存。'
  }),
  Object.freeze({
    id: 'archive-return',
    title: '檔管退件處理',
    path: '主辦公文匣檢視退件原因',
    detail: '遭檔管退件時，先看退件備註（常見為分類號、保存年限、附件缺漏或結案方式不符），修正後重新送出歸檔。'
  }),
  Object.freeze({
    id: 'query-archived',
    title: '查詢歸檔後公文',
    path: '查詢 > 承辦公文查詢',
    detail: '已送歸檔的公文會移出待辦匣，可由左側選單「查詢 > 承辦公文查詢」依文號、日期或主旨調閱與下載。'
  })
]);

/**
 * 內建常用學校公文簽辦範本（建議檔號分類一律留空，由各校依本機關檔號表自行填寫）
 * 保留既有 6 種範本不更動，並依嘉義縣承辦流程補齊四情境白話範本（每情境 2-3 個）。
 * @type {ReadonlyArray<{
 *   id: string,
 *   name: string,
 *   scenario: string,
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
    scenario: 'archive',
    content: '本案擬依來文辦理，陳請核示。',
    decisionLevel: '一層決行（校長）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'chenhe-budget',
    name: '陳核（經費）',
    scenario: 'create',
    content: '本案所需經費擬由相關預算支應，陳請核示。',
    decisionLevel: '一層決行（校長）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'huiban',
    name: '會辦',
    scenario: 'create',
    content: '本案擬敬會{單位}表示意見後，再陳請核示。',
    decisionLevel: '二層決行（主任）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'cuncha',
    name: '存查',
    scenario: 'archive',
    content: '本案擬陳閱後存查。',
    decisionLevel: '二層決行（主任）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'zhuanzhi',
    name: '轉知公告',
    scenario: 'archive',
    content: '本案擬公告周知，並請相關人員配合辦理。',
    decisionLevel: '二層決行（主任）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'reply-deadline',
    name: '限期回覆',
    scenario: 'reply',
    content: '本案擬依限回覆，陳請核示。',
    decisionLevel: '一層決行（校長）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'reply-survey',
    name: '彙整填報回覆',
    scenario: 'reply',
    content: '本案擬彙整相關資料並於期限前完成填報，陳請核示。',
    decisionLevel: '一層決行（校長）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'reply-letter',
    name: '擬稿函復',
    scenario: 'reply',
    content: '本案擬依來文事項辦理並另案函復，陳請核示。',
    decisionLevel: '一層決行（校長）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'paper-cuncha',
    name: '紙本來文存查',
    scenario: 'paper',
    content: '本案紙本來文已登錄，擬陳閱後存查。',
    decisionLevel: '二層決行（主任）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'paper-handle',
    name: '紙本來文陳核',
    scenario: 'paper',
    content: '本案紙本來文擬依規定辦理，陳請核示。',
    decisionLevel: '一層決行（校長）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'paper-huiban',
    name: '紙本來文會辦',
    scenario: 'paper',
    content: '本案紙本來文擬敬會{單位}表示意見後，再陳請核示。',
    decisionLevel: '二層決行（主任）',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'create-general',
    name: '自創簽請核示',
    scenario: 'create',
    content: '為辦理「{主旨}」相關事宜，擬依計畫推動執行，陳請核示。',
    decisionLevel: '一層決行（校長）',
    filingCode: '',
    builtin: true
  })
]);

/**
 * 依情境 ID 取得情境中文名稱
 */
export function getScenarioLabel(scenarioId = '') {
  const found = SIGN_SCENARIOS.find((s) => s.id === String(scenarioId || '').trim());
  return found ? found.label : '';
}

/**
 * 依情境分組篩選範本（'all' 回傳全部；指定情境則回傳該情境的範本）
 */
export function filterTemplatesByScenario(templates = [], scenarioId = 'all') {
  const list = Array.isArray(templates) ? templates : [];
  const target = String(scenarioId || 'all').trim();
  if (!target || target === 'all' || !VALID_SCENARIO_IDS.has(target)) {
    return list;
  }
  return list.filter((t) => t?.scenario === target);
}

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

  const scenarioRaw = String(input.scenario || '').trim();
  const scenario = VALID_SCENARIO_IDS.has(scenarioRaw) ? scenarioRaw : '';

  return {
    id,
    name,
    scenario,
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
 * v4.0 第三段：主任會辦／核稿常用意見範本（白話公務用語，分「會辦」「核稿」兩組）
 * 嚴格只填不送，不做任何自動傳送或簽章動作。
 */
export const STORAGE_KEY_DIRECTOR_TEMPLATES = 'nspsDirectorOpinionTemplates';

export const DIRECTOR_OPINION_GROUPS = Object.freeze([
  Object.freeze({ id: 'countersign', label: '會辦', desc: '受會公文表示處室意見' }),
  Object.freeze({ id: 'review', label: '核稿', desc: '主管核稿與批示決行意見' })
]);

const VALID_DIRECTOR_GROUP_IDS = new Set(DIRECTOR_OPINION_GROUPS.map((g) => g.id));

export const BUILTIN_DIRECTOR_OPINIONS = Object.freeze([
  Object.freeze({
    id: 'dir-agree',
    name: '同意辦理',
    group: 'countersign',
    content: '同意辦理。',
    decisionLevel: '',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'dir-follow-rules',
    name: '請依規定辦理',
    group: 'countersign',
    content: '請依規定辦理。',
    decisionLevel: '',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'dir-countersign-units',
    name: '請會相關處室',
    group: 'countersign',
    content: '請會相關處室表示意見。',
    decisionLevel: '',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'dir-as-proposed',
    name: '如擬',
    group: 'review',
    content: '如擬。',
    decisionLevel: '',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'dir-after-approval',
    name: '陳核後辦理',
    group: 'review',
    content: '陳核後辦理。',
    decisionLevel: '',
    filingCode: '',
    builtin: true
  }),
  Object.freeze({
    id: 'dir-file',
    name: '存查',
    group: 'review',
    content: '存查。',
    decisionLevel: '',
    filingCode: '',
    builtin: true
  })
]);

const BUILTIN_DIRECTOR_ID_SET = new Set(BUILTIN_DIRECTOR_OPINIONS.map((t) => t.id));

function normalizeCustomDirectorOpinion(input) {
  if (!input || typeof input !== 'object') return null;
  const name = String(input.name || '').trim();
  const content = String(input.content || '').trim();
  if (!name || !content) return null;

  const rawId = String(input.id || '').trim();
  const id =
    rawId && !BUILTIN_DIRECTOR_ID_SET.has(rawId)
      ? rawId
      : `custom-dir-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const rawGroup = String(input.group || '').trim();
  const group = VALID_DIRECTOR_GROUP_IDS.has(rawGroup) ? rawGroup : 'countersign';

  return {
    id,
    name,
    group,
    content,
    decisionLevel: '',
    filingCode: '',
    builtin: false
  };
}

/**
 * 取得完整主任意見範本（內建 6 項＋使用者自訂項目，互不覆蓋）
 * @param {Array<Record<string, any>>} [customList]
 */
export function getDirectorOpinions(customList = []) {
  const builtins = BUILTIN_DIRECTOR_OPINIONS.map((t) => ({ ...t }));
  const seen = new Set(builtins.map((t) => t.id));
  const customs = [];

  if (Array.isArray(customList)) {
    for (const raw of customList) {
      const normalized = normalizeCustomDirectorOpinion(raw);
      if (!normalized || seen.has(normalized.id)) continue;
      seen.add(normalized.id);
      customs.push(normalized);
    }
  }
  return [...builtins, ...customs];
}

/**
 * 依主任分組篩選（all / countersign / review）
 */
export function filterDirectorOpinionsByGroup(list = [], groupId = 'all') {
  const all = Array.isArray(list) ? list : [];
  const g = String(groupId || 'all').trim();
  if (!g || g === 'all') return all.map((t) => ({ ...t }));
  return all.filter((t) => t?.group === g).map((t) => ({ ...t }));
}

/**
 * 新增或更新使用者自訂主任意見（不更動內建 6 項）
 */
export function upsertDirectorOpinion(customList = [], draft = {}) {
  const existing = Array.isArray(customList)
    ? customList.map(normalizeCustomDirectorOpinion).filter(Boolean)
    : [];
  const normalized = normalizeCustomDirectorOpinion(draft);
  if (!normalized) {
    return { ok: false, opinions: existing, error: '請填寫主任意見名稱與內容。' };
  }
  const idx = existing.findIndex((t) => t.id === normalized.id);
  const next = [...existing];
  if (idx >= 0) next[idx] = normalized;
  else next.push(normalized);
  return { ok: true, opinions: next, saved: normalized };
}

/**
 * 刪除使用者自訂主任意見（內建項目受保護不可刪除）
 */
export function deleteDirectorOpinion(customList = [], id = '') {
  const targetId = String(id || '').trim();
  const existing = Array.isArray(customList)
    ? customList.map(normalizeCustomDirectorOpinion).filter(Boolean)
    : [];
  if (!targetId || BUILTIN_DIRECTOR_ID_SET.has(targetId)) {
    return { ok: false, opinions: existing, error: '內建主任意見無法刪除。' };
  }
  const next = existing.filter((t) => t.id !== targetId);
  if (next.length === existing.length) {
    return { ok: false, opinions: existing, error: '找不到要刪除的自訂主任意見。' };
  }
  return { ok: true, opinions: next };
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
