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
  if (msg?.type === 'OPEN_ASSISTANT_PANEL') {
    openAssistantUiForTab(sender?.tab)
      .then((result) => sendResponse({ ok: true, result }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || 'open assistant failed' }));
    return true;
  }
  return false;
});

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

chrome.tabs.onUpdated.addListener(async (_tabId, changeInfo, tab) => {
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


