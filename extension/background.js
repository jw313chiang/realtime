const MENU_ID_EXTRACT_SELECTION = 'nsps-extract-selection';
const MENU_ID_EXTRACT_PAGE = 'nsps-extract-page';
const MENU_ID_OPEN_SIDEPANEL = 'nsps-open-sidepanel';

function configureSidePanelBehavior() {
  if (chrome.sidePanel?.setPanelBehavior) {
    // 改由 action.onClicked 統一開啟獨立置頂啟動視窗，確保在公文無工具列彈窗與跨視窗操作時都能常駐最上方
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  }
}

// Service worker 啟動時即設定工具列點擊行為
configureSidePanelBehavior();

function registerContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID_EXTRACT_SELECTION,
      title: '擷取選取文字 → 校務快轉',
      contexts: ['selection']
    });
    chrome.contextMenus.create({
      id: MENU_ID_EXTRACT_PAGE,
      title: '擷取整頁內容 → 校務快轉',
      contexts: ['page', 'frame']
    });
    chrome.contextMenus.create({
      id: MENU_ID_OPEN_SIDEPANEL,
      title: '改以瀏覽器側邊欄開啟（僅限一般視窗）',
      contexts: ['action']
    });
  });
}

chrome.runtime.onInstalled.addListener(() => {
  configureSidePanelBehavior();
  registerContextMenus();
});

chrome.runtime.onStartup.addListener(() => {
  configureSidePanelBehavior();
});

/**
 * 開啟或聚焦單一小幫手浮動視窗（可一鍵啟用 OS 層級全視窗最上層置頂）。
 * 若已有開啟中的置頂視窗（Document PiP），則直接通知它聚焦，不重複開窗。
 * @param {chrome.tabs.Tab | undefined} _tab
 * @param {{ autoPromptPip?: boolean }} [options]
 */
async function openAssistantUiForTab(_tab, options = {}) {
  const panelUrl = chrome.runtime.getURL('sidepanel.html');
  const existingTabs = await chrome.tabs.query({ url: `${panelUrl}*` });

  if (existingTabs.length > 0 && existingTabs[0].windowId) {
    // 先詢問既有的小幫手頁是否正處於 Document PiP 置頂中；若是，只需聚焦 PiP 視窗即可
    try {
      const resp = await chrome.runtime.sendMessage({ type: 'FOCUS_ASSISTANT' });
      if (resp?.handled && resp?.mode === 'pip') {
        return 'pip-focused';
      }
    } catch {
      // Fall through to focus existing window
    }

    await chrome.windows
      .update(existingTabs[0].windowId, { state: 'normal', focused: true })
      .catch(() => {});
    return 'window-reused';
  }

  const query = options.autoPromptPip ? '?mode=window&autopip=1' : '?mode=window';
  await chrome.windows.create({
    url: `${panelUrl}${query}`,
    type: 'popup',
    width: 450,
    height: 780
  });
  return 'window-created';
}

/**
 * 點擊擴充功能圖示：開啟／聚焦可全視窗置頂的小幫手視窗
 */
chrome.action.onClicked.addListener(async (tab) => {
  if (tab?.id) {
    await recordLastWebTab(tab);
  }
  await openAssistantUiForTab(tab);
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'OPEN_PIP_LAUNCHER') {
    openAssistantUiForTab(undefined, { autoPromptPip: true })
      .then((result) => sendResponse({ ok: true, result }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'open failed' }));
    return true;
  }
  if (msg?.type === 'OPEN_BULLETIN_FROM_EDITOR') {
    const tab = sender?.tab;
    if (!tab?.id) {
      sendResponse({ ok: false, error: '找不到來源公文分頁' });
      return false;
    }
    dispatchExtractAction(
      {
        type: 'page',
        tabId: tab.id,
        url: tab.url || '',
        title: tab.title || '',
        timestamp: Date.now()
      },
      tab
    )
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'open bulletin failed' }));
    return true;
  }
  if (msg?.type === 'OPEN_BULLETIN_WITH_TEXT') {
    const tab = sender?.tab;
    dispatchExtractAction(
      {
        type: 'selection',
        tabId: tab?.id || 0,
        text: String(msg.text || ''),
        url: tab?.url || '',
        title: String(msg.title || tab?.title || ''),
        timestamp: Date.now()
      },
      tab
    )
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'open bulletin failed' }));
    return true;
  }
  if (msg?.type === 'BULLETIN_EXTRACT_PREPARE') {
    prepareBulletinExtract({
      sourceTabId: sender?.tab?.id || 0,
      expectedDocNo: String(msg.expectedDocNo || ''),
      fallbackText: String(msg.fallbackText || ''),
      title: String(msg.title || ''),
      sourceUrl: sender?.tab?.url || ''
    });
    sendResponse({ ok: true });
    return false;
  }
  if (msg?.type === 'OPEN_SANITIZED_DIAG_TXT') {
    openSanitizedDiagInTextApp(String(msg.content || ''), String(msg.filename || ''))
      .then((res) => sendResponse({ ok: true, ...res }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'open diag failed' }));
    return true;
  }
  if (msg?.type === 'SET_DOWNLOAD_CASE_FOLDER') {
    setActiveDownloadCaseFolder(String(msg.folder || ''), Number(msg.ttlMs) || 25000);
    sendResponse({ ok: true, folder: activeDownloadCaseFolder.folder });
    return false;
  }
  if (msg?.type === 'SHOW_LAST_CASE_DOWNLOAD') {
    if (typeof lastCaseDownloadId === 'number') {
      try {
        chrome.downloads.show(lastCaseDownloadId);
        sendResponse({ ok: true });
        return false;
      } catch {
        // fall through
      }
    }
    sendResponse({ ok: false });
    return false;
  }
  if (msg?.type === 'DOWNLOAD_TEXT_IN_CASE_FOLDER') {
    downloadTextInCaseFolder(
      String(msg.caseNo || ''),
      String(msg.filename || 'doc.txt'),
      String(msg.content || '')
    )
      .then((res) => sendResponse({ ok: true, ...res }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'download failed' }));
    return true;
  }
  if (msg?.type === 'FORWARD_FETCH_DOC_PREPARE') {
    prepareForwardDocFetch({
      docNo: String(msg.docNo || ''),
      sourceTabId: sender?.tab?.id || 0,
      sourceWindowId: sender?.tab?.windowId || 0
    });
    sendResponse({ ok: true });
    return false;
  }
  if (msg?.type === 'FORWARD_FETCH_DOC_WAIT') {
    waitForwardDocFetch(Number(msg.timeoutMs) || 10000)
      .then((res) => sendResponse({ ok: true, ...res }))
      .catch(() => sendResponse({ ok: false, status: 'error' }));
    return true;
  }
  if (msg?.type === 'FORWARD_FETCH_DOC_CANCEL') {
    cancelForwardDocFetch();
    sendResponse({ ok: true });
    return false;
  }
  if (msg?.type === 'OPEN_ASSISTANT_PANEL') {
    openAssistantUiForTab(sender?.tab)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'open assistant failed' }));
    return true;
  }
  if (msg?.type === 'PREFETCH_OPINION_PREPARE') {
    prepareOpinionPrefetch(
      String(msg.docNo || ''),
      sender?.tab?.id || 0,
      sender?.tab?.windowId || 0
    );
    sendResponse({ ok: true });
    return false;
  }
  if (msg?.type === 'PREFETCH_OPINION_WAIT') {
    waitOpinionPrefetch(Number(msg.timeoutMs) || 8000)
      .then((result) => sendResponse({ ok: true, ...result }))
      .catch(() => sendResponse({ ok: false, status: 'error' }));
    return true;
  }
  if (msg?.type === 'PREFETCH_OPINION_CAPTURED') {
    handleOpinionPrefetchCaptured(
      String(msg.docNo || ''),
      String(msg.opinion || ''),
      sender?.tab?.id || 0
    );
    sendResponse({ ok: true });
    return false;
  }
  if (msg?.type === 'PREFETCH_OPINION_CANCEL') {
    cancelOpinionPrefetch();
    sendResponse({ ok: true });
    return false;
  }
  return false;
});

/**
 * 以案號為資料夾名稱，自動將下載檔案（含公文系統原生點擊下載）歸檔至系統「下載/<案號>/」新資料夾
 */
let activeDownloadCaseFolder = { folder: '', expiresAt: 0 };
let lastCaseDownloadId = null;

function sanitizeCaseFolder(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const pureDigits = s.match(/^(?:(?:公文)?(?:案號|文號)\s*[：:]?\s*)?(\d{6,14})$/);
  if (pureDigits) return pureDigits[1];
  return s
    .replace(/[\\/:*?"<>|\r\n\t]+/g, '_')
    .replace(/\.+$/g, '')
    .trim()
    .slice(0, 32);
}

function setActiveDownloadCaseFolder(rawFolder, ttlMs = 25000) {
  const folder = sanitizeCaseFolder(rawFolder);
  if (!folder) {
    activeDownloadCaseFolder = { folder: '', expiresAt: 0 };
    return;
  }
  activeDownloadCaseFolder = {
    folder,
    expiresAt: Date.now() + Math.max(5000, Math.min(ttlMs, 120000))
  };
}

chrome.downloads?.onDeterminingFilename?.addListener((downloadItem, suggest) => {
  const rawName = String(downloadItem?.filename || '');
  // 排除去識別化診斷檔，避免被放進案號子資料夾
  if (/^nsps_diag_/i.test(rawName)) {
    suggest();
    return;
  }
  if (
    activeDownloadCaseFolder.folder &&
    Date.now() <= activeDownloadCaseFolder.expiresAt &&
    !rawName.includes('/') &&
    !rawName.includes('\\')
  ) {
    const folder = activeDownloadCaseFolder.folder;
    // 每筆附件開始下載時延長有效時間，確保批次多檔都能歸入同一案號資料夾
    activeDownloadCaseFolder.expiresAt = Date.now() + 20000;
    lastCaseDownloadId = downloadItem.id;
    suggest({
      filename: `${folder}/${rawName}`,
      conflictAction: 'uniquify'
    });
    return;
  }
  suggest();
});

async function downloadTextInCaseFolder(caseNo, filename, content) {
  const folder = sanitizeCaseFolder(caseNo);
  const safeFile = String(filename || 'doc.txt')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, '_')
    .trim();
  const targetPath = folder ? `${folder}/${safeFile}` : safeFile;
  const dataUrl = `data:text/plain;charset=utf-8,${encodeURIComponent(String(content || ''))}`;
  const downloadId = await chrome.downloads.download({
    url: dataUrl,
    filename: targetPath,
    saveAs: false,
    conflictAction: 'uniquify'
  });
  if (typeof downloadId === 'number') {
    lastCaseDownloadId = downloadId;
  }
  return { downloadId, path: targetPath };
}

/**
 * 下載去識別化純文字診斷檔（UTF-8 BOM，防 Windows 記事本亂碼）並於完成後以系統預設文字應用軟體自動開啟
 */
const pendingAutoOpenDiagIds = new Set();

chrome.downloads?.onChanged?.addListener((delta) => {
  if (!delta?.id || !pendingAutoOpenDiagIds.has(delta.id)) return;
  if (delta.state?.current === 'complete') {
    pendingAutoOpenDiagIds.delete(delta.id);
    try {
      chrome.downloads.open(delta.id);
    } catch {
      // Chrome 基於安全政策要求 downloads.open 須有使用者手勢；若非同步回呼被拒，改以檔案總管／Finder 直接定位該 .txt 檔
      try {
        chrome.downloads.show(delta.id);
      } catch {
        // ignore
      }
    }
  } else if (delta.state?.current === 'interrupted') {
    pendingAutoOpenDiagIds.delete(delta.id);
  }
});

async function openSanitizedDiagInTextApp(content, filename = '') {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const safeName = (filename || `nsps_diag_${stamp}.txt`).replace(/[^A-Za-z0-9_.-]/g, '_');
  const finalName = safeName.endsWith('.txt') ? safeName : `${safeName}.txt`;
  const dataUrl = `data:text/plain;charset=utf-8,${encodeURIComponent(`\uFEFF${String(content || '')}`)}`;
  const downloadId = await chrome.downloads.download({
    url: dataUrl,
    filename: finalName,
    saveAs: false,
    conflictAction: 'uniquify'
  });
  if (typeof downloadId === 'number') {
    pendingAutoOpenDiagIds.add(downloadId);
  }
  return { downloadId, filename: finalName };
}

/**
 * 嚴格檢查網址是否為嘉義縣公文系統網域（絕不擷取其他外部網頁或系統分頁）
 */
function isCyhgDocUrl(url) {
  try {
    const u = new URL(String(url || ''));
    const h = u.hostname.toLowerCase();
    return (u.protocol === 'https:' || u.protocol === 'http:') && (h === 'edmscloud.cyhg.gov.tw' || h === 'odiscloud.cyhg.gov.tw');
  } catch {
    return false;
  }
}

/**
 * 清單頁「貼網」完整公文＋附件自動擷取追蹤器（嚴格網域＋來源分頁＋文號三重鎖定）：
 *   - 只追蹤由清單頁開啟且網域為 edmscloud.cyhg.gov.tw / odiscloud.cyhg.gov.tw 的公文分頁，
 *     絕不誤抓其他彈出網頁或其他網站資料。
 *   - 轉交 sidepanel 時帶上 strictDocOnly: true 與 expectedDocNo，由擷取端再次核對文號。
 */
let activeBulletinExtract = null;

function clearBulletinExtract() {
  if (!activeBulletinExtract) return;
  if (activeBulletinExtract.timerId) clearTimeout(activeBulletinExtract.timerId);
  if (activeBulletinExtract.settleTimerId) clearTimeout(activeBulletinExtract.settleTimerId);
  activeBulletinExtract = null;
}

function prepareBulletinExtract({
  sourceTabId = 0,
  expectedDocNo = '',
  fallbackText = '',
  title = '',
  sourceUrl = ''
} = {}) {
  clearBulletinExtract();
  const ctx = {
    sourceTabId: Number(sourceTabId) || 0,
    expectedDocNo: String(expectedDocNo || '').trim(),
    fallbackText: String(fallbackText || ''),
    title: String(title || ''),
    sourceUrl: String(sourceUrl || ''),
    candidateTabIds: new Set(),
    matchedTabId: 0,
    startedAt: Date.now(),
    done: false,
    timerId: null,
    settleTimerId: null
  };
  ctx.timerId = setTimeout(() => {
    if (!activeBulletinExtract || activeBulletinExtract !== ctx || ctx.done) return;
    ctx.done = true;
    const sourceTabId = ctx.sourceTabId;
    const safeSourcePath = (() => {
      try {
        const u = new URL(ctx.sourceUrl || '');
        return `${u.origin}${u.pathname}`;
      } catch {
        return 'unknown';
      }
    })();
    const candidateCount = ctx.candidateTabIds.size;
    clearBulletinExtract();

    const ver = chrome.runtime.getManifest?.().version || '';
    const diagReport = [
      `[校務快轉 v${ver} 去識別化自動診斷報告]`,
      '說明：已去識別化，不含文號、主旨、姓名、內文、Cookie、Token 或網址查詢參數。',
      `時間：${new Date().toISOString()}`,
      '狀態：不能擷取（等待開啟目標公文頁面逾時）',
      `來源路徑：${safeSourcePath}`,
      `偵測到候選分頁數：${candidateCount}`,
      '處理結果：已中止擷取且未開啟插件擷取頁面。'
    ].join('\r\n');
    openSanitizedDiagInTextApp(diagReport).catch(() => {});

    // 找不到正確公文頁面時，不開啟插件擷取視窗，直接通知來源頁提示不能擷取
    if (sourceTabId) {
      chrome.tabs
        .sendMessage(sourceTabId, {
          type: 'NSPS_BULLETIN_EXTRACT_ABORTED',
          message: '不能擷取：找不到正確的公文頁面，已產生去識別化診斷檔並以系統文字軟體開啟。'
        })
        .catch(() => {});
    }
  }, 9000);
  activeBulletinExtract = ctx;
}

function scheduleBulletinPageExtract(ctx, tab) {
  if (!ctx || ctx.done || activeBulletinExtract !== ctx || !tab?.id) return;
  if (!isCyhgDocUrl(tab.url || '')) return;
  ctx.matchedTabId = tab.id;
  if (ctx.settleTimerId) clearTimeout(ctx.settleTimerId);
  // 留 1100ms 讓嘉義縣公文頁內 FKEditor iframe 與文稿總管 RadTreeView 附件節點完成渲染
  ctx.settleTimerId = setTimeout(async () => {
    if (!activeBulletinExtract || activeBulletinExtract !== ctx || ctx.done) return;
    ctx.done = true;
    const targetTabId = tab.id;
    const expectedDocNo = ctx.expectedDocNo;
    const fallbackText = ctx.fallbackText;
    const fallbackTitle = ctx.title;
    clearBulletinExtract();
    try {
      const latestTab = await chrome.tabs.get(targetTabId).catch(() => tab);
      const finalUrl = latestTab?.url || tab.url || '';
      if (!isCyhgDocUrl(finalUrl)) return;
      await dispatchExtractAction(
        {
          type: 'page',
          tabId: targetTabId,
          url: finalUrl,
          title: latestTab?.title || fallbackTitle || '',
          expectedDocNo,
          strictDocOnly: true,
          fallbackText,
          timestamp: Date.now()
        },
        latestTab || tab
      );
    } catch {
      // ignore
    }
  }, 1100);
}

/**
 * 轉寄視窗「按需補抓完整公文與附件清單」背景暫時分頁追蹤器：
 *   - 嚴格鎖定嘉義縣公文系統（edmscloud / odiscloud）與來源分頁，立即背景化不搶前景。
 *   - 擷取本文說明摘要與附件檔名清單後，自動關閉暫時分頁並回傳結果給轉寄預覽視窗。
 */
let activeForwardFetch = null;

function prepareForwardDocFetch({ docNo = '', sourceTabId = 0, sourceWindowId = 0 } = {}) {
  cancelForwardDocFetch();
  activeForwardFetch = {
    docNo: String(docNo || '').match(/\d{6,14}/)?.[0] || '',
    sourceTabId: Number(sourceTabId) || 0,
    sourceWindowId: Number(sourceWindowId) || 0,
    candidateTabIds: new Set(),
    openedTabId: 0,
    startedAt: Date.now(),
    done: false,
    result: null,
    resolver: null,
    timerId: null,
    settleTimerId: null
  };
}

function finishForwardDocFetch(payload) {
  const ctx = activeForwardFetch;
  if (!ctx || ctx.done) return;
  ctx.done = true;
  if (ctx.timerId) clearTimeout(ctx.timerId);
  if (ctx.settleTimerId) clearTimeout(ctx.settleTimerId);

  const tabToClose = ctx.openedTabId;
  const sourceTabId = ctx.sourceTabId;
  activeForwardFetch = null;

  if (tabToClose && tabToClose !== sourceTabId) {
    chrome.tabs.remove(tabToClose).catch(() => {});
  }
  if (sourceTabId) {
    chrome.tabs.update(sourceTabId, { active: true }).catch(() => {});
  }
  if (typeof ctx.resolver === 'function') {
    ctx.resolver(payload);
  }
}

function waitForwardDocFetch(timeoutMs = 10000) {
  const ctx = activeForwardFetch;
  if (!ctx) return Promise.resolve({ status: 'idle' });
  if (ctx.done) return Promise.resolve(ctx.result || { status: 'done' });
  return new Promise((resolve) => {
    ctx.resolver = resolve;
    ctx.timerId = setTimeout(() => {
      finishForwardDocFetch({ status: 'timeout' });
    }, Math.max(3000, Math.min(timeoutMs, 15000)));
  });
}

function cancelForwardDocFetch() {
  if (!activeForwardFetch) return;
  finishForwardDocFetch({ status: 'cancelled' });
}

/**
 * 注入公文分頁所有 frame 唯讀擷取「說明摘要＋附件檔名＋文號核對」（完全自給自足，零連網）
 */
function extractForwardSummaryInFrame() {
  const url = window.location.href || '';
  if (/Editor_File_New\.aspx/i.test(url)) {
    return { skip: true };
  }
  const isVisible = (el) => {
    if (!el || !el.isConnected) return false;
    const st = window.getComputedStyle(el);
    if (!st || st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 || r.height > 0;
  };
  const navDocText = [
    document.getElementById('ctl00_mainNavigation')?.textContent || '',
    document.getElementById('ctl00_MainContent_ucDoc_Manage_RadTreeView_Manage')?.textContent || ''
  ].join(' ');
  const navDocNo = navDocText.match(/(?:公文)?文\s*號\s*[：:]?\s*(\d{6,14})/)?.[1] || '';

  const readField = (id) => {
    const el = document.getElementById(id);
    if (!el || !isVisible(el)) return '';
    return (el.innerText || el.value || '').replace(/\r/g, '').trim();
  };
  const descField = readField('說明');
  const memoField = readField('擬辦');
  const unsegField = readField('不分段有項次');
  const subjectField = readField('主旨');

  const bodyText = document.body ? document.body.innerText || '' : '';
  const hasOfficial = /主\s*旨\s*[：:]/.test(bodyText) && /說\s*明\s*[：:]/.test(bodyText);

  let summaryText = '';
  if (descField || memoField || unsegField) {
    summaryText = [descField, memoField, unsegField].filter(Boolean).join('\n').trim();
  } else if (hasOfficial && !/\/DocEditorHome(?:$|[/?#])/i.test(url)) {
    const descMatch = bodyText.match(/說\s*明\s*[：:]\s*([\s\S]{1,1200})/);
    summaryText = descMatch ? descMatch[1].split(/\n\s*(?:正本|副本|抄本|承辦人|電話|地址)\s*[：:]/)[0].trim() : '';
  }

  // 擷取文稿總管 RadTreeView 附件節點與一般可見附件檔名（排除操作手冊）
  const attNames = [];
  const seenAtt = new Set();
  const pushAtt = (name) => {
    const clean = String(name || '').replace(/\s+/g, ' ').trim();
    if (!clean || clean.length > 120) return;
    if (/操作手冊|使用手冊|公文文號|來文[：:]|簽核紀錄|文稿總管|本文\s*pdf/i.test(clean)) return;
    if (seenAtt.has(clean)) return;
    seenAtt.add(clean);
    attNames.push(clean);
  };

  document.querySelectorAll('[id*="RadTreeView_Manage"] .rtIn, .RadTreeView .rtIn').forEach((rtIn) => {
    const textEl = rtIn.querySelector('.rtText') || rtIn;
    const imgSrc = rtIn.querySelector('img.rtImg')?.getAttribute('src') || '';
    const label = (textEl.innerText || textEl.textContent || '').replace(/\s+/g, ' ').trim();
    if (/AttFile|RefAtt|Attach/i.test(imgSrc) || /^(?:參考)?附\s*件\s*\d*/.test(label)) {
      pushAtt(label);
    }
  });

  const extRe = /([^\s\\/:*?"<>|()（）[\]【】]{1,100}\.(?:pdf|docx?|xlsx?|pptx?|odt|ods|odp|zip|rar|7z|jpe?g|png|csv|txt))/i;
  document.querySelectorAll('a, button, td, span').forEach((el) => {
    if (el.children.length > 1 || !isVisible(el)) return;
    const t = (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim();
    const m = t.match(extRe);
    if (m) pushAtt(m[1]);
  });

  return {
    url,
    navDocNo,
    subjectField,
    summaryText,
    attNames,
    hasOfficial
  };
}

function scheduleForwardDocCapture(ctx, tab) {
  if (!ctx || ctx.done || activeForwardFetch !== ctx || !tab?.id) return;
  if (!isCyhgDocUrl(tab.url || '')) return;
  ctx.openedTabId = tab.id;
  if (ctx.settleTimerId) clearTimeout(ctx.settleTimerId);
  ctx.settleTimerId = setTimeout(async () => {
    if (!activeForwardFetch || activeForwardFetch !== ctx || ctx.done) return;
    try {
      const results = await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        func: extractForwardSummaryInFrame
      });
      const frames = (results || []).map((r) => r?.result).filter((r) => r && !r.skip);
      if (ctx.docNo) {
        const matched = frames.some((f) => f.navDocNo === ctx.docNo || (f.summaryText || '').includes(ctx.docNo));
        if (!matched) {
          finishForwardDocFetch({ status: 'mismatch' });
          return;
        }
      }
      const bestSummary =
        frames
          .map((f) => f.summaryText || '')
          .filter(Boolean)
          .sort((a, b) => b.length - a.length)[0] || '';
      const allAtts = Array.from(new Set(frames.flatMap((f) => f.attNames || [])));
      finishForwardDocFetch({
        status: 'captured',
        summaryText: bestSummary,
        attachmentNames: allAtts
      });
    } catch {
      finishForwardDocFetch({ status: 'error' });
    }
  }, 1200);
}

/**
 * 決行公文「預讀本頁批示」暫時分頁生命週期管理：
 *   - 僅於使用者主動點擊「預讀本頁批示」時啟動，讀完目前頁面即自動停止。
 *   - 嚴格只關閉本次預讀新開出的暫時分頁，絕不誤關使用者原本已開啟的分頁。
 */
let activeOpinionPrefetch = null;

chrome.tabs.onCreated.addListener((tab) => {
  if (!tab?.id) return;

  // 1. 清單頁「貼網」完整公文＋附件擷取追蹤（嚴格限定來源分頁開出且排除擴充功能／外部非公文網址）
  if (
    activeBulletinExtract &&
    !activeBulletinExtract.done &&
    Date.now() - activeBulletinExtract.startedAt <= 6000 &&
    tab.id !== activeBulletinExtract.sourceTabId
  ) {
    const rawUrl = String(tab.pendingUrl || tab.url || '');
    const openerOk = !tab.openerTabId || !activeBulletinExtract.sourceTabId || tab.openerTabId === activeBulletinExtract.sourceTabId;
    const urlAllowed = !rawUrl || rawUrl === 'about:blank' || isCyhgDocUrl(rawUrl);
    if (openerOk && urlAllowed) {
      activeBulletinExtract.candidateTabIds.add(tab.id);
      if (tab.status === 'complete' && isCyhgDocUrl(tab.url || '')) {
        scheduleBulletinPageExtract(activeBulletinExtract, tab);
      }
      return;
    }
  }

  // 1.5 轉寄視窗「按需補抓完整公文與附件清單」背景暫時分頁追蹤
  if (
    activeForwardFetch &&
    !activeForwardFetch.done &&
    Date.now() - activeForwardFetch.startedAt <= 6000 &&
    tab.id !== activeForwardFetch.sourceTabId
  ) {
    const rawUrl = String(tab.pendingUrl || tab.url || '');
    const openerOk = !tab.openerTabId || !activeForwardFetch.sourceTabId || tab.openerTabId === activeForwardFetch.sourceTabId;
    const urlAllowed = !rawUrl || rawUrl === 'about:blank' || isCyhgDocUrl(rawUrl);
    if (openerOk && urlAllowed) {
      activeForwardFetch.candidateTabIds.add(tab.id);
      if (!activeForwardFetch.openedTabId) {
        activeForwardFetch.openedTabId = tab.id;
        // 立即背景化，不搶走轉寄預覽視窗焦點
        if (activeForwardFetch.sourceTabId) {
          chrome.tabs.update(activeForwardFetch.sourceTabId, { active: true }).catch(() => {});
        }
        if (
          tab.windowId &&
          activeForwardFetch.sourceWindowId &&
          tab.windowId !== activeForwardFetch.sourceWindowId
        ) {
          chrome.windows.update(tab.windowId, { state: 'minimized' }).catch(() => {});
          chrome.windows.update(activeForwardFetch.sourceWindowId, { focused: true }).catch(() => {});
        }
      }
      if (tab.status === 'complete' && isCyhgDocUrl(tab.url || '')) {
        scheduleForwardDocCapture(activeForwardFetch, tab);
      }
      return;
    }
  }

  // 2. 決行公文「預讀本頁批示」背景暫時分頁追蹤
  if (!activeOpinionPrefetch) return;
  // 僅追蹤預讀啟動後 6 秒內由系統開啟的新分頁
  if (Date.now() - activeOpinionPrefetch.startedAt > 6000) return;
  if (!activeOpinionPrefetch.openedTabId) {
    activeOpinionPrefetch.openedTabId = tab.id;
    activeOpinionPrefetch.openedWindowId = tab.windowId || 0;
    // 立刻背景化：把焦點鎖回原本的決行清單分頁／視窗，不搶前景畫面
    if (activeOpinionPrefetch.sourceTabId) {
      chrome.tabs.update(activeOpinionPrefetch.sourceTabId, { active: true }).catch(() => {});
    }
    if (
      tab.windowId &&
      activeOpinionPrefetch.sourceWindowId &&
      tab.windowId !== activeOpinionPrefetch.sourceWindowId
    ) {
      chrome.windows.update(tab.windowId, { state: 'minimized' }).catch(() => {});
      chrome.windows.update(activeOpinionPrefetch.sourceWindowId, { focused: true }).catch(() => {});
    }
  }
});

chrome.tabs.onActivated.addListener((activeInfo) => {
  if (!activeOpinionPrefetch || activeOpinionPrefetch.done) return;
  if (activeInfo.tabId === activeOpinionPrefetch.openedTabId && activeOpinionPrefetch.sourceTabId) {
    chrome.tabs.update(activeOpinionPrefetch.sourceTabId, { active: true }).catch(() => {});
  }
});

function prepareOpinionPrefetch(docNo, sourceTabId, sourceWindowId = 0) {
  cancelOpinionPrefetch();
  activeOpinionPrefetch = {
    docNo: String(docNo || '').trim(),
    sourceTabId: Number(sourceTabId) || 0,
    sourceWindowId: Number(sourceWindowId) || 0,
    openedTabId: 0,
    openedWindowId: 0,
    startedAt: Date.now(),
    done: false,
    result: null,
    resolver: null,
    timerId: null
  };
}

function finishOpinionPrefetch(status, opinion = '') {
  const ctx = activeOpinionPrefetch;
  if (!ctx || ctx.done) return;
  ctx.done = true;
  if (ctx.timerId) clearTimeout(ctx.timerId);

  const tabToClose = ctx.openedTabId;
  const sourceTabId = ctx.sourceTabId;
  activeOpinionPrefetch = null;

  if (tabToClose && tabToClose !== sourceTabId) {
    chrome.tabs.remove(tabToClose).catch(() => {});
  }
  if (sourceTabId) {
    chrome.tabs.update(sourceTabId, { active: true }).catch(() => {});
  }
  if (typeof ctx.resolver === 'function') {
    ctx.resolver({ status, opinion });
  }
}

function handleOpinionPrefetchCaptured(docNo, opinion, senderTabId) {
  const ctx = activeOpinionPrefetch;
  if (!ctx || ctx.done) return;
  const sameDoc = !ctx.docNo || !docNo || ctx.docNo === docNo;
  const isTrackedTab =
    (ctx.openedTabId && senderTabId === ctx.openedTabId) ||
    (!ctx.openedTabId && senderTabId && senderTabId !== ctx.sourceTabId);
  if (!sameDoc || !isTrackedTab) return;
  if (!ctx.openedTabId && senderTabId && senderTabId !== ctx.sourceTabId) {
    ctx.openedTabId = senderTabId;
  }
  finishOpinionPrefetch('captured', opinion);
}

function waitOpinionPrefetch(timeoutMs = 8000) {
  const ctx = activeOpinionPrefetch;
  if (!ctx) return Promise.resolve({ status: 'idle', opinion: '' });
  if (ctx.done) return Promise.resolve(ctx.result || { status: 'done', opinion: '' });

  return new Promise((resolve) => {
    ctx.resolver = resolve;
    ctx.timerId = setTimeout(() => {
      finishOpinionPrefetch('timeout', '');
    }, Math.max(2500, Math.min(timeoutMs, 15000)));
  });
}

function cancelOpinionPrefetch() {
  if (!activeOpinionPrefetch) return;
  finishOpinionPrefetch('cancelled', '');
}

async function dispatchExtractAction(pendingAction, tab) {
  await chrome.storage.local.set({ pendingContextExtract: pendingAction });
  await openAssistantUiForTab(tab);

  // 給新開視窗短暫初始化時間，並送出即時通知（若剛開啟也會在 bootstrap 時讀取 storage）
  chrome.runtime
    .sendMessage({
      type: 'CONTEXT_EXTRACT_READY',
      payload: pendingAction
    })
    .catch(() => {});
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === MENU_ID_OPEN_SIDEPANEL) {
    if (chrome.sidePanel?.open && tab?.windowId) {
      await chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    }
    return;
  }

  if (!tab?.id) return;

  const pendingAction =
    info.menuItemId === MENU_ID_EXTRACT_SELECTION
      ? {
          type: 'selection',
          tabId: tab.id,
          text: info.selectionText || '',
          url: info.pageUrl || tab.url || '',
          title: tab.title || '',
          timestamp: Date.now()
        }
      : {
          type: 'page',
          tabId: tab.id,
          url: info.pageUrl || tab.url || '',
          title: tab.title || '',
          timestamp: Date.now()
        };

  await dispatchExtractAction(pendingAction, tab);
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'extract-current-page') return;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id) return;

  await dispatchExtractAction(
    {
      type: 'page',
      tabId: tab.id,
      url: tab.url || '',
      title: tab.title || '',
      timestamp: Date.now()
    },
    tab
  );
});

async function recordLastWebTab(tab) {
  if (!tab?.id || !/^https?:\/\//i.test(tab.url || '')) return;
  await chrome.storage.local
    .set({
      lastFocusedWebTabId: tab.id,
      lastFocusedWebTabAt: Date.now()
    })
    .catch(() => {});
}

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    await recordLastWebTab(tab);
  } catch {
    // Ignore closed tab
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  // 清單頁「貼網」開啟公文分頁載入完成後，嚴格核對嘉義縣公文網域才觸發整頁多框架擷取
  if (
    activeBulletinExtract &&
    !activeBulletinExtract.done &&
    activeBulletinExtract.candidateTabIds.has(tabId) &&
    changeInfo.status === 'complete' &&
    isCyhgDocUrl(tab?.url || '')
  ) {
    scheduleBulletinPageExtract(activeBulletinExtract, tab);
  }

  // 轉寄視窗「按需補抓完整公文」背景分頁載入完成後擷取摘要與附件清單
  if (
    activeForwardFetch &&
    !activeForwardFetch.done &&
    activeForwardFetch.candidateTabIds.has(tabId) &&
    changeInfo.status === 'complete' &&
    isCyhgDocUrl(tab?.url || '')
  ) {
    scheduleForwardDocCapture(activeForwardFetch, tab);
  }

  if (!tab?.active) return;
  if (!changeInfo.url && changeInfo.status !== 'complete') return;
  if (!/^https?:\/\//i.test(tab.url || '')) return;
  try {
    const win = tab.windowId ? await chrome.windows.get(tab.windowId) : null;
    if (!win || win.focused) {
      await recordLastWebTab(tab);
    }
  } catch {
    // Ignore inaccessible window
  }
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  try {
    const stored = await chrome.storage.local.get('lastFocusedWebTabId');
    if (stored?.lastFocusedWebTabId === tabId) {
      await chrome.storage.local.remove(['lastFocusedWebTabId', 'lastFocusedWebTabAt']);
    }
  } catch {
    // Ignore storage error
  }
});

chrome.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, windowId });
    await recordLastWebTab(tab);
  } catch {
    // Ignore inaccessible window
  }
});


