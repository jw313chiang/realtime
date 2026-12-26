import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  STORAGE_KEY_DIRECTOR_TEMPLATES,
  DIRECTOR_OPINION_GROUPS,
  BUILTIN_DIRECTOR_OPINIONS,
  getDirectorOpinions,
  filterDirectorOpinionsByGroup,
  upsertDirectorOpinion,
  deleteDirectorOpinion
} from '../extension/lib/sign-templates.js';

import { getRowActionConfig } from '../extension/lib/odis-inline-actions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const FORBIDDEN_CDN_RE =
  /(?:cdn\.tailwindcss|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare|fonts\.googleapis|fonts\.gstatic|esm\.sh|gstatic\.com\/antigravity)/i;

test('v4.0 第三段主任意見範本：內建 6 項白話意見分「會辦」「核稿」兩組，可自訂增刪且保護內建', () => {
  assert.equal(STORAGE_KEY_DIRECTOR_TEMPLATES, 'nspsDirectorOpinionTemplates');
  assert.deepEqual(
    DIRECTOR_OPINION_GROUPS.map((g) => g.label),
    ['會辦', '核稿']
  );

  assert.equal(BUILTIN_DIRECTOR_OPINIONS.length, 6);
  const names = BUILTIN_DIRECTOR_OPINIONS.map((o) => o.name);
  for (const expected of ['如擬', '同意辦理', '請依規定辦理', '請會相關處室', '陳核後辦理', '存查']) {
    assert.ok(names.includes(expected), `內建主任意見應包含「${expected}」`);
  }

  const countersignList = filterDirectorOpinionsByGroup(BUILTIN_DIRECTOR_OPINIONS, 'countersign');
  const reviewList = filterDirectorOpinionsByGroup(BUILTIN_DIRECTOR_OPINIONS, 'review');
  assert.equal(countersignList.length, 3);
  assert.equal(reviewList.length, 3);

  // 自訂新增、合併與刪除
  const added = upsertDirectorOpinion([], {
    name: '請補強佐證',
    group: 'countersign',
    content: '請補強經費佐證後再陳核。'
  });
  assert.equal(added.ok, true);
  assert.equal(added.opinions.length, 1);

  const merged = getDirectorOpinions(added.opinions);
  assert.equal(merged.length, 7);
  assert.equal(merged.filter((o) => !o.builtin).length, 1);

  // 內建不可刪除
  const delBuiltin = deleteDirectorOpinion(added.opinions, 'dir-as-proposed');
  assert.equal(delBuiltin.ok, false);

  // 自訂可刪除
  const delCustom = deleteDirectorOpinion(added.opinions, added.saved.id);
  assert.equal(delCustom.ok, true);
  assert.equal(delCustom.opinions.length, 0);
});

test('v4.0 第三段受會公文頁籤「會辦」按鈕：僅於受會公文頁出現，其餘分頁與僅轉寄列皆不出現', () => {
  const supportActs = getRowActionConfig({ isCommitPage: false, isSupportPage: true });
  assert.deepEqual(
    supportActs.map((a) => a.key),
    ['bulletin', 'forward', 'sign', 'countersign']
  );
  assert.equal(supportActs.find((a) => a.key === 'countersign').label, '會辦');

  const workActs = getRowActionConfig({ isCommitPage: false, isSupportPage: false });
  assert.equal(workActs.some((a) => a.key === 'countersign'), false);

  const commitActs = getRowActionConfig({ isCommitPage: true, isSupportPage: false });
  assert.equal(commitActs.some((a) => a.key === 'countersign'), false);

  const forwardOnlyActs = getRowActionConfig({ isCommitPage: false, isSupportPage: true, onlyForward: true });
  assert.deepEqual(
    forwardOnlyActs.map((a) => a.key),
    ['forward']
  );
});

test('v4.0 第三段靜態合規：只填不送、無自動傳送選項、不碰 PIN、零 CDN、無 debugger 且語法合法', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'extension/manifest.json'), 'utf8'));
  assert.equal(manifest.permissions.includes('debugger'), false);

  const edmsPanel = fs.readFileSync(path.join(rootDir, 'extension/content/edms-sign-panel.js'), 'utf8');
  const odisUi = fs.readFileSync(path.join(rootDir, 'extension/content/odis-inline-ui.js'), 'utf8');
  const signTpl = fs.readFileSync(path.join(rootDir, 'extension/lib/sign-templates.js'), 'utf8');

  assert.ok(edmsPanel.includes('director-section') && edmsPanel.includes('主任會辦／核稿'), '編輯器簽辦面板應包含主任分組頁籤');
  assert.ok(edmsPanel.includes("hint.mode === 'director'"), '編輯器應支援從受會頁會辦按鈕自動切入主任頁籤');
  assert.ok(odisUi.includes('USER_LIST_WORK_Support\\.aspx') && odisUi.includes("act.key === 'countersign'"), '受會公文頁應內嵌會辦按鈕');
  assert.doesNotMatch(edmsPanel, /填入後自動傳送|autoSendAfterFill/, '不可存在填入後自動傳送選項');
  assert.doesNotMatch(edmsPanel, /\.click\s*\(/, '編輯器面板不可自動呼叫 .click()');

  for (const [name, src] of [
    ['edms-sign-panel.js', edmsPanel],
    ['odis-inline-ui.js', odisUi],
    ['sign-templates.js', signTpl]
  ]) {
    assert.doesNotMatch(src, FORBIDDEN_CDN_RE, `${name} 不得引用外部 CDN`);
    assert.doesNotMatch(src, /\bfetch\s*\(/, `${name} 不得呼叫 fetch 連網`);
    assert.doesNotMatch(src, /\bdocument\.cookie\b/, `${name} 不得讀取 cookie`);
  }

  for (const rel of [
    'extension/lib/sign-templates.js',
    'extension/lib/odis-inline-actions.js',
    'extension/content/odis-inline-ui.js',
    'extension/content/edms-sign-panel.js'
  ]) {
    execFileSync(process.execPath, ['--check', path.join(rootDir, rel)], { stdio: 'pipe' });
  }
});
