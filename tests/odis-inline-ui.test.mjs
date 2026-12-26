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
  isForwardOnlyActionMenu,
  getRowActionConfig,
  buildInlineBulletinText,
  formatDocListForCopy,
  buildArchiveSummaryTxt
} from '../extension/lib/odis-inline-actions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const FORBIDDEN_CDN_RE =
  /(?:cdn\.tailwindcss|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare|fonts\.googleapis|fonts\.gstatic|esm\.sh|gstatic\.com\/antigravity)/i;

test('v3.8.0 表格內嵌按鈕配置：存檔僅於決行公文頁出現，按鈕統一為貼網並取消精簡切換', () => {
  assert.equal(STORAGE_KEY_INLINE_PREFS, 'nspsOdisInlinePrefs');
  assert.equal(STORAGE_KEY_PENDING_SIGN_HINT, 'nspsPendingSignHint');
  assert.deepEqual(normalizeInlinePrefs(), { hidden: false, compact: false });

  // 一般分頁（主辦／受會／會核）：貼網、轉寄、簽辦（不含存檔）
  const normalActs = getRowActionConfig({ isCommitPage: false });
  assert.deepEqual(
    normalActs.map((a) => a.key),
    ['bulletin', 'forward', 'sign']
  );
  assert.equal(normalActs.find((a) => a.key === 'bulletin').label, '貼網');

  // 決行公文頁（Commit）：貼網、存檔、轉寄、歸檔（開啟二次確認）
  const commitActs = getRowActionConfig({ isCommitPage: true });
  assert.deepEqual(
    commitActs.map((a) => a.key),
    ['bulletin', 'save', 'forward', 'archive']
  );
  assert.equal(commitActs.find((a) => a.key === 'bulletin').label, '貼網');
  assert.equal(commitActs.find((a) => a.key === 'save').label, '存檔');
  assert.equal(commitActs.find((a) => a.key === 'archive').label, '歸檔');

  // 僅含「承辦資訊」「併辦/彙辦」兩項處理選單的公文：只保留「轉寄」按鈕
  assert.equal(isForwardOnlyActionMenu(['處理', '承辦資訊', '併辦/彙辦']), true);
  assert.equal(isForwardOnlyActionMenu(['承辦資訊', '併辦/彙辦', '公文內容', '銷號']), false);
  assert.equal(isForwardOnlyActionMenu(['退分', '併辦/彙辦', '簽核流程', '紙本簽核']), false);
  const forwardOnlyActs = getRowActionConfig({ isCommitPage: false, onlyForward: true });
  assert.deepEqual(
    forwardOnlyActs.map((a) => a.key),
    ['forward']
  );
  assert.equal(forwardOnlyActs[0].label, '轉寄');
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
  assert.equal(inlineUiSrc.includes('nsps-pill-ver'), false, '四個分頁工具條尾端不應顯示版本號');
  assert.equal(inlineUiSrc.includes('切精簡'), false, '四個分頁工具條應已取消完整／精簡切換按鈕');
  assert.ok(inlineUiSrc.includes('BULLETIN_EXTRACT_PREPARE'), '貼網按鈕應串接開啟公文並自動擷取完整內容與附件');
  assert.ok(inlineUiSrc.includes('openForwardModal') && inlineUiSrc.includes('FORWARD_FETCH_DOC_PREPARE'), '轉寄按鈕應開啟頁內預覽與群組選擇視窗並支援按需補抓完整公文');

  const bgSrc = fs.readFileSync(path.join(rootDir, 'extension/background.js'), 'utf8');
  assert.ok(bgSrc.includes('BULLETIN_EXTRACT_PREPARE') && bgSrc.includes('scheduleBulletinPageExtract'), 'background.js 應於公文分頁載入完成後執行整頁多框架擷取');
  assert.ok(bgSrc.includes('FORWARD_FETCH_DOC_PREPARE') && bgSrc.includes('extractForwardSummaryInFrame'), 'background.js 應支援轉寄按需背景補抓完整公文摘要與附件清單');
  assert.ok(bgSrc.includes('isCyhgDocUrl') && bgSrc.includes('strictDocOnly: true'), '貼網擷取應嚴格限定嘉義縣公文網域並傳遞 strictDocOnly');
  assert.ok(bgSrc.includes('OPEN_SANITIZED_DIAG_TXT') && bgSrc.includes('chrome.downloads.open'), '找不到正確頁面時應匯出去識別化診斷檔並以系統預設文字軟體開啟');

  const sidepanelJs = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.js'), 'utf8');
  assert.ok(sidepanelJs.includes('strictTabOnly') && sidepanelJs.includes('expectedDocDigits'), 'sidepanel 應於貼網模式下嚴格鎖定指定公文分頁並核對文號，不引用其他網頁資料');
  assert.ok(sidepanelJs.includes('abortExtractAndCloseUi') && sidepanelJs.includes('collectSanitizedAbortDiagnostic'), '找不到正確擷取頁面或特徵時應自動去敏診斷、匯出至文字軟體並自動關閉插件視窗');
  assert.ok(sidepanelJs.includes('調整內建簽辦範本（個人微調）'), 'openSignTemplateModal 應支援修改內建範本');
  assert.equal(sidepanelJs.includes("mode === 'edit' && template && !template.builtin"), false, '不可阻擋內建範本修改');

  const edmsPanelSrc = fs.readFileSync(path.join(rootDir, 'extension/content/edms-sign-panel.js'), 'utf8');
  assert.ok(edmsPanelSrc.includes('consumePendingSignHint'), '編輯器面板應能讀取清單頁簽辦引導並自動展開推薦範本');
});
