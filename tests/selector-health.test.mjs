import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  STORAGE_KEY_SELECTOR_HEALTH,
  sanitizeHealthPath,
  evaluateSelectorHealth,
  mergeHealthReport,
  getOverallHealthStatus,
  buildSanitizedHealthDiagnostic
} from '../extension/lib/selector-health.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const FORBIDDEN_CDN_RE =
  /(?:cdn\.tailwindcss|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare|fonts\.googleapis|fonts\.gstatic|esm\.sh|gstatic\.com\/antigravity)/i;

test('選擇器健康檢查：綠／黃／紅三燈號判定與「公文系統可能改版」提示', () => {
  assert.equal(STORAGE_KEY_SELECTOR_HEALTH, 'nspsSelectorHealth');

  // 全部通過 -> 綠燈
  const greenRep = evaluateSelectorHealth({
    pageType: 'edmsEditor',
    pathname: '/DocEditorHome?doc=1150012345&token=abcdefghijklmnopqrstuvwxyz012345',
    checks: [
      { key: 'memoDiv', label: 'div#擬辦', ok: true, critical: true },
      { key: 'subjectDiv', label: 'div#主旨', ok: true, critical: false },
      { key: 'signPanelFab', label: '簽辦面板按鈕', ok: true, critical: true }
    ],
    checkedAt: 1735120000000
  });
  assert.equal(greenRep.level, 'green');
  assert.equal(greenRep.summary, '正常');
  assert.equal(greenRep.needsAttention, false);
  assert.equal(greenRep.pathname, '/DocEditorHome', '路徑應去除 query 參數與敏感資訊');

  // 僅非關鍵項目失效 -> 黃燈
  const yellowRep = evaluateSelectorHealth({
    pageType: 'odisList',
    pathname: '/USER/USER_LIST_WORK_Commit.aspx',
    checks: [
      { key: 'fkiGridTable', label: 'FKI_GRID1 主清單表格', ok: true, critical: true },
      { key: 'ibtnNextBtn', label: 'ibtnNext 歸檔按鈕', ok: false, critical: false },
      { key: 'archivePanelFab', label: '歸檔面板按鈕', ok: true, critical: true }
    ],
    checkedAt: 1735120100000
  });
  assert.equal(yellowRep.level, 'yellow');
  assert.equal(yellowRep.summary, '部分失效');
  assert.equal(yellowRep.needsAttention, true);
  assert.match(yellowRep.warningMessage, /公文系統可能改版/);

  // 關鍵項目失效 -> 紅燈
  const redRep = evaluateSelectorHealth({
    pageType: 'edmsEditor',
    pathname: '/DocEditorHome',
    checks: [
      { key: 'memoDiv', label: 'div#擬辦', ok: false, critical: true },
      { key: 'subjectDiv', label: 'div#主旨', ok: true, critical: false },
      { key: 'signPanelFab', label: '簽辦面板按鈕', ok: true, critical: true }
    ],
    checkedAt: 1735120200000
  });
  assert.equal(redRep.level, 'red');
  assert.equal(redRep.summary, '主要功能失效');
  assert.equal(redRep.needsAttention, true);
  assert.match(redRep.warningMessage, /公文系統可能改版/);

  // 彙總優先度：紅 > 黃 > 綠
  let store = {};
  assert.equal(getOverallHealthStatus(store).level, 'unknown');
  store = mergeHealthReport(store, greenRep);
  assert.equal(getOverallHealthStatus(store).level, 'green');
  store = mergeHealthReport(store, yellowRep);
  assert.equal(getOverallHealthStatus(store).level, 'yellow');
  store = mergeHealthReport(store, redRep);
  assert.equal(getOverallHealthStatus(store).level, 'red');

  // 去敏診斷輸出
  const diag = buildSanitizedHealthDiagnostic(store);
  assert.equal(diag.sanitized, true);
  assert.equal(diag.overallLevel, 'red');
  assert.equal(diag.pages.length, 2);
  const diagJson = JSON.stringify(diag);
  assert.doesNotMatch(diagJson, /1150012345/);
  assert.doesNotMatch(diagJson, /abcdefghijklmnopqrstuvwxyz/);
  assert.equal(sanitizeHealthPath('/USER/1150012345/page.aspx?token=abc'), '/USER/[NUM]/page.aspx');
});

test('v3.6.0 靜態合規：清單健康檢查純唯讀 DOM、網域限定、零 CDN、不連網且無 debugger', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'extension/manifest.json'), 'utf8'));
  assert.equal(manifest.permissions.includes('debugger'), false, '不可加入 debugger 權限');

  const healthCs = manifest.content_scripts.filter((cs) =>
    cs.js?.includes('content/odis-health-check.js')
  );
  assert.equal(healthCs.length, 1, 'manifest 應註冊 odis-health-check.js');
  assert.deepEqual(healthCs[0].matches, ['https://odiscloud.cyhg.gov.tw/USER/*']);
  assert.equal(healthCs[0].all_frames, true);

  // odis-health-check.js 必須嚴格純唯讀 DOM，不點擊、不送出、不修改頁面元素
  const odisHealthSrc = fs.readFileSync(
    path.join(rootDir, 'extension/content/odis-health-check.js'),
    'utf8'
  );
  assert.doesNotMatch(odisHealthSrc, /\.click\s*\(/, '健康檢查不得呼叫 .click()');
  assert.doesNotMatch(odisHealthSrc, /\.submit\s*\(/, '健康檢查不得呼叫 .submit()');
  assert.doesNotMatch(odisHealthSrc, /\binnerHTML\b/, '健康檢查不得改寫 innerHTML');
  assert.doesNotMatch(odisHealthSrc, /\bappendChild\s*\(/, '健康檢查不得修改 DOM 節點');
  assert.doesNotMatch(odisHealthSrc, /\.remove\s*\(/, '健康檢查不得移除 DOM 節點');

  for (const rel of ['extension/lib/selector-health.js', 'extension/content/odis-health-check.js']) {
    const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.doesNotMatch(src, FORBIDDEN_CDN_RE, `${rel} 不得引用外部 CDN`);
    assert.doesNotMatch(src, /\bfetch\s*\(/, `${rel} 不得呼叫 fetch 連網`);
    assert.doesNotMatch(src, /\bXMLHttpRequest\b/, `${rel} 不得使用 XMLHttpRequest`);
    assert.doesNotMatch(src, /\bWebSocket\b/, `${rel} 不得建立 WebSocket`);
    assert.doesNotMatch(src, /\bdocument\.cookie\b/, `${rel} 不得讀取 cookie`);
  }

  const sidepanelHtml = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.html'), 'utf8');
  for (const id of [
    'selector-health-badge',
    'selector-health-warning',
    'selector-health-list',
    'btn-copy-selector-health'
  ]) {
    assert.ok(sidepanelHtml.includes(`id="${id}"`), `sidepanel.html 應包含 #${id}`);
  }

  const edmsPanelSrc = fs.readFileSync(
    path.join(rootDir, 'extension/content/edms-sign-panel.js'),
    'utf8'
  );
  assert.ok(edmsPanelSrc.includes('公文系統可能改版'), '編輯器面板失效時應提示公文系統可能改版');
  assert.ok(edmsPanelSrc.includes('btn-copy-health-diag'), '編輯器面板應提供一鍵複製去敏診斷按鈕');
  assert.ok(edmsPanelSrc.includes('[校務快轉] edms-health-check saved:'), '編輯器應留寫入 console log');
  assert.ok(edmsPanelSrc.includes('isPreviewOnlyMode'), '編輯器健康檢查應區分公文預覽模式避免誤報紅燈');
  assert.ok(edmsPanelSrc.includes('edocPreviewPane'), '編輯器預覽模式應檢查 edocPreviewPane');
  assert.ok(
    odisHealthSrc.includes('if (isCommitPage)'),
    '清單頁健康檢查應僅在決行公文頁檢查 ibtnNextBtn，避免主辦／受會誤報黃燈'
  );
  assert.ok(odisHealthSrc.includes('[校務快轉] odis-health-check injected:'), '清單頁應留注入 console log');
  assert.ok(odisHealthSrc.includes('[校務快轉] odis-health-check saved:'), '清單頁應留寫入 console log');
  assert.ok(odisHealthSrc.includes('isNonEmptyTargetFrame'), '清單頁應避免空白框架覆蓋紀錄');
  assert.ok(sidepanelHtml.includes('請開啟公文頁面'), '側邊欄無資料時應提示請開啟公文頁面');

  // 語法檢查：確保所有公文系統注入腳本語法合法
  for (const rel of [
    'extension/content/edms-sign-panel.js',
    'extension/content/edms-sign-main.js',
    'extension/content/odis-health-check.js',
    'extension/content/odis-inline-ui.js',
    'extension/content/odis-archive-panel.js'
  ]) {
    execFileSync(process.execPath, ['--check', path.join(rootDir, rel)], { stdio: 'pipe' });
  }
});
