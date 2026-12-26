import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  STORAGE_KEY_INLINE_PREFS,
  STORAGE_KEY_PENDING_SIGN_HINT,
  normalizeInlinePrefs,
  mapInlineListHeaders,
  getRowActionConfig,
  buildInlineBulletinText,
  formatDocListForCopy,
  buildArchiveSummaryTxt
} from '../extension/lib/odis-inline-actions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const FORBIDDEN_CDN_RE =
  /(?:cdn\.tailwindcss|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare|fonts\.googleapis|fonts\.gstatic|esm\.sh|gstatic\.com\/antigravity)/i;

test('v3.8.0 表格內嵌按鈕配置：存檔僅於決行公文頁出現，其餘分頁為送校網／轉寄／簽辦', () => {
  assert.equal(STORAGE_KEY_INLINE_PREFS, 'nspsOdisInlinePrefs');
  assert.equal(STORAGE_KEY_PENDING_SIGN_HINT, 'nspsPendingSignHint');
  assert.deepEqual(normalizeInlinePrefs(), { hidden: false, compact: false });

  // 一般分頁（主辦／受會／會核）：不含存檔
  const normalActs = getRowActionConfig({ isCommitPage: false, compact: false });
  assert.deepEqual(
    normalActs.map((a) => a.key),
    ['bulletin', 'forward', 'sign']
  );

  // 決行公文頁（Commit）：送校網、存檔、轉寄、歸檔（開啟二次確認）
  const commitActs = getRowActionConfig({ isCommitPage: true, compact: false });
  assert.deepEqual(
    commitActs.map((a) => a.key),
    ['bulletin', 'save', 'forward', 'archive']
  );

  // 精簡模式隱藏圖示、保留清晰中文短字
  const compactActs = getRowActionConfig({ isCommitPage: true, compact: true });
  assert.equal(compactActs.find((a) => a.key === 'save').label, '存檔');
  assert.equal(compactActs.find((a) => a.key === 'save').icon, '');
  assert.equal(compactActs.find((a) => a.key === 'archive').label, '歸檔');
  const compactNormal = getRowActionConfig({ isCommitPage: false, compact: true });
  assert.equal(compactNormal.find((a) => a.key === 'sign').label, '簽辦');
  assert.equal(compactNormal.find((a) => a.key === 'sign').icon, '');
});

test('v3.8.0 清單表頭對應、複製清單、送校網文字與決行存檔摘要檔', () => {
  const map = mapInlineListHeaders(['檔', '製作', '公文文號', '來文機關', '主旨', '速別']);
  assert.deepEqual(map, { docNoIdx: 2, agencyIdx: 3, subjectIdx: 4, speedIdx: 5 });

  const item = {
    docNo: '1159900301',
    agency: '嘉義縣政府教育處',
    subject: '檢送115學年度數位閱讀研習計畫',
    speed: '速件'
  };

  const bulletinText = buildInlineBulletinText(item);
  assert.match(bulletinText, /發文機關：嘉義縣政府教育處/);
  assert.match(bulletinText, /發文字號：1159900301/);
  assert.match(bulletinText, /主旨：檢送115學年度數位閱讀研習計畫/);

  const tsv = formatDocListForCopy([item]);
  assert.match(tsv, /^公文文號\t來文機關\t主旨\n1159900301\t嘉義縣政府教育處\t檢送115學年度數位閱讀研習計畫$/);

  const summary = buildArchiveSummaryTxt(item, new Date(2026, 11, 25));
  assert.equal(summary.filename, '20261225_1159900301_檢送115學年度數位閱讀研習計畫.txt');
  assert.ok(summary.content.startsWith('\uFEFF'), '摘要檔應含 UTF-8 BOM');
  assert.match(summary.content, /公文文號：1159900301/);
});

test('v3.8.0 靜態合規：manifest 網域限定、MIT 署名、零 CDN、排除歸檔按鈕與編輯器推薦串接', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'extension/manifest.json'), 'utf8'));
  assert.equal(manifest.permissions.includes('debugger'), false);

  const inlineCs = manifest.content_scripts.filter((cs) =>
    cs.js?.includes('content/odis-inline-ui.js')
  );
  assert.equal(inlineCs.length, 1, 'manifest 應註冊 odis-inline-ui.js');
  assert.deepEqual(inlineCs[0].matches, ['https://odiscloud.cyhg.gov.tw/USER/*']);
  assert.equal(inlineCs[0].all_frames, true);

  for (const rel of ['extension/lib/odis-inline-actions.js', 'extension/content/odis-inline-ui.js']) {
    const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.match(src, /cagoooo\/tw-school-gongwen-autofill/);
    assert.match(src, /MIT License/i);
    assert.doesNotMatch(src, FORBIDDEN_CDN_RE);
    assert.doesNotMatch(src, /\bfetch\s*\(/);
    assert.doesNotMatch(src, /\bdocument\.cookie\b/);
  }

  const inlineUiSrc = fs.readFileSync(path.join(rootDir, 'extension/content/odis-inline-ui.js'), 'utf8');
  assert.ok(inlineUiSrc.includes('ibtnNext|傳送至下一關|歸檔'), '簽辦尋找製作圖示時必須嚴格排除歸檔／ibtnNext 按鈕');
  assert.ok(inlineUiSrc.includes('nsps-odis-inline-toolbar'), '應包含頂部工具條');
  assert.ok(inlineUiSrc.includes('/^\\/USER\\//i.test(pathname)'), '應涵蓋 /USER/ 下所有主辦公文／受會／決行／會核分頁');
  assert.ok(inlineUiSrc.includes('不會進入批次歸檔'), '決行頁列內歸檔按鈕應為單筆確認歸檔，不進入批次歸檔視窗');

  const sidepanelJs = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.js'), 'utf8');
  assert.ok(sidepanelJs.includes('調整內建簽辦範本（個人微調）'), 'openSignTemplateModal 應支援修改內建範本');
  assert.equal(sidepanelJs.includes("mode === 'edit' && template && !template.builtin"), false, '不可阻擋內建範本修改');

  const edmsPanelSrc = fs.readFileSync(path.join(rootDir, 'extension/content/edms-sign-panel.js'), 'utf8');
  assert.ok(edmsPanelSrc.includes('consumePendingSignHint'), '編輯器面板應能讀取清單頁簽辦引導並自動展開推薦範本');
});
