import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { getTemplates } from '../extension/lib/sign-templates.js';
import {
  STORAGE_KEY_SIGN_RULES,
  normalizeKeywordRules,
  upsertKeywordRule,
  deleteKeywordRule,
  recommendTemplateBySubject
} from '../extension/lib/sign-recommender.js';
import { filterArchiveItems, selectOnlyExactRuNi } from '../extension/lib/odis-batch-archive.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const FORBIDDEN_CDN_RE =
  /(?:cdn\.tailwindcss|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare|fonts\.googleapis|fonts\.gstatic|esm\.sh|gstatic\.com\/antigravity)/i;

test('v3.7.0 主旨關鍵字自動推薦：依關鍵字精準推薦範本與個人檔號，未命中不亂猜', () => {
  assert.equal(STORAGE_KEY_SIGN_RULES, 'nspsSignKeywordRules');
  const templates = getTemplates();
  const presets = {
    'chenhe-budget': { filingCode: '050102', retentionYears: '10年' }
  };

  // 經費／補助主旨 -> 推薦陳核（經費）並自動帶入個人檔號對照
  const recBudget = recommendTemplateBySubject(
    '檢送115年度數位學習設備補助經費核銷計畫',
    templates,
    undefined,
    presets
  );
  assert.equal(recBudget.matched, true);
  assert.equal(recBudget.template.id, 'chenhe-budget');
  assert.ok(recBudget.matchedKeywords.includes('補助'));
  assert.ok(recBudget.matchedKeywords.includes('經費'));
  assert.equal(recBudget.filingCode, '050102');
  assert.equal(recBudget.retentionYears, '10年');

  // 研習活動主旨 -> 推薦轉知公告
  const recStudy = recommendTemplateBySubject('115學年度閱讀推動教師增能研習活動', templates);
  assert.equal(recStudy.matched, true);
  assert.equal(recStudy.template.id, 'zhuanzhi');

  // 未命中任何關鍵字 -> 不亂猜
  const recNone = recommendTemplateBySubject('一般行政聯繫事項', templates);
  assert.equal(recNone.matched, false);
  assert.equal(recNone.template, null);

  // 規則 CRUD
  const baseRules = normalizeKeywordRules();
  const added = upsertKeywordRule(baseRules, {
    name: '校外教學類',
    keywords: '校外教學、畢業旅行',
    templateId: 'chenhe-general',
    filingCode: '030401'
  });
  assert.equal(added.ok, true);
  const recCustom = recommendTemplateBySubject('六年級畢業旅行實施計畫', templates, added.rules);
  assert.equal(recCustom.matched, true);
  assert.equal(recCustom.filingCode, '030401');

  const deleted = deleteKeywordRule(added.rules, added.saved.id);
  assert.equal(deleted.ok, true);
  assert.equal(deleted.rules.length, baseRules.length);
});

test('v3.7.0 批次歸檔即時搜尋篩選：支援多關鍵字並確保只勾如擬僅作用於可見列', () => {
  const items = [
    { id: '1', docNo: '1150001', subject: '數位閱讀研習', decisionDate: '115/12/20', decision: '如擬' },
    { id: '2', docNo: '1150002', subject: '校慶採購案', decisionDate: '115/12/21', decision: '如擬' },
    { id: '3', docNo: '1150003', subject: '數位閱讀成果', decisionDate: '115/12/22', decision: '如擬，請補件' }
  ];

  const visible = filterArchiveItems(items, '數位 閱讀');
  assert.deepEqual(
    visible.map((i) => i.id),
    ['1', '3']
  );

  // 只勾如擬套用於可見列 -> 僅勾選 1（不誤勾隱藏的 2，也不誤勾非整句的 3）
  const selected = selectOnlyExactRuNi(visible);
  assert.deepEqual([...selected], ['1']);
});

test('v3.7.0 靜態合規：保留 MIT 署名、零 CDN、不連網且編輯器／清單／側邊欄介面完整', () => {
  const recSrc = fs.readFileSync(path.join(rootDir, 'extension/lib/sign-recommender.js'), 'utf8');
  assert.match(recSrc, /cagoooo\/tw-school-gongwen-autofill/);
  assert.match(recSrc, /MIT License/i);
  assert.doesNotMatch(recSrc, FORBIDDEN_CDN_RE);
  assert.doesNotMatch(recSrc, /\bfetch\s*\(/);

  const edmsPanelSrc = fs.readFileSync(path.join(rootDir, 'extension/content/edms-sign-panel.js'), 'utf8');
  assert.ok(edmsPanelSrc.includes('btn-apply-rec'), '編輯器面板應包含一鍵套用推薦按鈕');
  assert.ok(edmsPanelSrc.includes('btn-send-bulletin'), '編輯器面板應包含原地送校網捷徑按鈕');

  const bgSrc = fs.readFileSync(path.join(rootDir, 'extension/background.js'), 'utf8');
  assert.ok(bgSrc.includes('OPEN_BULLETIN_FROM_EDITOR'), 'background.js 應支援編輯器送校網橋接');

  const odisPanelSrc = fs.readFileSync(path.join(rootDir, 'extension/content/odis-archive-panel.js'), 'utf8');
  assert.ok(odisPanelSrc.includes('input-archive-search'), '批次歸檔核對視窗應包含即時搜尋篩選欄');

  const sidepanelHtml = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.html'), 'utf8');
  for (const id of ['sign-rules-details', 'sign-rules-list', 'btn-save-sign-rule', 'btn-reset-sign-rules']) {
    assert.ok(sidepanelHtml.includes(`id="${id}"`), `sidepanel.html 應包含 #${id}`);
  }
});
