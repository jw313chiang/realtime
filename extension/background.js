const MENU_ID_EXTRACT_SELECTION = 'nsps-extract-selection';
const MENU_ID_EXTRACT_PAGE = 'nsps-extract-page';

function configureSidePanelBehavior() {
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }
}

// Service worker 啟動時即確保點擊工具列圖示會開啟側邊欄
configureSidePanelBehavior();

function registerContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_ID_EXTRACT_SELECTION,
      title: '擷取選取文字 → 南新公佈欄／行事曆小幫手',
      contexts: ['selection']
    });
    chrome.contextMenus.create({
      id: MENU_ID_EXTRACT_PAGE,
      title: '擷取整頁內容 → 南新公佈欄／行事曆小幫手',
      contexts: ['page', 'frame']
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
 * 在一般視窗優先開啟側邊欄；若目前是公文系統的「彈出視窗（type: popup）」或瀏覽器不支援側邊欄，
 * 則自動開啟（或聚焦）獨立的小幫手浮動視窗，確保在沒有工具列的彈出視窗中也能正常使用。
 * @param {chrome.tabs.Tab | undefined} tab
 */
async function openAssistantUiForTab(tab) {
  let isNormalWindow = false;
  if (tab?.windowId) {
    try {
      const win = await chrome.windows.get(tab.windowId);
      isNormalWindow = win?.type === 'normal';
    } catch {
      isNormalWindow = false;
    }
  }

  if (isNormalWindow && chrome.sidePanel?.open && tab?.windowId) {
    try {
      await chrome.sidePanel.open({ windowId: tab.windowId });
      return 'sidepanel';
    } catch {
      // Fallback to companion popup window below
    }
  }

  // 檢查是否已有開啟中的獨立小幫手視窗，若有則直接聚焦
  const panelUrl = chrome.runtime.getURL('sidepanel.html');
  const existingTabs = await chrome.tabs.query({ url: `${panelUrl}*` });
  if (existingTabs.length > 0 && existingTabs[0].windowId) {
    await chrome.windows.update(existingTabs[0].windowId, { focused: true });
    return 'window-reused';
  }

  await chrome.windows.create({
    url: `${panelUrl}?mode=window`,
    type: 'popup',
    width: 460,
    height: 780
  });
  return 'window-created';
}

/**
 * 若瀏覽器不支援 openPanelOnActionClick，點擊圖示時仍能開啟小幫手視窗
 */
chrome.action.onClicked.addListener(async (tab) => {
  await openAssistantUiForTab(tab);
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
  await chrome.storage.local.set({ lastFocusedWebTabId: tab.id }).catch(() => {});
}

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    await recordLastWebTab(tab);
  } catch {
    // Ignore closed tab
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

