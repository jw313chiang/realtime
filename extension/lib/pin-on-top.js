/**
 * 全視窗最上層置頂管理器（Document Picture-in-Picture API + 優雅降級相容模式）
 * 100% 本機執行、零外部依賴。
 */

/**
 * 檢查目前瀏覽器環境是否支援 Document Picture-in-Picture（Chrome / Edge 116+ 桌面版）
 * @param {Window} [win]
 * @returns {boolean}
 */
export function isDocumentPipSupported(win = typeof window !== 'undefined' ? window : null) {
  return Boolean(
    win &&
      win.documentPictureInPicture &&
      typeof win.documentPictureInPicture.requestWindow === 'function'
  );
}

/**
 * 根據視窗尺寸建議合理的置頂浮動視窗大小
 * @param {{ availWidth?: number, availHeight?: number }} [screenLike]
 * @returns {{ width: number, height: number }}
 */
export function computePipWindowSize(screenLike = typeof screen !== 'undefined' ? screen : null) {
  const availW = Number(screenLike?.availWidth) || 1366;
  const availH = Number(screenLike?.availHeight) || 768;
  const width = Math.min(460, Math.max(380, Math.round(availW * 0.3)));
  const height = Math.min(780, Math.max(560, Math.round(availH * 0.84)));
  return { width, height };
}

/**
 * 在置頂浮動視窗或獨立視窗模式下，自動選出使用者最新檢視或操作的可擷取網頁／公文分頁。
 * 僅從各視窗「目前啟用中（active）」的可擷取分頁挑選，並以 lastAccessed / lastFocusedWebTabAt
 * 最新者優先，避免誤抓背景舊分頁。
 * @param {{
 *   currentActiveTab?: { id?: number, url?: string } | null,
 *   windows?: Array<{ id?: number, type?: string, focused?: boolean, tabs?: Array<any> }>,
 *   lastFocusedWebTabId?: number | null,
 *   lastFocusedWebTabAt?: number,
 *   isExtractableUrl: (url: string) => boolean
 * }} params
 */
export function selectAutoTargetTab({
  currentActiveTab = null,
  windows = [],
  lastFocusedWebTabId = null,
  lastFocusedWebTabAt = 0,
  isExtractableUrl
}) {
  if (currentActiveTab?.id && isExtractableUrl(currentActiveTab.url || '')) {
    return currentActiveTab;
  }

  const activeCandidates = [];
  for (const win of windows || []) {
    for (const tab of win.tabs || []) {
      if (!tab?.active || !tab.id || !isExtractableUrl(tab.url || '')) continue;
      const accessed = Number(tab.lastAccessed) || 0;
      const recorded = tab.id === lastFocusedWebTabId ? Number(lastFocusedWebTabAt) || 0 : 0;
      activeCandidates.push({
        tab,
        recency: Math.max(accessed, recorded),
        isLastRecorded: tab.id === lastFocusedWebTabId,
        isFocusedWin: Boolean(win.focused),
        isPopup: win.type === 'popup'
      });
    }
  }

  if (activeCandidates.length === 0) {
    return null;
  }

  activeCandidates.sort((a, b) => {
    if (a.recency !== b.recency) return b.recency - a.recency;
    if (a.isLastRecorded !== b.isLastRecorded) return a.isLastRecorded ? -1 : 1;
    if (a.isFocusedWin !== b.isFocusedWin) return a.isFocusedWin ? -1 : 1;
    if (a.isPopup !== b.isPopup) return a.isPopup ? -1 : 1;
    return (b.tab.id || 0) - (a.tab.id || 0);
  });

  return activeCandidates[0].tab;
}

export class AlwaysOnTopManager {
  /**
   * @param {{
   *   rootEl: HTMLElement,
   *   modalEl?: HTMLElement | null,
   *   hostNoticeEl?: HTMLElement | null,
   *   cssHref?: string,
   *   title?: string,
   *   onStateChange?: (state: { mode: 'normal' | 'pip' | 'fallback', supported: boolean }) => void
   * }} options
   */
  constructor(options) {
    this.rootEl = options.rootEl;
    this.modalEls = Array.isArray(options.modalEls)
      ? options.modalEls.filter(Boolean)
      : options.modalEl
        ? [options.modalEl]
        : [];
    this.hostNoticeEl = options.hostNoticeEl || null;
    this.cssHref = options.cssHref || '';
    this.title = options.title || '校務快轉（置頂）';
    this.onStateChange = typeof options.onStateChange === 'function' ? options.onStateChange : () => {};

    /** @type {Window | null} */
    this.pipWindow = null;
    this.fallbackPinned = false;
    this.minimizedOpenerWindowId = null;
    this._restoring = false;
  }

  get supported() {
    return isDocumentPipSupported(window);
  }

  isPipActive() {
    return Boolean(this.pipWindow && !this.pipWindow.closed);
  }

  isPinned() {
    return this.isPipActive() || this.fallbackPinned;
  }

  getMode() {
    if (this.isPipActive()) return 'pip';
    if (this.fallbackPinned) return 'fallback';
    return 'normal';
  }

  /** @returns {Window} */
  getActiveWindow() {
    return this.isPipActive() ? this.pipWindow : window;
  }

  /** @returns {Document} */
  getActiveDocument() {
    return this.isPipActive() ? this.pipWindow.document : document;
  }

  _emitChange() {
    this.onStateChange({
      mode: this.getMode(),
      supported: this.supported
    });
  }

  /**
   * 開啟真正的作業系統層級最上層置頂視窗（Document PiP）
   * 注意：必須由使用者點擊事件（user gesture）直接觸發。
   * @param {{ minimizeLauncher?: boolean }} [opts]
   */
  async openPip(opts = {}) {
    if (this.isPipActive()) {
      try {
        this.pipWindow.focus();
      } catch {
        // Ignore focus errors
      }
      return { ok: true, mode: 'pip', reused: true };
    }

    if (!this.supported) {
      return { ok: false, reason: 'unsupported' };
    }

    const { width, height } = computePipWindowSize();
    let pipWin;
    try {
      pipWin = await window.documentPictureInPicture.requestWindow({
        width,
        height,
        disallowReturnToOpener: false,
        preferInitialWindowPlacement: false
      });
    } catch (err) {
      return { ok: false, reason: 'request_failed', error: err };
    }

    this.pipWindow = pipWin;
    this.fallbackPinned = false;

    const pipDoc = pipWin.document;
    pipDoc.documentElement.lang = 'zh-TW';
    const currentThemeAttr = document.documentElement.getAttribute('data-sf-theme');
    if (currentThemeAttr) {
      pipDoc.documentElement.setAttribute('data-sf-theme', currentThemeAttr);
    } else {
      pipDoc.documentElement.removeAttribute('data-sf-theme');
    }
    pipDoc.title = this.title;

    // 注入與原視窗相同的樣式表（純本機擴充功能資源，零外部 CDN）
    const styleHrefs = new Set();
    if (this.cssHref) styleHrefs.add(this.cssHref);
    document.querySelectorAll('link[rel="stylesheet"]').forEach((link) => {
      if (link.href) styleHrefs.add(link.href);
    });
    for (const href of styleHrefs) {
      const linkEl = pipDoc.createElement('link');
      linkEl.rel = 'stylesheet';
      linkEl.href = href;
      pipDoc.head.appendChild(linkEl);
    }

    pipDoc.body.className = 'pip-window-body';
    pipDoc.body.append(this.rootEl);
    for (const modal of this.modalEls) {
      pipDoc.body.append(modal);
    }

    if (this.hostNoticeEl) {
      this.hostNoticeEl.classList.remove('hidden');
    }

    pipWin.addEventListener('pagehide', () => {
      this.restoreFromPip();
    });

    // 若是從獨立啟動視窗開啟，選擇性將背景啟動視窗縮小，只留最上層置頂小幫手
    if (opts.minimizeLauncher && chrome.windows?.getCurrent && chrome.windows?.update) {
      try {
        const curWin = await chrome.windows.getCurrent();
        if (curWin?.id && curWin.type === 'popup') {
          this.minimizedOpenerWindowId = curWin.id;
          await chrome.windows.update(curWin.id, { state: 'minimized' }).catch(() => {});
        }
      } catch {
        this.minimizedOpenerWindowId = null;
      }
    }

    this._emitChange();
    return { ok: true, mode: 'pip', reused: false };
  }

  /**
   * 同步主題屬性（data-sf-theme）至已開啟的置頂視窗
   * @param {string} theme
   */
  syncTheme(theme) {
    if (!this.isPipActive()) return;
    try {
      const pipHtml = this.pipWindow.document?.documentElement;
      if (!pipHtml) return;
      if (theme && theme !== 'warm') {
        pipHtml.setAttribute('data-sf-theme', theme);
      } else {
        pipHtml.removeAttribute('data-sf-theme');
      }
    } catch {
      // 忽略視窗關閉瞬間例外
    }
  }

  /**
   * 關閉置頂視窗並將介面移回原本視窗
   */
  closePip() {
    if (this.isPipActive()) {
      try {
        this.pipWindow.close();
      } catch {
        this.restoreFromPip();
      }
    } else {
      this.restoreFromPip();
    }
  }

  /**
   * 將 DOM 節點安全移回原本的擴充功能頁面
   */
  restoreFromPip() {
    if (this._restoring) return;
    this._restoring = true;
    try {
      this.pipWindow = null;
      if (this.rootEl && this.rootEl.ownerDocument !== document) {
        document.body.prepend(this.rootEl);
      }
      for (const modal of this.modalEls) {
        if (modal && modal.ownerDocument !== document) {
          document.body.append(modal);
        }
      }
      if (this.hostNoticeEl) {
        this.hostNoticeEl.classList.add('hidden');
      }

      const restoreWinId = this.minimizedOpenerWindowId;
      this.minimizedOpenerWindowId = null;
      if (restoreWinId && chrome.windows?.update) {
        chrome.windows.update(restoreWinId, { state: 'normal', focused: true }).catch(() => {});
      }
    } finally {
      this._restoring = false;
      this._emitChange();
    }
  }

  /**
   * 相容模式：在不支援 Document PiP 的環境下切換「操作後自動拉回前置」狀態
   * @param {boolean} enabled
   */
  setFallbackPinned(enabled) {
    this.fallbackPinned = Boolean(enabled);
    this._emitChange();
  }

  /**
   * 聚焦目前使用中的小幫手視窗（PiP 或原視窗）
   */
  async focusSelf() {
    if (this.isPipActive()) {
      try {
        this.pipWindow.focus();
        return true;
      } catch {
        return false;
      }
    }
    if (chrome.windows?.getCurrent && chrome.windows?.update) {
      try {
        const curWin = await chrome.windows.getCurrent();
        if (curWin?.id) {
          await chrome.windows.update(curWin.id, { focused: true, state: 'normal' });
          return true;
        }
      } catch {
        // Ignore
      }
    }
    try {
      window.focus();
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 跨 PiP 安全的純文字剪貼簿寫入（避免 Document is not focused 錯誤）
   * @param {string} text
   */
  async writeClipboardText(text) {
    const activeWin = this.getActiveWindow();
    try {
      if (activeWin.navigator?.clipboard?.writeText) {
        await activeWin.navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fall through to opener clipboard or textarea copy
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fall through
    }

    const doc = this.getActiveDocument();
    const ta = doc.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    doc.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = doc.execCommand('copy');
    } finally {
      ta.remove();
    }
    return ok;
  }

  /**
   * 跨 PiP 安全的富文本（HTML + 純文字）剪貼簿寫入
   * @param {string} html
   * @param {string} plain
   */
  async writeClipboardRich(html, plain) {
    const activeWin = this.getActiveWindow();
    const ClipboardItemCtor = activeWin.ClipboardItem || window.ClipboardItem;
    if (ClipboardItemCtor && activeWin.navigator?.clipboard?.write) {
      try {
        const item = new ClipboardItemCtor({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([plain], { type: 'text/plain' })
        });
        await activeWin.navigator.clipboard.write([item]);
        return 'rich';
      } catch {
        // Fall through to plain text
      }
    }

    await this.writeClipboardText(plain);
    return 'plain';
  }

  /**
   * 在瀏覽器主視窗開啟外部網址（避免被困在 PiP 迷你視窗中）
   * @param {string} url
   */
  async openExternalUrl(url) {
    if (!url) return;
    if (chrome.tabs?.create) {
      try {
        const windows = await chrome.windows.getAll({ windowTypes: ['normal'] }).catch(() => []);
        const targetWin = windows.find((w) => w.focused) || windows[0];
        if (targetWin?.id) {
          await chrome.tabs.create({ windowId: targetWin.id, url, active: true });
          await chrome.windows.update(targetWin.id, { focused: true }).catch(() => {});
          return;
        }
        await chrome.tabs.create({ url, active: true });
        return;
      } catch {
        // Fall through
      }
    }
    window.open(url, '_blank', 'noopener');
  }

  /**
   * 跨 PiP 安全觸發 Blob 下載（如 .ics）
   * @param {Blob} blob
   * @param {string} filename
   */
  triggerDownload(blob, filename) {
    const doc = this.getActiveDocument();
    const url = URL.createObjectURL(blob);
    const a = doc.createElement('a');
    a.href = url;
    a.download = filename;
    doc.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /**
   * 跨 PiP 安全的確認視窗
   * @param {string} message
   * @returns {boolean}
   */
  confirm(message) {
    return this.getActiveWindow().confirm(message);
  }
}
