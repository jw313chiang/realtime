import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  STORAGE_KEY_CUSTOM_SIGN_TEMPLATES,
  STORAGE_KEY_SIGN_UNITS,
  STORAGE_KEY_FILING_PRESETS,
  STORAGE_KEY_SIGN_ROLE,
  STORAGE_KEY_BUILTIN_OVERRIDES,
  ROLE_PROFILES,
  DEFAULT_SIGN_UNITS,
  BUILTIN_SIGN_TEMPLATES,
  getTemplates,
  getTemplatesForRole,
  renderTemplate,
  renderTemplateText,
  formatRocDate,
  upsertCustomTemplate,
  deleteCustomTemplate,
  upsertBuiltinOverride,
  normalizeSignUnits,
  formatSelectedUnits,
  normalizeFilingPresets,
  upsertFilingPreset,
  resolveTemplateFiling
} from '../extension/lib/sign-templates.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

test('簽辦範本模組包含至少 6 種白話內建範本且不編造檔號分類', () => {
  const templates = getTemplates();
  assert.ok(templates.length >= 6, '內建簽辦範本應至少 6 種');

  const expectedBuiltinContents = {
    'chenhe-general': '本案擬依來文辦理，陳請核示。',
    'chenhe-budget': '本案所需經費擬由相關預算支應，陳請核示。',
    huiban: '本案擬敬會{單位}表示意見後，再陳請核示。',
    cuncha: '本案擬陳閱後存查。',
    zhuanzhi: '本案擬公告周知，並請相關人員配合辦理。',
    'reply-deadline': '本案擬依限回覆，陳請核示。'
  };

  for (const [id, expectedText] of Object.entries(expectedBuiltinContents)) {
    const found = templates.find((t) => t.id === id);
    assert.ok(found, `應包含內建範本 id：${id}`);
    assert.equal(found.content, expectedText, `${found.name} 擬辦文字應符合白話規格`);
  }

  for (const tpl of templates) {
    assert.equal(typeof tpl.id, 'string');
    assert.ok(tpl.id.length > 0, '範本 id 不可為空');
    assert.equal(typeof tpl.name, 'string');
    assert.ok(tpl.name.length > 0, '範本名稱不可為空');
    assert.equal(typeof tpl.content, 'string');
    assert.ok(tpl.content.length > 0, `${tpl.name} 擬辦文字不可為空`);
    assert.equal(typeof tpl.decisionLevel, 'string');
    assert.ok(tpl.decisionLevel.length > 0, `${tpl.name} 應有建議決行層級`);
    assert.equal(tpl.filingCode, '', `${tpl.name} 建議檔號分類應留空，不可編造嘉義縣檔號`);
    assert.equal(tpl.builtin, true);
  }
});

test('getTemplates 回傳淺拷貝且合併使用者自訂範本不汙染內建清單', () => {
  const firstCall = getTemplates();
  firstCall[0].name = '被修改的名稱';
  assert.notEqual(BUILTIN_SIGN_TEMPLATES[0].name, '被修改的名稱');

  const customList = [
    {
      id: 'custom-trip',
      name: '陳核（校外教學）',
      content: '一、本案「{主旨}」（{日期}）擬辦理校外教學活動。\n二、陳請 鈞長核示。',
      decisionLevel: '一層決行（校長）',
      filingCode: '030201'
    }
  ];
  const merged = getTemplates(customList);
  assert.equal(merged.length, BUILTIN_SIGN_TEMPLATES.length + 1);
  const custom = merged.find((t) => t.id === 'custom-trip');
  assert.ok(custom);
  assert.equal(custom.builtin, false);
  assert.equal(custom.filingCode, '030201');
});

test('renderTemplate 正確替換 {主旨}、{日期}、{單位} 變數並保留未提供變數的佔位符', () => {
  assert.equal(renderTemplate('chenhe-general'), '本案擬依來文辦理，陳請核示。');

  const renderedWithVars = renderTemplateText('本案「{主旨}」（{日期}）擬敬會{單位}辦理。', {
    主旨: '115學年度數位閱讀教師增能研習實施計畫',
    日期: '115年12月25日',
    單位: '教務處'
  });
  assert.match(renderedWithVars, /115學年度數位閱讀教師增能研習實施計畫/);
  assert.match(renderedWithVars, /115年12月25日/);
  assert.match(renderedWithVars, /敬會教務處/);
  assert.doesNotMatch(renderedWithVars, /\{主旨\}|\{日期\}|\{單位\}/);

  const partial = renderTemplateText('本案「{主旨}」（{日期}）擬存查。', {
    日期: '115年12月25日'
  });
  assert.match(partial, /\{主旨\}/, '未提供主旨時應保留 {主旨} 佔位符提醒填寫');
  assert.match(partial, /115年12月25日/);

  assert.equal(renderTemplate('non-existent-id', { 主旨: '測試' }), '');
  assert.equal(renderTemplate('', { 主旨: '測試' }), '');

  const customRendered = renderTemplate(
    'custom-1',
    { 主旨: '校慶運動會', 日期: '115年11月10日', 備註: '請各班配合' },
    [
      {
        id: 'custom-1',
        name: '校慶專用',
        content: '主旨：{主旨}｜日期：{日期}｜{備註}',
        decisionLevel: '一層決行（校長）',
        filingCode: ''
      }
    ]
  );
  assert.equal(customRendered, '主旨：校慶運動會｜日期：115年11月10日｜請各班配合');
  assert.equal(renderTemplateText('測試 {空值}', { 空值: '   ' }), '測試 {空值}');
});

test('自訂範本新增、修改、刪除與內建範本保護機制', () => {
  const invalid = upsertCustomTemplate([], { name: '', content: '只有內文' });
  assert.equal(invalid.ok, false);

  const added = upsertCustomTemplate([], {
    name: '會辦（總務處）',
    content: '本案「{主旨}」（{日期}）會請總務處協助採購。',
    decisionLevel: '二層決行（主任）',
    filingCode: ''
  });
  assert.equal(added.ok, true);
  assert.equal(added.templates.length, 1);
  const savedId = added.saved.id;
  assert.equal(added.saved.builtin, false);

  const updated = upsertCustomTemplate(added.templates, {
    id: savedId,
    name: '會辦（總務處修訂）',
    content: '本案「{主旨}」（{日期}）請總務處依採購法辦理。',
    decisionLevel: '一層決行（校長）',
    filingCode: '0501'
  });
  assert.equal(updated.ok, true);
  assert.equal(updated.templates.length, 1);
  assert.equal(updated.saved.id, savedId);
  assert.equal(updated.saved.name, '會辦（總務處修訂）');
  assert.equal(updated.saved.filingCode, '0501');

  const delBuiltin = deleteCustomTemplate(updated.templates, 'chenhe-general');
  assert.equal(delBuiltin.ok, false, '內建範本不應被刪除');
  assert.equal(delBuiltin.templates.length, 1);

  const delCustom = deleteCustomTemplate(updated.templates, savedId);
  assert.equal(delCustom.ok, true);
  assert.equal(delCustom.templates.length, 0);

  assert.equal(formatRocDate(new Date(2026, 11, 25)), '115年12月25日');
  assert.equal(STORAGE_KEY_CUSTOM_SIGN_TEMPLATES, 'nspsCustomSignTemplates');
});

test('簽辦範本檔頭保留 MIT 授權與原作者署名，且 sidepanel 具備必要介面元素與零 CDN', () => {
  const tplSrc = fs.readFileSync(path.join(rootDir, 'extension/lib/sign-templates.js'), 'utf8');
  assert.match(tplSrc, /cagoooo\/tw-school-gongwen-autofill/, '應保留原專案署名');
  assert.match(tplSrc, /MIT License/i, '應保留 MIT 授權聲明');
  assert.doesNotMatch(
    tplSrc,
    /(?:cdn\.tailwindcss|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare|fonts\.googleapis|esm\.sh)/i,
    'sign-templates.js 不得引用外部 CDN'
  );

  const sidepanelHtml = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.html'), 'utf8');
  for (const id of [
    'tab-btn-sign',
    'panel-sign',
    'select-sign-template',
    'sign-template-preview',
    'btn-copy-sign-template',
    'btn-add-sign-template',
    'sign-template-modal'
  ]) {
    assert.ok(sidepanelHtml.includes(`id="${id}"`), `sidepanel.html 應包含 #${id}`);
  }
});

test('會辦「敬會{單位}」變數、可自訂處室清單與個人檔號對照表邏輯', () => {
  const huiban = getTemplates().find((t) => t.id === 'huiban');
  assert.ok(huiban && huiban.content.includes('敬會{單位}'), '會辦範本應包含「敬會{單位}」變數');

  // 勾選多處室時正確代入
  const unitsText = formatSelectedUnits(['教務處', '會計室', '教務處', '  ']);
  assert.equal(unitsText, '教務處、會計室');
  const rendered = renderTemplate('huiban', {
    主旨: '校慶採購案',
    日期: '115年12月25日',
    單位: unitsText
  });
  assert.match(rendered, /敬會教務處、會計室/);

  // 未勾選單位時保留 {單位} 佔位符提醒
  const renderedNoUnit = renderTemplate('huiban', {
    主旨: '校慶採購案',
    日期: '115年12月25日',
    單位: formatSelectedUnits([])
  });
  assert.match(renderedNoUnit, /敬會\{單位\}/);

  // 處室清單正規化與預設回退
  assert.equal(STORAGE_KEY_SIGN_UNITS, 'nspsSignUnits');
  assert.deepEqual(normalizeSignUnits([' 教務處 ', '總務處', '教務處']), ['教務處', '總務處']);
  assert.deepEqual(normalizeSignUnits([]), [...DEFAULT_SIGN_UNITS]);

  // 個人檔號對照表（範本 -> 檔號分類／保存年限）
  assert.equal(STORAGE_KEY_FILING_PRESETS, 'nspsSignFilingPresets');
  const p1 = upsertFilingPreset({}, 'chenhe-general', {
    filingCode: '030201',
    retentionYears: '5年'
  });
  assert.deepEqual(p1['chenhe-general'], { filingCode: '030201', retentionYears: '5年' });

  const resolved = resolveTemplateFiling(
    { id: 'chenhe-general', filingCode: '000000' },
    p1
  );
  assert.deepEqual(resolved, { filingCode: '030201', retentionYears: '5年' });

  // 清空時刪除該筆對照，並回退範本本身 filingCode
  const p2 = upsertFilingPreset(p1, 'chenhe-general', { filingCode: '', retentionYears: '' });
  assert.deepEqual(normalizeFilingPresets(p2), {});
  assert.deepEqual(resolveTemplateFiling({ id: 'chenhe-general', filingCode: '0102' }, p2), {
    filingCode: '0102',
    retentionYears: ''
  });
});

test('v4.1.0 簽辦範本依職務角色彈性切換與內建範本微調覆寫', () => {
  assert.equal(STORAGE_KEY_SIGN_ROLE, 'nspsSignRoleProfile');
  assert.equal(STORAGE_KEY_BUILTIN_OVERRIDES, 'nspsSignBuiltinOverrides');
  assert.ok(ROLE_PROFILES.length >= 4, '應內建至少 4 種職務角色');

  // 切換為處室主任 -> 擬辦用語與會辦決行層級自動依職務調整
  const directorTpls = getTemplatesForRole('director', [], {});
  const dirChenhe = directorTpls.find((t) => t.id === 'chenhe-general');
  const dirHuiban = directorTpls.find((t) => t.id === 'huiban');
  assert.match(dirChenhe.content, /陳請校長核示/);
  assert.equal(dirHuiban.decisionLevel, '一層決行（校長）');

  // 切換為幹事／職員 -> 一般陳核決行層級彈性調整為二層決行（主任）
  const staffTpls = getTemplatesForRole('staff', [], {});
  assert.equal(staffTpls.find((t) => t.id === 'chenhe-general').decisionLevel, '二層決行（主任）');

  // 個人對內建範本彈性微調覆寫（不汙染 BUILTIN_SIGN_TEMPLATES 原始常數）
  const overrides = upsertBuiltinOverride({}, 'cuncha', {
    content: '本案已轉知相關班級，擬存查備參。',
    decisionLevel: '一層決行（校長）',
    filingCode: '020105'
  });
  const overriddenTpls = getTemplatesForRole('section_chief', [], overrides);
  const cuncha = overriddenTpls.find((t) => t.id === 'cuncha');
  assert.equal(cuncha.content, '本案已轉知相關班級，擬存查備參。');
  assert.equal(cuncha.decisionLevel, '一層決行（校長）');
  assert.equal(cuncha.filingCode, '020105');
  assert.equal(cuncha.overridden, true);
  assert.equal(BUILTIN_SIGN_TEMPLATES.find((t) => t.id === 'cuncha').content, '本案擬陳閱後存查。');
});
