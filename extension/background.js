const MENU_ID_EXTRACT_SELECTION = 'nsps-extract-selection';
const MENU_ID_EXTRACT_PAGE = 'nsps-extract-page';

chrome.runtime.onInstalled.addListener(() => {
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }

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
});

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab?.id) return;

  try {
    await chrome.sidePanel.open({ windowId: tab.windowId });
  } catch {
    // Side panel may already be open or unsupported in older Chromium.
  }

  const pendingAction =
    info.menuItemId === MENU_ID_EXTRACT_SELECTION
      ? {
          type: 'selection',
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

  await chrome.storage.local.set({ pendingContextExtract: pendingAction });

  chrome.runtime.sendMessage({
    type: 'CONTEXT_EXTRACT_READY',
    payload: pendingAction
  }).catch(() => {
    // Side panel will pick up pendingContextExtract on load.
  });
});
