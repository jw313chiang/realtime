import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  isExactRuNi,
  truncateSubject,
  createDefaultSelection,
  selectOnlyExactRuNi,
  buildConfirmationSummary,
  runBatchArchiveQueue,
  sanitizeOdisDiagnosticText,
  isOdisMainFrame,
  shouldShowOdisArchiveButton,
  sanitizeTabSrc,
  isOdisCommitListPathname,
  classifyOdisListTab,
  mapHeaderColumns,
  canUseSelectOnlyRuNi,
  extractRowByHeaderMap
} from '../extension/lib/odis-batch-archive.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const MANIFEST_PATH = path.join(rootDir, 'extension/manifest.json');
const CORE_PATH = path.join(rootDir, 'extension/lib/odis-batch-archive.js');
const PANEL_PATH = path.join(rootDir, 'extension/content/odis-archive-panel.js');

const FORBIDDEN_CDN_RE =
  /(?:cdn\.tailwindcss|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare|fonts\.googleapis|fonts\.gstatic|esm\.sh|gstatic\.com\/antigravity|https?:\/\/(?!odiscloud\.cyhg\.gov\.tw))/i;

test('只勾如擬：嚴格整句比對，子字串或附加條件一律不算', () => {
  assert.equal(isExactRuNi('如擬'), true);
  assert.equal(isExactRuNi('  如擬　'), true, '前後全半形空白應視為整句如擬');

  // 以下皆為子字串、附加意見或否定句，絕不可誤判
  const nonExactCases = [
    '',
    '   ',
    '如擬。',
    '如擬，請照辦',
    '如擬（請補附計畫）',
    '照如擬辦理',
    '不准如擬',
    '請先會會計再如擬',
    '擬辦：如擬',
    '同意',
    '存查',
    '閱'
  ];
  for (const text of nonExactCases) {
    assert.equal(isExactRuNi(text), false, `「${text}」不應判定為整句如擬`);
  }

  const sampleItems = [
    { id: '1', docNo: '1150001', subject: '測試公文一', decision: '如擬' },
    { id: '2', docNo: '1150002', subject: '測試公文二', decision: '如擬，請先會總務處' },
    { id: '3', docNo: '1150003', subject: '測試公文三', decision: '  如擬  ' },
    { id: '4', docNo: '1150004', subject: '測試公文四', decision: '不准如擬' }
  ];

  // 安全預設：全部不勾選
  const defaultSel = createDefaultSelection(sampleItems);
  assert.equal(defaultSel.size, 0, '預設必須全部不勾選');

  // 只勾如擬：只會勾選 1 與 3
  const ruNiSel = selectOnlyExactRuNi(sampleItems);
  assert.deepEqual([...ruNiSel], ['1', '3']);

  // 二次確認摘要列出件數與文號清單
  const confirm = buildConfirmationSummary(sampleItems, ruNiSel);
  assert.equal(confirm.count, 2);
  assert.deepEqual(confirm.docNumbers, ['1150001', '1150003']);

  // 主旨截斷
  assert.equal(truncateSubject('短主旨', 10), '短主旨');
  assert.equal(truncateSubject('這是一段非常非常長的測試公文主旨文字用來確認截斷功能', 10), '這是一段非常非常長…');
});

test('批次歸檔逐件執行：待確認絕不自動重送，且中途停止時已送出不回滾、其餘列未送', async () => {
  const items = [
    { id: 'a', docNo: '11500001', subject: '公文 A', decision: '如擬' },
    { id: 'b', docNo: '11500002', subject: '公文 B', decision: '如擬' },
    { id: 'c', docNo: '11500003', subject: '公文 C', decision: '如擬' }
  ];

  const triggerCounts = { a: 0, b: 0, c: 0 };

  // 情境 1：a 成功、b 逾時無回報（應列待確認且絕不重送）、c 找不到按鈕（應列待確認且絕不重送）
  const res1 = await runBatchArchiveQueue({
    items,
    triggerArchive: async (item) => {
      triggerCounts[item.id] += 1;
      if (item.id === 'c') return { ok: false, reason: '未找到歸檔按鈕' };
      return { ok: true };
    },
    waitForSuccess: async (item) => {
      if (item.id === 'a') return { ok: true, reason: '列已移出' };
      return { ok: false, reason: '等待系統成功回報逾時' };
    }
  });

  assert.equal(triggerCounts.a, 1, 'a 僅可觸發一次');
  assert.equal(triggerCounts.b, 1, 'b 未收到成功回報絕不可自動重送');
  assert.equal(triggerCounts.c, 1, 'c 觸發失敗絕不可自動重送');
  assert.equal(res1.succeeded.length, 1);
  assert.equal(res1.succeeded[0].item.docNo, '11500001');
  assert.equal(res1.pendingConfirm.length, 2);
  assert.deepEqual(
    res1.pendingConfirm.map((x) => x.item.docNo),
    ['11500002', '11500003']
  );
  assert.equal(res1.notSent.length, 0);
  assert.equal(res1.stopped, false);

  // 情境 2：第 1 件完成後使用者按停止 -> 第 1 件維持成功（不回滾），第 2、3 件列「未送」
  let stopFlag = false;
  const triggeredIds = [];
  const res2 = await runBatchArchiveQueue({
    items,
    shouldStop: () => stopFlag,
    triggerArchive: async (item) => {
      triggeredIds.push(item.id);
      return { ok: true };
    },
    waitForSuccess: async (item) => {
      if (item.id === 'a') stopFlag = true;
      return { ok: true, reason: '成功' };
    }
  });

  assert.deepEqual(triggeredIds, ['a'], '停止後不可再觸發後續公文');
  assert.equal(res2.stopped, true);
  assert.equal(res2.succeeded.length, 1);
  assert.equal(res2.pendingConfirm.length, 0);
  assert.deepEqual(
    res2.notSent.map((x) => x.item.docNo),
    ['11500002', '11500003']
  );
});

test('ODIS 診斷去敏函式：移除文號、主旨、姓名、Email、Token 與長數字', () => {
  const dirty =
    '府教國字第1150012345號 主旨：本校採購案 承辦人：陳大明 admin@cyc.edu.tw Bearer abcdefghijklmnopqrstuvwxyz012345';
  const clean = sanitizeOdisDiagnosticText(dirty);
  assert.doesNotMatch(clean, /1150012345/);
  assert.doesNotMatch(clean, /陳大明/);
  assert.doesNotMatch(clean, /admin@cyc\.edu\.tw/);
  assert.doesNotMatch(clean, /abcdefghijklmnopqrstuvwxyz/);
  assert.doesNotMatch(clean, /本校採購案/);
  assert.ok(clean.length <= 17, '去敏短標籤應嚴格截斷');
});

test('manifest 與 ODIS 注入腳本靜態合規：網域限定、all_frames、MIT 署名、零 CDN 與安全機制', () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

  assert.equal(manifest.permissions.includes('debugger'), false, '不可加入 debugger 權限');
  assert.ok(
    manifest.host_permissions.includes('https://odiscloud.cyhg.gov.tw/*'),
    'host_permissions 應加入 https://odiscloud.cyhg.gov.tw/*'
  );

  const odisCs = manifest.content_scripts.filter((cs) =>
    cs.js?.includes('content/odis-archive-panel.js')
  );
  assert.equal(odisCs.length, 1, 'manifest 應註冊 odis-archive-panel.js');
  assert.deepEqual(
    odisCs[0].matches,
    ['https://odiscloud.cyhg.gov.tw/USER/*'],
    'ODIS content_script matches 應嚴格限定為 https://odiscloud.cyhg.gov.tw/USER/*'
  );
  assert.equal(odisCs[0].all_frames, true, 'ODIS 清單頁因位於 iframe，必須設定 all_frames: true');

  const odisWar = manifest.web_accessible_resources.find((w) =>
    w.resources?.includes('lib/odis-batch-archive.js')
  );
  assert.ok(odisWar, '應開放 lib/odis-batch-archive.js 給 ODIS 頁面');
  assert.deepEqual(odisWar.matches, ['https://odiscloud.cyhg.gov.tw/*']);

  for (const [name, p] of [
    ['odis-batch-archive.js', CORE_PATH],
    ['odis-archive-panel.js', PANEL_PATH]
  ]) {
    const src = fs.readFileSync(p, 'utf8');
    assert.match(src, /cagoooo\/tw-school-gongwen-autofill/, `${name} 應保留原作者署名`);
    assert.match(src, /MIT License/i, `${name} 應保留 MIT 授權聲明`);
    assert.doesNotMatch(src, FORBIDDEN_CDN_RE, `${name} 不得引用外部 CDN 或非預期外部網域`);
    assert.doesNotMatch(src, /\bfetch\s*\(/, `${name} 不得呼叫 fetch 連網`);
    assert.doesNotMatch(src, /\bXMLHttpRequest\b/, `${name} 不得使用 XMLHttpRequest`);
    assert.doesNotMatch(src, /\bWebSocket\b/, `${name} 不得使用 WebSocket`);
    assert.doesNotMatch(src, /\bdocument\.cookie\b/, `${name} 不得讀取 cookie`);
  }

  const panelSrc = fs.readFileSync(PANEL_PATH, 'utf8');
  assert.ok(panelSrc.includes('📦 批次歸檔核對'), '應有「📦 批次歸檔核對」按鈕');
  assert.ok(panelSrc.includes('只勾如擬'), '應有「只勾如擬」按鈕');
  assert.ok(panelSrc.includes('二次確認'), '應有送出前二次確認介面');
  assert.ok(panelSrc.includes('待確認'), '應有「待確認」結果分類');
  assert.ok(panelSrc.includes('🔍 診斷'), '應有「🔍 診斷」去敏按鈕');

  // 驗證雙重網域檢查、不同防重複旗標與按鈕 ID、以及注入 console log
  const edmsMainSrc = fs.readFileSync(path.join(rootDir, 'extension/content/edms-sign-main.js'), 'utf8');
  const edmsPanelSrc = fs.readFileSync(path.join(rootDir, 'extension/content/edms-sign-panel.js'), 'utf8');

  assert.match(edmsMainSrc, /hostname !== 'edmscloud\.cyhg\.gov\.tw'/);
  assert.match(edmsMainSrc, /!pathname\.startsWith\('\/DocEditorHome'\)/);
  assert.match(edmsPanelSrc, /hostname !== 'edmscloud\.cyhg\.gov\.tw'/);
  assert.match(edmsPanelSrc, /!pathname\.startsWith\('\/DocEditorHome'\)/);
  assert.match(panelSrc, /hostname !== 'odiscloud\.cyhg\.gov\.tw'/);

  // 防重複旗標與按鈕 ID 皆互不衝突
  assert.ok(edmsMainSrc.includes('__NSPS_EDMS_SIGN_MAIN_LOADED__'));
  assert.ok(edmsPanelSrc.includes('__NSPS_EDMS_SIGN_PANEL_LOADED__'));
  assert.ok(panelSrc.includes('__NSPS_ODIS_ARCHIVE_PANEL_LOADED__'));
  assert.ok(edmsPanelSrc.includes('nsps-edms-sign-fab'));
  assert.ok(panelSrc.includes('nsps-odis-archive-fab'));
  assert.equal(panelSrc.includes('nsps-edms-sign-'), false, 'odis 腳本不應共用 edms 元素 ID');
  assert.equal(edmsPanelSrc.includes('nsps-odis-archive-'), false, 'edms 腳本不應共用 odis 元素 ID');

  // 注入 console log（僅輸出 pathname，不含個資）
  assert.match(edmsMainSrc, /console\.info\('\[校務快轉\] edms-sign-main injected:', pathname\)/);
  assert.match(edmsPanelSrc, /console\.info\('\[校務快轉\] edms-sign-panel injected:', pathname\)/);
  assert.match(panelSrc, /console\.info\('\[校務快轉\] odis-archive-panel injected:', pathname/);
  assert.match(panelSrc, /USER_LIST_WORK_Commit\\\.aspx\$\/i/, '應嚴格檢查 pathname 以 USER_LIST_WORK_Commit.aspx 結尾');
  assert.equal(panelSrc.includes('contentDocument'), false, '應在本框架直接讀 document，不跨框架讀取');
  // 診斷輸出須包含 pathname、表格數量與表頭文字（去敏）
  assert.ok(panelSrc.includes('pathname:'), '診斷輸出應包含目前 pathname');
  assert.ok(panelSrc.includes('tableCount'), '診斷輸出應包含表格數量');
  assert.ok(panelSrc.includes('sanitizedHeaders'), '診斷輸出應包含每張表去敏表頭文字');
  // 對齊 FKI_GRID1 與 ibtnNext，並排除選單表
  assert.ok(panelSrc.includes('FKI_GRID1'), '應鎖定 FKI_GRID1 主清單表格');
  assert.ok(panelSrc.includes('FKI_GRID1_ibtnNext_'), '應綁定 FKI_GRID1_ibtnNext_ 按鈕');
  assert.ok(panelSrc.includes('GDMSAction'), '應明確排除 GDMSAction / UltraWebMenu 選單表');
  assert.ok(panelSrc.includes('runi-disabled-notice'), '缺少結案方式欄時應有停用只勾如擬提示');
});

test('ODIS 顯示範圍收窄：僅限 main iframe 且須符合表格或決行／待歸檔／檔案點收條件', () => {
  // 頂層頁、head、left、其他框架一律不顯示
  assert.equal(isOdisMainFrame({ isTop: true, windowName: 'main' }), false);
  assert.equal(isOdisMainFrame({ isTop: false, windowName: 'head' }), false);
  assert.equal(isOdisMainFrame({ isTop: false, windowName: 'left' }), false);
  assert.equal(isOdisMainFrame({ isTop: false, windowName: '', frameId: 'left', frameName: 'left' }), false);

  // main iframe（window.name / frameElement id / name 其一為 main）才允許
  assert.equal(isOdisMainFrame({ isTop: false, windowName: 'main' }), true);
  assert.equal(isOdisMainFrame({ isTop: false, windowName: '', frameId: 'main' }), true);
  assert.equal(isOdisMainFrame({ isTop: false, windowName: '', frameName: 'MAIN' }), true);

  // 內容條件：有清單表格（>=2列）或含「決行」「待歸檔」「檔案點收」才顯示
  assert.equal(shouldShowOdisArchiveButton({ hasListTable: true, bodyText: '' }), true);
  assert.equal(shouldShowOdisArchiveButton({ hasListTable: false, bodyText: '主辦決行清單' }), true);
  assert.equal(shouldShowOdisArchiveButton({ hasListTable: false, bodyText: '待歸檔公文' }), true);
  assert.equal(shouldShowOdisArchiveButton({ hasListTable: false, bodyText: '檔案點收匣' }), true);
  assert.equal(shouldShowOdisArchiveButton({ hasListTable: false, bodyText: '系統公告與首頁資訊' }), false);
  assert.equal(shouldShowOdisArchiveButton({ hasListTable: false, bodyText: '' }), false);
});

test('ODIS 分頁類型辨識：僅決行清單（Commit）啟用批次歸檔，主辦／受會／會核皆停用', () => {
  const commit = classifyOdisListTab('../USER/USER_LIST_WORK_Commit.aspx?uid=123456&t=abc');
  assert.equal(commit.type, 'commit');
  assert.equal(commit.label, '決行公文');
  assert.equal(commit.archiveEnabled, true);
  assert.equal(commit.sanitizedSrc, '../USER/USER_LIST_WORK_Commit.aspx', '應去除 query 參數');

  const host = classifyOdisListTab('../USER/USER_LIST_WORK_Host.aspx');
  assert.equal(host.label, '主辦公文');
  assert.equal(host.archiveEnabled, false);

  const countersign = classifyOdisListTab('../USER/USER_LIST_WORK_Countersign.aspx');
  assert.equal(countersign.label, '受會公文');
  assert.equal(countersign.archiveEnabled, false);

  const concur = classifyOdisListTab('../USER/USER_LIST_WORK_Approve.aspx');
  assert.equal(concur.label, '會核公文');
  assert.equal(concur.archiveEnabled, false);

  // 即使分頁標題寫主辦／受會，非 Commit 一律不啟用送出
  const fallbackHost = classifyOdisListTab('../USER/USER_LIST_WORK_01.aspx', '主辦公文');
  assert.equal(fallbackHost.label, '主辦公文');
  assert.equal(fallbackHost.archiveEnabled, false);

  assert.equal(sanitizeTabSrc('/USER/USER_LIST_WORK_Commit.aspx?token=secret123456'), '/USER/USER_LIST_WORK_Commit.aspx');

  // 嚴格 pathname 結尾判斷：僅 USER_LIST_WORK_Commit.aspx 顯示按鈕
  assert.equal(isOdisCommitListPathname('/USER/USER_LIST_WORK_Commit.aspx'), true);
  assert.equal(isOdisCommitListPathname('/USER/USER_LIST_WORK_commit.aspx'), true);
  assert.equal(isOdisCommitListPathname('/USER/USER_LIST_WORK.aspx'), false);
  assert.equal(isOdisCommitListPathname('/USER/USER_LIST_WORK_Host.aspx'), false);
  assert.equal(isOdisCommitListPathname('/USER/USER_LIST_WORK_Countersign.aspx'), false);
  assert.equal(isOdisCommitListPathname('/HOME/Home_Splitter.aspx'), false);
});

test('ODIS 欄位對應：嚴格依表頭文字不寫死順序，對齊 FKI_GRID1 且找不到顯示「未辨識」不亂填', () => {
  // 實機 FKI_GRID1 表頭：含決行日期、結案方式、決行單位、決行長官（不可誤將決行日期／單位／長官當作結案方式）
  const fkiHeaders = ['操作', '公文文號', '主旨', '決行日期', '結案方式', '決行單位', '決行長官'];
  const fkiMap = mapHeaderColumns(fkiHeaders);
  assert.deepEqual(fkiMap, { docNoIdx: 1, subjectIdx: 2, decisionDateIdx: 3, decisionIdx: 4 });
  assert.equal(canUseSelectOnlyRuNi(fkiMap), true);

  const fkiRow = extractRowByHeaderMap(
    ['', '1150001234', '數位閱讀研習計畫', '115/12/25', '如擬', '教務處', '校長'],
    fkiMap
  );
  assert.deepEqual(fkiRow, {
    docNo: '1150001234',
    subject: '數位閱讀研習計畫',
    decisionDate: '115/12/25',
    decision: '如擬'
  });

  // 若僅有「決行日期」「決行單位」「決行長官」而無「結案方式／決行結果」，decisionIdx 必須為 -1 且停用只勾如擬
  const noDecisionMap = mapHeaderColumns(['勾選', '總收文號', '決行日期', '決行單位', '決行長官']);
  assert.deepEqual(noDecisionMap, { docNoIdx: 1, subjectIdx: -1, decisionDateIdx: 2, decisionIdx: -1 });
  assert.equal(canUseSelectOnlyRuNi(noDecisionMap), false, '無結案方式／決行結果欄時必須停用只勾如擬');

  const row2 = extractRowByHeaderMap(['', '1150009999', '115/12/25', '教務處', '校長'], noDecisionMap);
  assert.deepEqual(row2, {
    docNo: '1150009999',
    subject: '未辨識',
    decisionDate: '115/12/25',
    decision: '未辨識'
  });
});
