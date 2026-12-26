import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  STORAGE_KEY_TASK_HOME_PREFS,
  STORAGE_KEY_ACTIVE_PAGE_STATE,
  TASK_MODES,
  normalizeTaskHomePrefs,
  detectPageBadgeInfo,
  resolveAutoFlowContext,
  getTaskVisibilityMap
} from '../extension/lib/task-home.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const FORBIDDEN_CDN_RE =
  /(?:cdn\.tailwindcss|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare|fonts\.googleapis|fonts\.gstatic|esm\.sh|gstatic\.com\/antigravity)/i;

test('v4.1 頁面辨識徽章：精準辨識主辦／受會／會核／決行（含待歸檔件數），辨識不到顯示「未辨識頁面」不亂猜', () => {
  assert.equal(STORAGE_KEY_TASK_HOME_PREFS, 'nspsTaskHomePrefs');
  assert.equal(STORAGE_KEY_ACTIVE_PAGE_STATE, 'nspsActiveDocPageState');

  const commit = detectPageBadgeInfo({
    pathname: '/USER/USER_LIST_WORK_Commit.aspx',
    pendingArchiveCount: 5
  });
  assert.equal(commit.recognized, true);
  assert.equal(commit.label, '決行公文頁');
  assert.equal(commit.badgeText, '決行公文頁（待歸檔 5 件）');
  assert.equal(commit.pendingArchiveCount, 5);

  const support = detectPageBadgeInfo({ pathname: '/USER/USER_LIST_WORK_Support.aspx' });
  assert.equal(support.recognized, true);
  assert.equal(support.badgeText, '受會公文頁');

  const work = detectPageBadgeInfo({ pathname: '/USER/USER_LIST_WORK_Work.aspx' });
  assert.equal(work.recognized, true);
  assert.equal(work.badgeText, '主辦公文頁');

  const verify = detectPageBadgeInfo({ pathname: '/USER/USER_LIST_WORK_Verify.aspx' });
  assert.equal(verify.recognized, true);
  assert.equal(verify.badgeText, '會核公文頁');

  const editor = detectPageBadgeInfo({ pathname: '/DocEditorHome' });
  assert.equal(editor.recognized, true);
  assert.equal(editor.badgeText, '公文編輯器');

  // 無法辨識的路徑一律顯示「未辨識頁面」，絕不亂猜
  for (const input of [null, {}, { pathname: '' }, { pathname: '/HOME/SYS_MAIN.aspx' }, { pathname: '/random/page' }]) {
    const res = detectPageBadgeInfo(input);
    assert.equal(res.recognized, false);
    assert.equal(res.badgeText, '未辨識頁面');
  }
});

test('v4.1 第二段四頁面自動展開對應區塊：主辦→簽辦、受會→主任會辦、決行→批示＋批次歸檔、編輯器→步驟與範本、未辨識不亂猜', () => {
  assert.deepEqual(normalizeTaskHomePrefs(), { mode: 'auto' });
  assert.deepEqual(normalizeTaskHomePrefs({ mode: 'invalid-mode' }), { mode: 'auto' });

  // 1. 主辦公文頁 → 自動展開簽辦
  const workPage = detectPageBadgeInfo({ pathname: '/USER/USER_LIST_WORK_Work.aspx' });
  const workVis = getTaskVisibilityMap('auto', workPage);
  assert.equal(workVis.mode, 'sign');
  assert.equal(workVis.flowContext.flowKey, 'work_sign');
  assert.match(workVis.flowContext.title, /簽辦/);
  assert.equal(workVis.activeLegacyTab, 'sign');
  assert.equal(workVis.toolboxDefaultOpen, false);
  assert.equal(workVis.settingsDefaultOpen, false);

  // 2. 受會公文頁 → 自動展開主任會辦
  const supportPage = detectPageBadgeInfo({ pathname: '/USER/USER_LIST_WORK_Support.aspx' });
  const supportVis = getTaskVisibilityMap('auto', supportPage);
  assert.equal(supportVis.mode, 'sign');
  assert.equal(supportVis.flowContext.flowKey, 'support_director');
  assert.match(supportVis.flowContext.title, /主任會辦/);
  assert.equal(supportVis.activeLegacyTab, 'sign');

  // 3. 決行公文頁 → 自動展開批示＋批次歸檔（含待歸檔件數）
  const commitPage = detectPageBadgeInfo({ pathname: '/USER/USER_LIST_WORK_Commit.aspx', pendingArchiveCount: 3 });
  const commitVis = getTaskVisibilityMap('auto', commitPage);
  assert.equal(commitVis.mode, 'archive');
  assert.equal(commitVis.flowContext.flowKey, 'commit_archive');
  assert.match(commitVis.flowContext.subtitle, /待歸檔 3 件/);
  assert.equal(commitVis.showArchivePanel, true);
  assert.equal(commitVis.showOpinionsPanel, true);
  assert.equal(commitVis.showLegacyTabs, false);

  // 4. 公文編輯器 → 自動展開步驟進度與範本填入
  const editorPage = detectPageBadgeInfo({ pathname: '/DocEditorHome' });
  const editorVis = getTaskVisibilityMap('auto', editorPage);
  assert.equal(editorVis.mode, 'sign');
  assert.equal(editorVis.flowContext.flowKey, 'editor_steps');
  assert.match(editorVis.flowContext.subtitle, /簽 → 繕打 → 儲存 → 傳送/);
  assert.equal(editorVis.activeLegacyTab, 'sign');

  // 5. 未辨識頁面 → 顯示未辨識提示與手動任務入口，不亂猜
  const unknownPage = detectPageBadgeInfo({ pathname: '/unknown/url' });
  const unknownFlow = resolveAutoFlowContext(unknownPage);
  assert.equal(unknownFlow.flowKey, 'unrecognized');
  assert.equal(unknownFlow.title, '未辨識頁面');
  const unknownVis = getTaskVisibilityMap('auto', unknownPage);
  assert.equal(unknownVis.mode, 'unrecognized');
  assert.equal(unknownVis.showFlowActiveCard, true);
  assert.equal(unknownVis.showLegacyTabs, false);
  assert.equal(unknownVis.showArchivePanel, false);
});

test('v4.1 手動四任務覆寫與「全部顯示」切回舊版面', () => {
  assert.deepEqual(
    TASK_MODES.map((m) => m.label),
    ['我要簽辦', '我要歸檔', '貼校網', '查批示']
  );

  // 即使目前在決行頁，手動點「貼校網」仍覆寫展開貼校網區塊
  const commitPage = detectPageBadgeInfo({ pathname: '/USER/USER_LIST_WORK_Commit.aspx', pendingArchiveCount: 2 });
  const manualBulletin = getTaskVisibilityMap('bulletin', commitPage);
  assert.equal(manualBulletin.isAuto, false);
  assert.equal(manualBulletin.mode, 'bulletin');
  assert.equal(manualBulletin.showCaptureTools, true);
  assert.equal(manualBulletin.activeLegacyTab, 'bulletin');

  // 「全部顯示」切回完整舊版面
  const allVis = getTaskVisibilityMap('all', commitPage);
  assert.equal(allVis.mode, 'all');
  assert.equal(allVis.showFlowActiveCard, false);
  assert.equal(allVis.showCaptureTools, true);
  assert.equal(allVis.showLegacyTabs, true);
  assert.equal(allVis.showArchivePanel, true);
});

test('v4.1 第一／二段靜態合規：三大區塊、狀態列、四任務入口就位，預設收合，零 CDN、無 debugger 且語法合法', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'extension/manifest.json'), 'utf8'));
  assert.equal(manifest.permissions.includes('debugger'), false);

  const html = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.html'), 'utf8');
  for (const id of [
    'top-status-bar',
    'top-health-pill',
    'top-page-badge',
    'task-home-bar',
    'btn-task-auto',
    'btn-task-show-all',
    'btn-task-sign',
    'btn-task-archive',
    'btn-task-bulletin',
    'btn-task-opinions',
    'flow-sec-active',
    'flow-sec-toolbox',
    'flow-sec-settings',
    'panel-archive-task',
    'archive-opinion-cache-count',
    'btn-clear-opinion-cache',
    'panel-opinions-task'
  ]) {
    assert.ok(html.includes(`id="${id}"`), `sidepanel.html 應包含元素 #${id}`);
  }

  // 確認工具箱與設定與狀態預設收合（無 open 屬性）
  assert.match(html, /<details id="flow-sec-toolbox" class="flow-accordion">/);
  assert.match(html, /<details id="flow-sec-settings" class="flow-accordion">/);

  for (const rel of [
    'extension/lib/task-home.js',
    'extension/sidepanel.js',
    'extension/content/odis-health-check.js',
    'extension/content/edms-sign-panel.js'
  ]) {
    const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.doesNotMatch(src, FORBIDDEN_CDN_RE, `${rel} 不得引用外部 CDN`);
    execFileSync(process.execPath, ['--check', path.join(rootDir, rel)], { stdio: 'pipe' });
  }
});

test('v4.1 第三段視覺規範靜態合規：全工具色彩語意變數、字級、語意 class、SVG 圖示與歸檔紅色隔離區齊全', () => {
  const spCss = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.css'), 'utf8');
  const spHtml = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.html'), 'utf8');
  const inlineUi = fs.readFileSync(path.join(rootDir, 'extension/content/odis-inline-ui.js'), 'utf8');
  const edmsPanel = fs.readFileSync(path.join(rootDir, 'extension/content/edms-sign-panel.js'), 'utf8');
  const archivePanel = fs.readFileSync(path.join(rootDir, 'extension/content/odis-archive-panel.js'), 'utf8');

  // 1. 四大色彩語意 CSS 變數與統一字級（14px / 16px）全工具一致
  for (const [name, src] of [
    ['sidepanel.css', spCss],
    ['odis-inline-ui.js', inlineUi],
    ['edms-sign-panel.js', edmsPanel],
    ['odis-archive-panel.js', archivePanel]
  ]) {
    for (const token of ['--sem-blue', '--sem-green', '--sem-orange', '--sem-red', '--font-size-body: 14px', '--font-size-title: 16px']) {
      assert.ok(src.includes(token), `${name} 應定義 ${token}`);
    }
  }

  // 2. 側邊欄語意 class（開/填/確/危）與線條 SVG 圖示齊全
  for (const cls of ['.sem-open', '.sem-fill', '.sem-confirm', '.sem-danger']) {
    assert.ok(spCss.includes(cls), `sidepanel.css 應定義語意 class ${cls}`);
  }
  assert.ok(spHtml.includes('class="ui-svg"'), 'sidepanel.html 任務入口與工具箱應使用統一線條風格 SVG 圖示');

  // 3. 歸檔送出視覺隔離（紅色獨立區塊，二次確認與三道機制不變）
  assert.ok(archivePanel.includes('archive-danger-zone') && archivePanel.includes('正式歸檔送出區'), '批次歸檔視窗應將送出按鈕隔離於紅色獨立區塊');
  assert.ok(archivePanel.includes('btn-danger sem-danger'), '批次歸檔送出與確認送出按鈕應套用紅色危險語意');
  assert.ok(spHtml.includes('archive-danger-zone'), '側邊欄歸檔面板應標示獨立紅色歸檔安全區塊');

  // 4. 語法與零 CDN 檢查
  for (const rel of [
    'extension/content/odis-inline-ui.js',
    'extension/content/odis-archive-panel.js',
    'extension/content/edms-sign-panel.js',
    'extension/sidepanel.js'
  ]) {
    execFileSync(process.execPath, ['--check', path.join(rootDir, rel)], { stdio: 'pipe' });
  }
});
