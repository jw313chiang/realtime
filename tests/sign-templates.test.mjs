import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  STORAGE_KEY_CUSTOM_SIGN_TEMPLATES,
  BUILTIN_SIGN_TEMPLATES,
  getTemplates,
  renderTemplate,
  renderTemplateText,
  formatRocDate,
  upsertCustomTemplate,
  deleteCustomTemplate
} from '../extension/lib/sign-templates.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

test('簽辦範本模組包含至少 6 種內建範本且不編造檔號分類', () => {
  const templates = getTemplates();
  assert.ok(templates.length >= 6, '內建簽辦範本應至少 6 種');

  const requiredNames = [
    '陳核（一般）',
    '陳核（經費）',
    '會辦',
    '存查',
    '轉知公告',
    '限期回覆'
  ];
  const names = templates.map((t) => t.name);
  for (const reqName of requiredNames) {
    assert.ok(names.includes(reqName), `應包含內建範本：${reqName}`);
  }

  for (const tpl of templates) {
    assert.equal(typeof tpl.id, 'string');
    assert.ok(tpl.id.length > 0, '範本 id 不可為空');
    assert.equal(typeof tpl.name, 'string');
    assert.ok(tpl.name.length > 0, '範本名稱不可為空');
    assert.equal(typeof tpl.content, 'string');
    assert.ok(tpl.content.includes('{主旨}'), `${tpl.name} 擬辦文字應含 {主旨} 變數`);
    assert.ok(tpl.content.includes('{日期}'), `${tpl.name} 擬辦文字應含 {日期} 變數`);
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

test('renderTemplate 正確替換 {主旨}、{日期} 變數並保留未提供變數的佔位符', () => {
  const rendered = renderTemplate('chenhe-general', {
    主旨: '115學年度數位閱讀教師增能研習實施計畫',
    日期: '115年12月25日'
  });
  assert.match(rendered, /115學年度數位閱讀教師增能研習實施計畫/);
  assert.match(rendered, /115年12月25日/);
  assert.doesNotMatch(rendered, /\{主旨\}|\{日期\}/);

  const partial = renderTemplate('zhuanzhi', {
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
