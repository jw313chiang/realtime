import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import {
  BUILTIN_SIGN_TEMPLATES,
  SIGN_SCENARIOS,
  OFFICIAL_EDITOR_STEPS,
  OFFICIAL_LIST_GUIDES,
  OFFICIAL_EXCEPTION_GUIDES,
  SCHOOL_FILING_REFERENCES,
  RETENTION_YEAR_OPTIONS,
  getTemplates,
  filterTemplatesByScenario,
  getScenarioLabel,
  upsertFilingPreset,
  resolveTemplateFiling
} from '../extension/lib/sign-templates.js';

import {
  DEFAULT_SIGN_KEYWORD_RULES,
  recommendTemplateBySubject,
  upsertKeywordRule
} from '../extension/lib/sign-recommender.js';

import {
  STORAGE_KEY_DECISION_OPINIONS,
  extractDocNoAndOpinionFromText,
  extractNumberedSignerOpinions,
  extractSignRecordsByTimeBlocks,
  isSignerHeaderLine,
  normalizeUnitOpinions,
  normalizeSubjectBrief,
  isExactRuNiOpinion,
  isPureRuNiRecord,
  upsertOpinionCache,
  enrichOpinionCacheSubjects,
  normalizeOpinionCache
} from '../extension/lib/decision-opinion-cache.js';

const rootDir = process.cwd();

test('v4.0 四情境分組：每情境含 2-3 個白話範本、保留既有與自訂範本、不編造檔號且可綁個人檔號', () => {
  assert.deepEqual(
    SIGN_SCENARIOS.map((s) => s.label),
    ['來文存查', '來文函復', '紙本來文', '自創簽稿']
  );

  // 既有 6 種內建範本完整保留不覆蓋
  for (const legacyId of ['chenhe-general', 'chenhe-budget', 'huiban', 'cuncha', 'zhuanzhi', 'reply-deadline']) {
    assert.ok(
      BUILTIN_SIGN_TEMPLATES.some((t) => t.id === legacyId),
      `既有內建範本 ${legacyId} 必須保留`
    );
  }

  // 每情境 2-3 個白話範本，且一律不預先編造檔號
  for (const scen of SIGN_SCENARIOS) {
    const group = filterTemplatesByScenario(BUILTIN_SIGN_TEMPLATES, scen.id);
    assert.ok(
      group.length >= 2 && group.length <= 3,
      `情境「${scen.label}」應有 2-3 個內建範本，實際為 ${group.length}`
    );
    for (const tpl of group) {
      assert.equal(tpl.filingCode, '', `${tpl.name} 不得預先編造檔號分類`);
      assert.doesNotMatch(tpl.content, /(?:鈞座|鈞核|謹陳鈞長|敬祈鑒核)/, `${tpl.name} 應採白話禮貌用語`);
    }
  }

  // 既有自訂範本不覆蓋，且情境範本可綁定個人檔號對照
  const merged = getTemplates([
    { id: 'custom-mine', name: '我的自訂', content: '本案依規定辦理。', decisionLevel: '二層決行（主任）' }
  ]);
  assert.ok(merged.some((t) => t.id === 'custom-mine' && !t.builtin), '自訂範本必須保留');

  const presets = upsertFilingPreset({}, 'paper-handle', { filingCode: '020105', retentionYears: '5年' });
  const paperTpl = merged.find((t) => t.id === 'paper-handle');
  const resolved = resolveTemplateFiling(paperTpl, presets);
  assert.equal(resolved.filingCode, '020105');
  assert.equal(resolved.retentionYears, '5年');
});

test('v4.0 關鍵字推薦支援指定情境（含紙本來文與自創簽稿）', () => {
  const templates = getTemplates();

  const paperRec = recommendTemplateBySubject('檢送紙本來文一份請查照辦理', templates, DEFAULT_SIGN_KEYWORD_RULES);
  assert.equal(paperRec.matched, true);
  assert.equal(paperRec.scenario, 'paper');
  assert.equal(paperRec.scenarioLabel, '紙本來文');
  assert.equal(paperRec.template.id, 'paper-handle');

  const customRuleRes = upsertKeywordRule(DEFAULT_SIGN_KEYWORD_RULES, {
    name: '自訂函復規則',
    scenario: 'reply',
    keywords: ['調查表'],
    templateId: 'reply-survey',
    filingCode: '040201'
  });
  assert.equal(customRuleRes.ok, true);
  const replyRec = recommendTemplateBySubject('請填報本學期特教資源調查表', templates, customRuleRes.rules);
  assert.equal(replyRec.matched, true);
  assert.equal(replyRec.scenario, 'reply');
  assert.equal(replyRec.scenarioLabel, getScenarioLabel('reply'));
  assert.equal(replyRec.filingCode, '040201');
});

test('v4.0 官方步驟引導與 5 項例外引導卡內容完整且純手動提示', () => {
  assert.deepEqual(
    OFFICIAL_EDITOR_STEPS.map((s) => s.label),
    ['簽', '繕打', '儲存', '傳送', '憑證 PIN', '確定']
  );
  for (const step of OFFICIAL_EDITOR_STEPS) {
    assert.equal(step.manualOnly, true, `步驟「${step.label}」必須標記純手動引導`);
  }

  assert.ok(OFFICIAL_LIST_GUIDES.work.text.includes('開啟公文') && OFFICIAL_LIST_GUIDES.work.text.includes('簽辦'));
  assert.ok(
    OFFICIAL_LIST_GUIDES.commit.text.includes('傳送至下一關') &&
      OFFICIAL_LIST_GUIDES.commit.text.includes('看批示') &&
      OFFICIAL_LIST_GUIDES.commit.text.includes('傳送歸檔') &&
      OFFICIAL_LIST_GUIDES.commit.text.includes('PIN')
  );

  const combined = OFFICIAL_EXCEPTION_GUIDES.map((g) => `${g.title} ${g.path} ${g.detail}`).join('\n');
  assert.ok(combined.includes('作業 > 傳送取回作業'), '例外卡應包含取回作業路徑');
  assert.ok(combined.includes('取消決行'), '例外卡應包含取消決行');
  assert.ok(combined.includes('分類號修正') && combined.includes('檔號'), '例外卡應包含分類號修正');
  assert.ok(combined.includes('檔管退件處理'), '例外卡應包含檔管退件處理');
  assert.ok(combined.includes('查詢 > 承辦公文查詢'), '例外卡應包含查詢歸檔後公文路徑');
});

test('v4.0 第一段靜態合規：編輯器與清單頁引導就位、語法合法、只填不送、不碰 PIN 且零 CDN', () => {
  const edmsPanel = fs.readFileSync(path.join(rootDir, 'extension/content/edms-sign-panel.js'), 'utf8');
  const odisInline = fs.readFileSync(path.join(rootDir, 'extension/content/odis-inline-ui.js'), 'utf8');

  assert.ok(edmsPanel.includes('step-guide-box'), '編輯器面板應包含官方步驟引導進度條');
  assert.ok(edmsPanel.includes('scenario-tabs'), '編輯器面板應包含四情境分組切換列');
  assert.ok(edmsPanel.includes('exception-card'), '編輯器面板應包含例外處理引導卡');
  assert.ok(odisInline.includes('nsps-odis-flow-guide'), '清單頁應包含步驟引導膠囊');
  assert.ok(odisInline.includes('傳送至下一關 → 看批示 → 傳送歸檔 → PIN'), '決行頁應顯示官方歸檔引導');

  for (const [name, src] of [
    ['edms-sign-panel.js', edmsPanel],
    ['odis-inline-ui.js', odisInline]
  ]) {
    assert.doesNotMatch(src, /https?:\/\/(?:cdn|unpkg|jsdelivr|fonts\.googleapis)/i, `${name} 不可使用外部 CDN`);
    assert.doesNotMatch(src, /\bfetch\s*\(/, `${name} 不可呼叫 fetch 連網`);
    assert.doesNotMatch(src, /\bchrome\.debugger\b/, `${name} 不可使用 debugger`);
  }

  for (const rel of [
    'extension/lib/sign-templates.js',
    'extension/lib/sign-recommender.js',
    'extension/content/edms-sign-panel.js',
    'extension/content/odis-inline-ui.js',
    'extension/sidepanel.js'
  ]) {
    execFileSync(process.execPath, ['--check', path.join(rootDir, rel)], { stdio: 'pipe' });
  }
});

test('v4.0 學校一般公文書單位與檔號參考表：涵蓋主要處室且側邊欄與編輯器皆支援彈性帶入與自改', () => {
  const units = SCHOOL_FILING_REFERENCES.map((g) => g.unit);
  for (const u of ['教務處', '學務處', '總務處', '輔導室', '人事室', '會計室']) {
    assert.ok(units.includes(u), `學校檔號參考表應涵蓋 ${u}`);
  }
  assert.ok(RETENTION_YEAR_OPTIONS.includes('3年') && RETENTION_YEAR_OPTIONS.includes('永久'));

  const edmsPanel = fs.readFileSync(path.join(rootDir, 'extension/content/edms-sign-panel.js'), 'utf8');
  const sidepanelHtml = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.html'), 'utf8');
  assert.ok(edmsPanel.includes('select-filing-ref'), '編輯器面板應包含學校一般公文單位／檔號參考選單');
  assert.ok(sidepanelHtml.includes('select-sign-filing-ref'), '側邊欄範本視窗應包含學校一般公文單位／檔號參考選單');
  assert.ok(sidepanelHtml.includes('input-sign-retention'), '側邊欄範本視窗應包含保存年限彈性調整欄位');
});

test('v4.0 最高決策者與各級單位批示（統整意見）本機快取：精準擷取、嚴格整句如擬與自動過期清理', () => {
  assert.equal(STORAGE_KEY_DECISION_OPINIONS, 'nspsDecisionOpinionCache');
  const extracted = extractDocNoAndOpinionFromText(
    '文號1150006198 檔案 開新檔案',
    '文件資訊：決行\n會計主任：請依來文指：業務費項目反針孔偵測器4000元勿納入採購。\n校長：如擬\n統整意見：如擬 文稿總管 簽核紀錄'
  );
  assert.equal(extracted.docNo, '1150006198');
  assert.equal(extracted.opinion, '如擬');
  assert.ok(extracted.unitOpinions.some((u) => u.unit === '會計主任' && u.opinion.includes('反針孔偵測器')));
  assert.ok(extracted.unitOpinions.some((u) => u.unit === '校長' && u.opinion === '如擬'));
  assert.equal(isExactRuNiOpinion(extracted.opinion), true);
  assert.equal(isExactRuNiOpinion('如擬，請加強宣導'), false);

  // 嚴格排除「統整意見：」標籤雜訊並去重
  const filteredUnits = normalizeUnitOpinions([
    { unit: '統整意見：', opinion: '統整意見：' },
    { unit: '簽核紀錄', opinion: '意見：' },
    { unit: '會計主任：', opinion: '請依來文指：業務費項目反針孔偵測器4000元勿納入採購' },
    { unit: '會計主任', opinion: '請依來文指：業務費項目反針孔偵測器4000元勿納入採購' },
    { unit: '校長', opinion: '如擬' }
  ]);
  assert.equal(filteredUnits.length, 2);
  assert.equal(filteredUnits[0].unit, '會計主任');
  assert.equal(filteredUnits[1].unit, '校長');

  // 模擬 6198：統整意見只顯示會計主任、簽核紀錄（無冒號）另有校長「如擬」，兩者須並存且校長置頂
  const extracted6198 = extractDocNoAndOpinionFromText(
    '文號1150006198',
    '統整意見：請依來文指：業務費項目反針孔偵測器4000元勿納入採購\n會計主任 王小明 115/12/23 16:30 請依來文指：業務費項目反針孔偵測器4000元勿納入採購\n校長 陳大明 115/12/23 17:46 如擬'
  );
  assert.equal(extracted6198.unitOpinions[0].unit, '校長');
  assert.equal(extracted6198.unitOpinions[0].opinion, '如擬');
  assert.ok(extracted6198.unitOpinions.some((u) => u.unit === '會計主任' && u.opinion.includes('反針孔偵測器')));

  // 模擬 RadSlidingZone_Right「時間:」分段簽核紀錄＋兩筆統整意見
  const timeBlockText = [
    '統整意見：請依來文指：業務費項目反針孔偵測器4000元勿納入採購',
    '統整意見：如擬',
    '簽核紀錄',
    '時間: 115/12/23 16:30',
    '會計主任 林小明',
    '意見：請依來文指：業務費項目反針孔偵測器4000元勿納入採購',
    '時間: 115/12/23 17:46',
    '校長 陳大明',
    '意見：如擬'
  ].join('\n');
  const byTime = extractSignRecordsByTimeBlocks(timeBlockText);
  assert.equal(byTime.length, 2);
  assert.equal(byTime[0].unit, '會計主任');
  assert.equal(byTime[1].unit, '校長');
  assert.equal(byTime[1].opinion, '如擬');

  const multiConsolidated = extractDocNoAndOpinionFromText('文號1150006198', timeBlockText);
  assert.equal(multiConsolidated.consolidatedOpinions.length, 2);
  assert.equal(multiConsolidated.unitOpinions[0].unit, '校長');
  assert.equal(multiConsolidated.unitOpinions[0].opinion, '如擬');

  // 模擬嘉義縣統整意見編號簽辦人實機格式（剝除學校與姓名，並剝除「統整意見：」前綴不重複）
  const numberedRealText = [
    '統整意見：',
    '2.嘉義縣太保市南新國民小學會計室會計主任 王小明：115/12/23 17:02',
    '統整意見：請依來文指：業務費項目反針孔偵測器4000元勿納入採購',
    '3.嘉義縣太保市南新國民小學校長室校長 陳大明：115/12/23 17:46',
    '統整意見：如擬'
  ].join('\n');
  assert.equal(isSignerHeaderLine('2.嘉義縣太保市南新國民小學會計室會計主任 王小明：115/12/23 17:02'), true);
  const numberedParsed = extractNumberedSignerOpinions(numberedRealText);
  assert.equal(numberedParsed.length, 2);
  assert.equal(numberedParsed[0].unit, '會計主任');
  assert.equal(numberedParsed[0].opinion, '請依來文指：業務費項目反針孔偵測器4000元勿納入採購');
  assert.equal(numberedParsed[1].unit, '校長');
  assert.equal(numberedParsed[1].opinion, '如擬');

  const full6198 = extractDocNoAndOpinionFromText('文號1150006198', numberedRealText);
  assert.equal(full6198.unitOpinions.length, 2);
  assert.equal(full6198.unitOpinions[0].unit, '校長');
  assert.equal(full6198.unitOpinions[0].opinion, '如擬');
  assert.equal(full6198.unitOpinions[1].unit, '會計主任');
  assert.equal(full6198.unitOpinions.some((u) => isSignerHeaderLine(u.opinion)), false);

  const now = 1_700_000_000_000;
  const { changed, cache } = upsertOpinionCache(
    {},
    extracted.docNo,
    extracted.opinion,
    now,
    extracted.unitOpinions,
    '主旨：函轉教育部「監視器裝設需求專案」補助經費核定案，請查照辦理。'
  );
  assert.equal(changed, true);
  assert.equal(cache['1150006198'].opinion, '如擬');
  assert.equal(cache['1150006198'].unitOpinions.length >= 2, true);
  assert.ok(cache['1150006198'].subject.includes('監視器裝設需求專案'));
  assert.equal(cache['1150006198'].subject.startsWith('主旨'), false);
  assert.equal(
    normalizeSubjectBrief('主旨：檢送本縣115學年度防災演練實施計畫一份，請查照辦理。'),
    '檢送本縣115學年度防災演練實施計畫一份，請查照辦理。'
  );

  // 補齊舊快取缺失的主旨重點，且不新增無批示的文號
  const oldCacheNoSub = upsertOpinionCache({}, '1150006174', '如擬', now, [{ unit: '校長', opinion: '如擬' }]).cache;
  assert.equal(oldCacheNoSub['1150006174'].subject, '');
  const enriched = enrichOpinionCacheSubjects(
    oldCacheNoSub,
    {
      '1150006174': '函轉教育部有關學校租賃場地適用性別平等教育法規定，請查照。',
      '1150009999': '未快取批示的公文不應被新增'
    },
    now
  );
  assert.equal(enriched.changed, true);
  assert.ok(enriched.cache['1150006174'].subject.includes('學校租賃場地'));
  assert.equal(enriched.cache['1150009999'], undefined);

  // 確認 isPureRuNiRecord：若任一級簽辦單位（如會計主任）另有實質指示，不得標記為純「如擬」
  assert.equal(isPureRuNiRecord(cache['1150006198']), false);
  assert.equal(isPureRuNiRecord(enriched.cache['1150006174']), true);

  // 確認側邊欄查批示清單有於文號後顯示主旨重點並使用嚴格純如擬判定
  const sidepanelJs = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.js'), 'utf8');
  assert.ok(sidepanelJs.includes('opinion-cache-subject'), '側邊欄查批示清單應顯示公文主旨重點');
  assert.ok(sidepanelJs.includes('isPureRuNiRecord'), '側邊欄查批示狀態標籤應檢查所有各級意見避免誤標如擬');

  // 超過 30 天自動淘汰
  const cleaned = normalizeOpinionCache(cache, now + 31 * 24 * 60 * 60 * 1000);
  assert.deepEqual(cleaned, {});

  for (const rel of [
    'extension/lib/decision-opinion-cache.js',
    'extension/background.js',
    'extension/content/edms-sign-panel.js',
    'extension/content/odis-inline-ui.js',
    'extension/content/odis-archive-panel.js'
  ]) {
    execFileSync(process.execPath, ['--check', path.join(rootDir, rel)], { stdio: 'pipe' });
  }
});
