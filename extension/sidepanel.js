import { parseInput } from './lib/parsers.js';
import {
  extractCalendarEvents,
  buildGoogleCalendarUrl,
  buildIcsContent,
  formatIsoDate
} from './lib/calendar.js';
import { formatBulletin, escapeHtml } from './lib/formatter.js';
import { buildDownloadPath } from './lib/attachments.js';
import {
  extractFrameContent,
  selectBestFrameResult,
  clickAttachmentInFrame,
  fetchAttachmentInFrame,
  inspectAttachmentStructureInFrame
} from './content/extractor.js';
import { fillTadnewsForm } from './content/tadnews-autofill.js';

const STORAGE_KEY_HISTORY = 'nspsExtractHistory';
const MAX_HISTORY = 8;

const SAMPLE_OFFICIAL_DOC = `嘉義縣政府 函
機關地址：61249嘉義縣太保市祥和一路東段1號
承辦人：林小明
電話：05-3620123轉8910
電子信箱：demo@mail.cyhg.gov.tw

受文者：嘉義縣太保市南新國民小學
發文日期：中華民國115年12月22日
發文字號：府教社字第1150312456號
速別：普通件
密等及解密條件或保密期限：
附件：實施計畫.pdf、報名表.docx

主旨：函轉本縣115學年度「數位閱讀與AI教學應用」教師增能研習實施計畫，請貴校鼓勵教師踴躍報名參加並惠予公假登記，請查照。

說明：
一、依據嘉義縣115學年度精進國民中小學教師教學專業與課程品質整體推動計畫辦理。
二、旨揭研習資訊如下：
(一)研習時間：115年12月30日（星期三）下午1時30分至4時30分。
(二)研習地點：嘉義縣太保市南新國民小學第一棟四樓視聽教室。
(三)報名期限：即日起至115年12月28日止，請至全國教師在職進修資訊網（https://www3.inservice.edu.tw/）完成線上報名，課程代碼：4567890。
三、本案全程參與者核予研習時數3小時，請貴校惠予參加教師公假派代。
四、檢附實施計畫及報名表各1份。

正本：本縣各國民小學
副本：本府教育處社會教育科`;

const state = {
  rawText: '',
  pageMeta: { url: '', title: '', links: [] },
  lastExtractedTabId: null,
  forceMode: 'auto',
  parsed: null,
  events: [],
  attachments: [],
  bulletin: { title: '', html: '', plainText: '', suggestedTag: '公告', suggestedOffice: '教務處' },
  viewMode: 'preview', // 'preview' | 'plain'
  activeTab: 'bulletin',
  history: []
};

// DOM Elements
const el = {
  btnExtractTab: document.getElementById('btn-extract-tab'),
  btnTogglePaste: document.getElementById('btn-toggle-paste'),
  btnLoadSample: document.getElementById('btn-load-sample'),
  selectSourceTab: document.getElementById('select-source-tab'),
  btnRefreshTabs: document.getElementById('btn-refresh-tabs'),
  pasteDrawer: document.getElementById('paste-drawer'),
  manualRawText: document.getElementById('manual-raw-text'),
  btnParseManual: document.getElementById('btn-parse-manual'),
  btnClearManual: document.getElementById('btn-clear-manual'),
  statusBanner: document.getElementById('status-banner'),

  tabBtnBulletin: document.getElementById('tab-btn-bulletin'),
  tabBtnCalendar: document.getElementById('tab-btn-calendar'),
  calendarCountBadge: document.getElementById('calendar-count-badge'),

  emptyState: document.getElementById('empty-state'),
  panelBulletin: document.getElementById('panel-bulletin'),
  panelCalendar: document.getElementById('panel-calendar'),

  chipSourceType: document.getElementById('chip-source-type'),
  chipSuggestedTag: document.getElementById('chip-suggested-tag'),
  chipSuggestedOffice: document.getElementById('chip-suggested-office'),
  selectParseMode: document.getElementById('select-parse-mode'),
  selectTemplate: document.getElementById('select-template'),

  optSimplifyTitle: document.getElementById('opt-simplify-title'),
  optIncludeAgency: document.getElementById('opt-include-agency'),
  optIncludeDocNumber: document.getElementById('opt-include-doc-number'),
  optIncludeDates: document.getElementById('opt-include-dates'),
  optIncludeAttachments: document.getElementById('opt-include-attachments'),
  optIncludeUrl: document.getElementById('opt-include-url'),
  optIncludeContact: document.getElementById('opt-include-contact'),

  bulletinTitle: document.getElementById('bulletin-title'),
  bulletinPreview: document.getElementById('bulletin-preview'),
  bulletinPlaintext: document.getElementById('bulletin-plaintext'),
  btnViewPreview: document.getElementById('btn-view-preview'),
  btnViewPlain: document.getElementById('btn-view-plain'),

  attachmentsCard: document.getElementById('attachments-card'),
  attachmentsCount: document.getElementById('attachments-count'),
  attachmentsEmpty: document.getElementById('attachments-empty'),
  attachmentsList: document.getElementById('attachments-list'),
  attachmentsFooter: document.getElementById('attachments-footer'),
  optAutoAttach: document.getElementById('opt-auto-attach'),
  btnDownloadAttachments: document.getElementById('btn-download-attachments'),
  btnOpenDownloads: document.getElementById('btn-open-downloads'),
  btnDebugAttachments: document.getElementById('btn-debug-attachments'),

  btnAutofillNsps: document.getElementById('btn-autofill-nsps'),
  btnCopyRich: document.getElementById('btn-copy-rich'),
  btnCopyPlain: document.getElementById('btn-copy-plain'),

  calSelectionSummary: document.getElementById('cal-selection-summary'),
  btnAddCustomEvent: document.getElementById('btn-add-custom-event'),
  calendarEventsList: document.getElementById('calendar-events-list'),
  btnDownloadIcs: document.getElementById('btn-download-ics'),
  btnOpenGcalSelected: document.getElementById('btn-open-gcal-selected'),

  historyCount: document.getElementById('history-count'),
  historyList: document.getElementById('history-list')
};

function showStatus(message, type = 'info') {
  el.statusBanner.textContent = message;
  el.statusBanner.className = `status-banner ${type}`;
}

function getFormatOptions() {
  return {
    template: el.selectTemplate.value,
    simplifyTitle: el.optSimplifyTitle.checked,
    includeAgency: el.optIncludeAgency.checked,
    includeDocNumber: el.optIncludeDocNumber.checked,
    includeDatesSummary: el.optIncludeDates.checked,
    includeAttachments: el.optIncludeAttachments.checked,
    includeSourceUrl: el.optIncludeUrl.checked,
    includeContact: el.optIncludeContact.checked
  };
}

function switchTab(tabName) {
  state.activeTab = tabName;
  const isBulletin = tabName === 'bulletin';
  el.tabBtnBulletin.classList.toggle('active', isBulletin);
  el.tabBtnBulletin.setAttribute('aria-selected', String(isBulletin));
  el.tabBtnCalendar.classList.toggle('active', !isBulletin);
  el.tabBtnCalendar.setAttribute('aria-selected', String(!isBulletin));

  if (!state.parsed) return;
  el.panelBulletin.classList.toggle('hidden', !isBulletin);
  el.panelCalendar.classList.toggle('hidden', isBulletin);
}

function regenerateBulletin() {
  if (!state.parsed) return;
  state.bulletin = formatBulletin(state.parsed, state.events, getFormatOptions());

  el.chipSourceType.textContent =
    state.parsed.sourceType === 'official_doc' ? '公文格式' : '一般網頁';
  el.chipSuggestedTag.textContent = `建議標籤：${state.bulletin.suggestedTag}`;
  el.chipSuggestedOffice.textContent = `建議處室：${state.bulletin.suggestedOffice}`;

  el.bulletinTitle.value = state.bulletin.title;
  el.bulletinPreview.innerHTML = state.bulletin.html;
  el.bulletinPlaintext.value = state.bulletin.plainText;
}

function renderCalendarEvents() {
  const events = state.events;
  const selectedCount = events.filter((e) => e.selected).length;

  el.calendarCountBadge.textContent = String(selectedCount);
  el.calSelectionSummary.textContent = `已勾選 ${selectedCount} / ${events.length} 筆事件`;

  if (events.length === 0) {
    el.calendarEventsList.innerHTML = `
      <div class="empty-state">
        <p>這份內容中沒有自動偵測到明確日期，你可以點右上角「＋ 手動新增」建立行事曆事件。</p>
      </div>
    `;
    return;
  }

  el.calendarEventsList.innerHTML = events
    .map(
      (ev, index) => `
      <article class="event-card ${ev.selected ? '' : 'unchecked'}" data-idx="${index}">
        <div class="event-header">
          <label class="event-check-label">
            <input type="checkbox" class="ev-check" ${ev.selected ? 'checked' : ''} />
            <span>納入行事曆</span>
          </label>
          <span class="event-tag ${ev.isDocIssueDate ? 'issue-date' : ''}">
            ${escapeHtml(ev.label || '重要日期')}
          </span>
        </div>

        <input
          type="text"
          class="event-input ev-title"
          value="${escapeHtml(ev.title)}"
          placeholder="事件標題"
        />

        <div class="event-field-grid">
          <div>
            <label class="field-label">開始日期</label>
            <input type="date" class="event-input ev-start-date" value="${escapeHtml(ev.startDate)}" />
          </div>
          <div>
            <label class="field-label">結束日期</label>
            <input type="date" class="event-input ev-end-date" value="${escapeHtml(ev.endDate || ev.startDate)}" />
          </div>
        </div>

        <div class="event-field-grid">
          <label class="checkbox-item" style="grid-column: span 2; margin-top: 2px;">
            <input type="checkbox" class="ev-allday" ${ev.allDay ? 'checked' : ''} />
            <span>全天事件</span>
          </label>
          <div class="${ev.allDay ? 'hidden' : ''}">
            <label class="field-label">開始時間</label>
            <input type="time" class="event-input ev-start-time" value="${escapeHtml(ev.startTime || '09:00')}" />
          </div>
          <div class="${ev.allDay ? 'hidden' : ''}">
            <label class="field-label">結束時間</label>
            <input type="time" class="event-input ev-end-time" value="${escapeHtml(ev.endTime || '10:00')}" />
          </div>
        </div>

        <div style="margin-top: 6px;">
          <input
            type="text"
            class="event-input ev-location"
            value="${escapeHtml(ev.location || '')}"
            placeholder="地點（選填）"
          />
        </div>

        ${ev.context ? `<div class="event-context">來源句：${escapeHtml(ev.context)}</div>` : ''}

        <div class="event-card-footer">
          <button type="button" class="btn-delete-ev" data-action="delete">移除</button>
          <button type="button" class="btn btn-secondary btn-sm" data-action="open-gcal">
            單筆加入 Google 日曆 ↗
          </button>
        </div>
      </article>
    `
    )
    .join('');

  // 綁定卡片事件
  el.calendarEventsList.querySelectorAll('.event-card').forEach((card) => {
    const idx = Number(card.dataset.idx);
    const ev = state.events[idx];

    card.querySelector('.ev-check').addEventListener('change', (e) => {
      ev.selected = e.target.checked;
      renderCalendarEvents();
      regenerateBulletin();
    });

    card.querySelector('.ev-title').addEventListener('input', (e) => {
      ev.title = e.target.value;
    });

    card.querySelector('.ev-start-date').addEventListener('change', (e) => {
      ev.startDate = e.target.value;
      if (!ev.endDate || ev.endDate < ev.startDate) ev.endDate = ev.startDate;
      renderCalendarEvents();
      regenerateBulletin();
    });

    card.querySelector('.ev-end-date').addEventListener('change', (e) => {
      ev.endDate = e.target.value;
      regenerateBulletin();
    });

    card.querySelector('.ev-allday').addEventListener('change', (e) => {
      ev.allDay = e.target.checked;
      if (!ev.allDay && !ev.startTime) {
        ev.startTime = '09:00';
        ev.endTime = '10:00';
      }
      renderCalendarEvents();
      regenerateBulletin();
    });

    const startTimeInput = card.querySelector('.ev-start-time');
    if (startTimeInput) {
      startTimeInput.addEventListener('change', (e) => {
        ev.startTime = e.target.value;
        regenerateBulletin();
      });
    }

    const endTimeInput = card.querySelector('.ev-end-time');
    if (endTimeInput) {
      endTimeInput.addEventListener('change', (e) => {
        ev.endTime = e.target.value;
        regenerateBulletin();
      });
    }

    card.querySelector('.ev-location').addEventListener('input', (e) => {
      ev.location = e.target.value;
      regenerateBulletin();
    });

    card.querySelector('[data-action="delete"]').addEventListener('click', () => {
      state.events.splice(idx, 1);
      renderCalendarEvents();
      regenerateBulletin();
    });

    card.querySelector('[data-action="open-gcal"]').addEventListener('click', () => {
      const url = buildGoogleCalendarUrl(ev);
      window.open(url, '_blank', 'noopener');
    });
  });
}

async function saveHistoryEntry() {
  if (!state.parsed) return;
  const entry = {
    id: `${Date.now()}`,
    savedAt: new Date().toLocaleString('zh-TW', { hour12: false }),
    title: state.bulletin.title || state.parsed.subject || '未命名擷取',
    sourceType: state.parsed.sourceType,
    rawText: state.rawText,
    pageMeta: state.pageMeta
  };

  state.history = [
    entry,
    ...state.history.filter((h) => h.title !== entry.title || h.rawText !== entry.rawText)
  ].slice(0, MAX_HISTORY);

  await chrome.storage.local.set({ [STORAGE_KEY_HISTORY]: state.history });
  renderHistory();
}

function renderHistory() {
  el.historyCount.textContent = String(state.history.length);
  if (state.history.length === 0) {
    el.historyList.innerHTML = '<li style="color:#64748b;font-size:11.5px;">尚無本機紀錄</li>';
    return;
  }
  el.historyList.innerHTML = state.history
    .map(
      (item, idx) => `
      <li>
        <button type="button" class="history-item-btn" data-hidx="${idx}" title="${escapeHtml(item.title)}">
          ${item.sourceType === 'official_doc' ? '📄' : '🌐'} ${escapeHtml(item.title)}
        </button>
      </li>
    `
    )
    .join('');

  el.historyList.querySelectorAll('.history-item-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = state.history[Number(btn.dataset.hidx)];
      if (!item) return;
      state.attachments = [];
      renderAttachments();
      processExtractedContent(item.rawText, item.pageMeta, { saveToHistory: false });
      showStatus(`已載入本機紀錄：${item.title}`, 'info');
    });
  });
}

function processExtractedContent(rawText, pageMeta = {}, { saveToHistory = true } = {}) {
  const cleaned = (rawText || '').trim();
  if (!cleaned) {
    showStatus('沒有擷取到文字內容。若為 PDF 公文，請按「📋 貼上文字」手動貼上。', 'warn');
    return;
  }

  state.rawText = cleaned;
  state.pageMeta = pageMeta;
  state.parsed = parseInput(cleaned, pageMeta, state.forceMode);
  state.events = extractCalendarEvents(state.parsed);

  // 根據是否為內網公文系統自動設定「附上來源網址」預設值
  el.optIncludeUrl.checked = Boolean(state.parsed.sourceUrl && !state.parsed.isInternalSource);

  el.emptyState.classList.add('hidden');
  switchTab(state.activeTab);
  renderCalendarEvents();
  regenerateBulletin();

  if (saveToHistory) {
    saveHistoryEntry().catch(() => {});
  }
}

function isExtractableUrl(url = '') {
  return /^https?:\/\//i.test(url);
}

/**
 * 列出所有開啟中的一般分頁與公文彈出視窗（排除瀏覽器系統頁與擴充功能頁）
 */
async function refreshSourceTabs(preferredTabId = null) {
  if (!el.selectSourceTab) return;
  try {
    const windows = await chrome.windows.getAll({ populate: true });
    const previousValue = preferredTabId ? String(preferredTabId) : el.selectSourceTab.value;
    const candidates = [];

    for (const win of windows) {
      const isPopup = win.type === 'popup';
      for (const tab of win.tabs || []) {
        if (!tab.id || !isExtractableUrl(tab.url || '')) continue;
        candidates.push({
          id: tab.id,
          title: (tab.title || tab.url || '未命名分頁').trim(),
          url: tab.url || '',
          isPopup,
          active: Boolean(tab.active),
          focused: Boolean(win.focused)
        });
      }
    }

    // 排序：彈出視窗優先（方便一眼找到公文彈出視窗），其次為目前使用中的分頁
    candidates.sort((a, b) => {
      if (a.isPopup !== b.isPopup) return a.isPopup ? -1 : 1;
      if (a.focused !== b.focused) return a.focused ? -1 : 1;
      if (a.active !== b.active) return a.active ? -1 : 1;
      return 0;
    });

    const optionsHtml = ['<option value="">自動（目前分頁／最近公文視窗）</option>'];
    for (const item of candidates) {
      const prefix = item.isPopup ? '🪟 [彈出視窗] ' : item.active ? '● ' : '';
      const shortTitle = item.title.length > 36 ? `${item.title.slice(0, 36)}…` : item.title;
      optionsHtml.push(
        `<option value="${item.id}" title="${escapeHtml(item.url)}">${escapeHtml(prefix + shortTitle)}</option>`
      );
    }

    el.selectSourceTab.innerHTML = optionsHtml.join('');
    if (previousValue && candidates.some((c) => String(c.id) === previousValue)) {
      el.selectSourceTab.value = previousValue;
    }
  } catch {
    // Ignore tab query errors
  }
}

async function resolveTargetExtractTab(explicitTabId = null) {
  const chosenId = explicitTabId || (el.selectSourceTab?.value ? Number(el.selectSourceTab.value) : null);
  if (chosenId) {
    try {
      return await chrome.tabs.get(chosenId);
    } catch {
      // Tab may have been closed; fall through
    }
  }

  // 1. 優先取目前視窗的啟用分頁（若不是擴充功能自己的獨立視窗）
  const [currentActive] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (currentActive?.id && isExtractableUrl(currentActive.url || '')) {
    return currentActive;
  }

  // 2. 若小幫手開在獨立浮動視窗中，優先取使用者最後瀏覽／聚焦的公文或網頁分頁
  const stored = await chrome.storage.local.get('lastFocusedWebTabId').catch(() => ({}));
  if (stored?.lastFocusedWebTabId) {
    try {
      const lastTab = await chrome.tabs.get(stored.lastFocusedWebTabId);
      if (lastTab?.id && isExtractableUrl(lastTab.url || '')) {
        return lastTab;
      }
    } catch {
      // Tab already closed
    }
  }

  // 3. 否則尋找最新開啟的彈出視窗或一般視窗啟用分頁
  const windows = await chrome.windows.getAll({ populate: true });
  const popupTabs = [];
  for (const win of windows) {
    if (win.type === 'popup') {
      const popupTab = (win.tabs || []).find((t) => t.id && isExtractableUrl(t.url || ''));
      if (popupTab) popupTabs.push(popupTab);
    }
  }
  if (popupTabs.length > 0) {
    popupTabs.sort((a, b) => (b.id || 0) - (a.id || 0));
    return popupTabs[0];
  }

  for (const win of windows) {
    if (win.type === 'normal') {
      const activeTab = (win.tabs || []).find((t) => t.active && t.id && isExtractableUrl(t.url || ''));
      if (activeTab) return activeTab;
    }
  }

  return currentActive || null;
}

async function extractFromActiveTab(targetTabId = null) {
  try {
    const tab = await resolveTargetExtractTab(targetTabId);

    if (!tab?.id) {
      showStatus('找不到可擷取的網頁或公文視窗，請確認公文分頁已開啟並按「🔄」重整清單。', 'error');
      return;
    }

    if (/^(?:chrome|edge|about|chrome-extension):/i.test(tab.url || '')) {
      showStatus('目前選到瀏覽器系統頁面，請在「來源」下拉選單挑選公文視窗或外部網頁再試。', 'warn');
      return;
    }

    // 重整來源清單但保持「自動」選項不被鎖死在舊公文分頁
    await refreshSourceTabs();

    showStatus(`正在掃描「${(tab.title || '目標頁面').slice(0, 24)}」與內嵌框架內容...`, 'info');

    const injectionResults = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: extractFrameContent
    });

    const frames = injectionResults
      .map((r) => (r.result ? { ...r.result, frameId: r.frameId } : null))
      .filter(Boolean);
    const best = selectBestFrameResult(frames, tab.id);

    if (!best || !best.text) {
      if (best?.isPdfPage) {
        el.pasteDrawer.classList.remove('hidden');
        showStatus(
          '偵測到 PDF 檢視頁（瀏覽器限制直接讀取 PDF 內文），請在 PDF 內按 Ctrl+A、Ctrl+C 後貼到上方文字框解析。',
          'warn'
        );
      } else {
        showStatus('無法從此頁面擷取文字，請嘗試反白選取文字後按右鍵擷取，或使用「貼上文字」。', 'warn');
      }
      return;
    }

    state.lastExtractedTabId = tab.id;
    state.attachments = best.attachments || [];
    renderAttachments();

    processExtractedContent(best.text, {
      url: best.url || tab.url || '',
      title: best.title || tab.title || '',
      links: best.links || []
    });

    const modeLabel = state.parsed.sourceType === 'official_doc' ? '公文' : '一般網頁';
    const selHint = best.usedSelection ? '（採用反白選取範圍）' : '';
    const activeEventCount = state.events.filter((e) => e.selected).length;
    const attHint =
      state.attachments.length > 0 ? `、${state.attachments.length} 個可下載附件` : '';
    showStatus(
      `擷取成功！辨識為「${modeLabel}」${selHint}，偵測到 ${activeEventCount} 個建議行事曆日期${attHint}。`,
      'success'
    );
  } catch (err) {
    showStatus(`擷取失敗：${err?.message || '此網頁可能限制腳本存取，請改用貼上文字模式。'}`, 'error');
  }
}

async function copyAttachmentDebugSnapshot() {
  try {
    const tab = await resolveTargetExtractTab(state.lastExtractedTabId);
    if (!tab?.id || !isExtractableUrl(tab.url || '')) {
      showStatus('找不到目標公文分頁，請先開啟公文頁面再按一次。', 'warn');
      return;
    }

    const res = await chrome.scripting.executeScript({
      target: { tabId: tab.id, allFrames: true },
      func: inspectAttachmentStructureInFrame
    });

    const ver = chrome.runtime.getManifest?.().version || '';
    const reportLines = [`[NSPS Assistant v${ver} | detected=${state.attachments.length}]`];
    for (const att of state.attachments || []) {
      const maskedHref = (att.href || '').replace(/=[^&]+/g, '=***').slice(0, 80);
      reportLines.push(
        `  DETECTED: name="${att.name}" kind=${att.kind} frame=${att.frameId} attId=${att.attId} href="${maskedHref}"`
      );
    }
    for (const item of res || []) {
      const r = item?.result;
      if (!r || !r.snippets?.length) continue;
      reportLines.push(`[frameId=${item.frameId} visible=${r.isVisible} path=${r.path}]`);
      r.snippets.forEach((s) => reportLines.push(`  ${s}`));
    }

    if (reportLines.length <= 1) {
      showStatus('此頁面目前未找到含「附件」或常見副檔名的 HTML 元素（請確認是否需先點開「附件」頁籤）。', 'warn');
      return;
    }

    await navigator.clipboard.writeText(reportLines.join('\n'));
    showStatus('已複製去敏後的附件區 HTML 結構至剪貼簿！直接貼回對話即可精準對接貴校公文系統。', 'success');
  } catch (err) {
    showStatus(`無法讀取結構：${err?.message || '請確認公文分頁仍開啟中。'}`, 'error');
  }
}

function renderAttachments() {
  if (!el.attachmentsCard) return;
  const list = state.attachments || [];
  el.attachmentsCount.textContent = String(list.length);

  if (list.length === 0) {
    el.attachmentsEmpty?.classList.remove('hidden');
    el.attachmentsList?.classList.add('hidden');
    el.attachmentsFooter?.classList.add('hidden');
    el.attachmentsList.innerHTML = '';
    return;
  }

  el.attachmentsEmpty?.classList.add('hidden');
  el.attachmentsList?.classList.remove('hidden');
  el.attachmentsFooter?.classList.remove('hidden');
  el.attachmentsList.innerHTML = list
    .map(
      (att, idx) => `
      <li class="attachment-row" data-aidx="${idx}">
        <label title="${escapeHtml(att.href || att.name)}">
          <input type="checkbox" class="att-check" ${att.selected ? 'checked' : ''} />
          <span class="attachment-name">${escapeHtml(att.name)}</span>
        </label>
        <span class="attachment-kind ${att.kind === 'click' ? 'click' : ''}">
          ${att.kind === 'click' ? '按鈕下載' : '網址'}
        </span>
        <button type="button" class="btn-dl-one" data-action="dl-one" title="立即下載此附件">
          ⬇ 下載
        </button>
      </li>
    `
    )
    .join('');

  el.attachmentsList.querySelectorAll('.attachment-row').forEach((row) => {
    const idx = Number(row.dataset.aidx);
    const att = state.attachments[idx];
    row.querySelector('.att-check').addEventListener('change', (e) => {
      att.selected = e.target.checked;
    });
    row.querySelector('[data-action="dl-one"]').addEventListener('click', async () => {
      const ok = await downloadSingleAttachment(att);
      if (ok) {
        showStatus(`已觸發下載：${att.name}`, 'success');
      }
    });
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function triggerNativeClickDownload(att) {
  if (!att?.tabId || !att?.attId) return { ok: false, message: '缺少原公文分頁資訊' };
  try {
    // 先確保原公文分頁處於啟用狀態，避免瀏覽器擋掉背景分頁的下載或 window.open
    await chrome.tabs.update(att.tabId, { active: true }).catch(() => {});
    const res = await chrome.scripting.executeScript({
      target: { tabId: att.tabId, frameIds: [att.frameId ?? 0] },
      world: 'MAIN',
      func: clickAttachmentInFrame,
      args: [att.attId]
    });
    return res?.[0]?.result || { ok: false, message: '無法執行按鈕點擊' };
  } catch (err) {
    return { ok: false, message: err?.message || '原公文分頁可能已關閉' };
  }
}

async function tryChromeDownload(url, filename) {
  try {
    const downloadId = await chrome.downloads.download({
      url,
      ...(filename ? { filename } : {}),
      conflictAction: 'uniquify',
      saveAs: false
    });
    if (!downloadId) return false;

    // 等待 650ms 檢查是否被公文伺服器中斷（例如缺 Referer 回 403/500）
    await delay(650);
    const items = await chrome.downloads.search({ id: downloadId }).catch(() => []);
    const item = items?.[0];
    if (item && item.state === 'interrupted') {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function downloadSingleAttachment(att) {
  if (!att) return false;
  const folderName = el.bulletinTitle.value.trim() || state.bulletin.title || '公文附件';

  // 1. 直接網址型附件：優先以專屬資料夾下載，若檔名問題則不指定子路徑重試，若遭伺服器中斷則自動改點原按鈕
  if (att.kind === 'url' && att.href) {
    const okWithFolder = await tryChromeDownload(att.href, buildDownloadPath(folderName, att.name));
    if (okWithFolder) return true;

    const okDefault = await tryChromeDownload(att.href, '');
    if (okDefault) return true;
  }

  // 2. 按鈕型附件（或網址下載被公文伺服器擋住）：在頁面 MAIN 主環境觸發原生點擊
  const clickRes = await triggerNativeClickDownload(att);
  if (!clickRes?.ok) {
    showStatus(
      `無法下載「${att.name}」：${clickRes?.message || '請確認原公文視窗尚未關閉，或點右上角「🔍 結構」複製回報'}`,
      'warn'
    );
    return false;
  }
  return true;
}

async function downloadSelectedAttachments() {
  const selected = (state.attachments || []).filter((a) => a.selected);
  if (selected.length === 0) {
    showStatus('請至少勾選一個附件再下載。', 'warn');
    return;
  }

  showStatus(`正在依序下載 ${selected.length} 個附件...`, 'info');
  let okCount = 0;
  let usedFolder = false;

  for (let i = 0; i < selected.length; i++) {
    const att = selected[i];
    if (att.kind === 'url' && att.href) usedFolder = true;
    const ok = await downloadSingleAttachment(att);
    if (ok) okCount++;
    if (i < selected.length - 1) {
      await delay(att.kind === 'click' ? 650 : 300);
    }
  }

  if (okCount > 0) {
    const whereHint = usedFolder
      ? '（已歸類至「下載/南新公佈欄附件/」子資料夾，可點「📂 下載資料夾」開啟）'
      : '（已透過公文系統原生按鈕觸發下載）';
    showStatus(`已完成觸發 ${okCount} / ${selected.length} 個附件下載！${whereHint}`, 'success');
  } else {
    showStatus('附件下載失敗，請確認原公文分頁仍開啟中，或直接於原公文頁點擊下載。', 'error');
  }
}

function getCurrentBulletinPayload() {
  const title = el.bulletinTitle.value.trim();
  const isPlain = state.viewMode === 'plain';
  const html = isPlain
    ? el.bulletinPlaintext.value
        .split(/\n{2,}/)
        .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
        .join('\n')
    : el.bulletinPreview.innerHTML;
  const plainText = isPlain
    ? el.bulletinPlaintext.value
    : el.bulletinPreview.innerText || state.bulletin.plainText;

  return {
    title,
    html,
    plainText,
    suggestedTag: state.bulletin.suggestedTag || ''
  };
}

async function copyRichToClipboard() {
  const payload = getCurrentBulletinPayload();
  const fullHtml = payload.html;
  const fullPlain = payload.title ? `${payload.title}\n\n${payload.plainText}` : payload.plainText;

  try {
    if (window.ClipboardItem && navigator.clipboard?.write) {
      const item = new ClipboardItem({
        'text/html': new Blob([fullHtml], { type: 'text/html' }),
        'text/plain': new Blob([fullPlain], { type: 'text/plain' })
      });
      await navigator.clipboard.write([item]);
      showStatus('已複製含排版內容！可直接到公佈欄編輯器按 Ctrl+V 貼上。', 'success');
      return;
    }
  } catch {
    // Fallback below
  }

  await navigator.clipboard.writeText(fullPlain);
  showStatus('已複製文字至剪貼簿。', 'success');
}

async function copyPlainToClipboard() {
  const payload = getCurrentBulletinPayload();
  const fullPlain = payload.title ? `${payload.title}\n\n${payload.plainText}` : payload.plainText;
  await navigator.clipboard.writeText(fullPlain);
  showStatus('已複製純文字公告（含標題）至剪貼簿！', 'success');
}

async function resolveTargetAutofillTab() {
  // 1. 若目前視窗啟用分頁已是南新網站或一般網頁，先檢查是否就是發文頁
  const [currentActive] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (currentActive?.id && /nsps\.cyc\.edu\.tw.*tadnews/i.test(currentActive.url || '')) {
    return currentActive;
  }

  // 2. 跨視窗尋找已開啟的南新國小發文頁（post.php 優先）
  const allTabs = await chrome.tabs.query({});
  const nspsPostTab = allTabs.find((t) => t.id && /nsps\.cyc\.edu\.tw\/modules\/tadnews\/post\.php/i.test(t.url || ''));
  if (nspsPostTab) return nspsPostTab;

  const nspsTab = allTabs.find((t) => t.id && /nsps\.cyc\.edu\.tw/i.test(t.url || ''));
  if (nspsTab) return nspsTab;

  // 3. 退回目前視窗啟用分頁（若不是擴充功能本身）
  if (currentActive?.id && isExtractableUrl(currentActive.url || '')) {
    return currentActive;
  }

  return null;
}

async function fetchSelectedAttachmentsForAutofill() {
  if (!el.optAutoAttach?.checked) return { files: [], skipped: 0 };
  const selected = (state.attachments || []).filter((a) => a.selected);
  if (selected.length === 0) return { files: [], skipped: 0 };

  const files = [];
  let skipped = 0;

  for (const att of selected) {
    if (att.kind !== 'url' || !att.href || !att.tabId) {
      skipped++;
      continue;
    }
    try {
      const res = await chrome.scripting.executeScript({
        target: { tabId: att.tabId, frameIds: [att.frameId ?? 0] },
        func: fetchAttachmentInFrame,
        args: [att.href, att.name]
      });
      const fetched = res?.[0]?.result;
      if (fetched?.ok && fetched.base64) {
        files.push(fetched);
      } else {
        skipped++;
      }
    } catch {
      skipped++;
    }
  }

  return { files, skipped };
}

async function autofillCurrentTab() {
  try {
    const tab = await resolveTargetAutofillTab();
    if (!tab?.id) {
      showStatus('找不到南新國小發文分頁，請先按右上角「南新發文頁 ↗」登入並開啟發文頁面。', 'warn');
      return;
    }

    const payload = getCurrentBulletinPayload();
    if (!payload.title && !payload.plainText) {
      showStatus('請先擷取或輸入公告內容。', 'warn');
      return;
    }

    let skippedAttachCount = 0;
    if (el.optAutoAttach?.checked && state.attachments.some((a) => a.selected)) {
      showStatus('正在準備公告內容並嘗試讀取已勾選附件...', 'info');
      const { files, skipped } = await fetchSelectedAttachmentsForAutofill();
      payload.files = files;
      skippedAttachCount = skipped;
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: fillTadnewsForm,
      args: [payload]
    });

    const report = results?.[0]?.result;
    if (report?.ok) {
      if (tab.windowId) {
        await chrome.tabs.update(tab.id, { active: true }).catch(() => {});
        await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
      }
      const skipHint =
        skippedAttachCount > 0
          ? ` 另有 ${skippedAttachCount} 個附件無法直接帶入，請按「📥 批次下載已勾選附件」後手動上傳。`
          : '';
      showStatus(`${report.message}${skipHint}`, 'success');
    } else {
      showStatus(
        report?.message || '目前分頁找不到南新公佈欄發文表單，請先切到發文頁再點一次。',
        'warn'
      );
    }
  } catch (err) {
    showStatus(`無法自動填入此分頁：${err?.message || '請改用「複製（含排版）」手動貼上。'}`, 'error');
  }
}

function downloadSelectedIcs() {
  const selected = state.events.filter((e) => e.selected && e.startDate);
  if (selected.length === 0) {
    showStatus('請至少勾選一筆行事曆事件。', 'warn');
    return;
  }

  const icsContent = buildIcsContent(selected);
  const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const safeName = (state.bulletin.title || 'nsps-events')
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .slice(0, 32);

  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}.ics`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  showStatus(`已下載 ${selected.length} 筆事件至 .ics 行事曆檔！雙擊即可匯入 Google / Apple / Outlook 日曆。`, 'success');
}

function openSelectedInGoogleCalendar() {
  const selected = state.events.filter((e) => e.selected && e.startDate);
  if (selected.length === 0) {
    showStatus('請至少勾選一筆行事曆事件。', 'warn');
    return;
  }

  if (selected.length > 4) {
    const ok = window.confirm(
      `目前勾選了 ${selected.length} 筆事件，將依序開啟 ${selected.length} 個 Google 日曆分頁；若要一次匯入建議改用「下載 .ics 檔」。確定要全部開啟嗎？`
    );
    if (!ok) return;
  }

  selected.forEach((ev) => {
    window.open(buildGoogleCalendarUrl(ev), '_blank', 'noopener');
  });
  showStatus(`已開啟 ${selected.length} 筆 Google 日曆預填視窗，確認後按「儲存」即可！`, 'success');
}

function addCustomEvent() {
  const now = new Date();
  const todayIso = formatIsoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
  state.events.push({
    id: `ev-custom-${Date.now()}`,
    selected: true,
    isDocIssueDate: false,
    label: '手動新增',
    title: state.bulletin.title || '校園重要事項',
    startDate: todayIso,
    endDate: todayIso,
    allDay: true,
    startTime: '09:00',
    endTime: '10:00',
    location: '',
    description: state.bulletin.plainText?.slice(0, 400) || '',
    context: ''
  });
  renderCalendarEvents();
}

async function consumePendingContextExtract() {
  const data = await chrome.storage.local.get('pendingContextExtract');
  const pending = data?.pendingContextExtract;
  if (!pending) return;

  await chrome.storage.local.remove('pendingContextExtract');
  if (Date.now() - (pending.timestamp || 0) > 60_000) return;

  if (pending.type === 'selection' && pending.text) {
    state.attachments = [];
    renderAttachments();
    processExtractedContent(pending.text, {
      url: pending.url || '',
      title: pending.title || '',
      links: []
    });
    showStatus('已透過右鍵擷取選取文字！', 'success');
  } else if (pending.type === 'page') {
    await extractFromActiveTab(pending.tabId || null);
  }
}

// 事件監聽初始化
function initListeners() {
  el.btnExtractTab.addEventListener('click', () => extractFromActiveTab());

  el.btnTogglePaste.addEventListener('click', () => {
    el.pasteDrawer.classList.toggle('hidden');
    if (!el.pasteDrawer.classList.contains('hidden')) {
      el.manualRawText.focus();
    }
  });

  el.btnParseManual.addEventListener('click', () => {
    const raw = el.manualRawText.value.trim();
    if (!raw) {
      showStatus('請先貼上公文或網頁文字。', 'warn');
      return;
    }
    state.attachments = [];
    renderAttachments();
    processExtractedContent(raw, { url: '', title: '', links: [] });
    el.pasteDrawer.classList.add('hidden');
    showStatus('已於本機完成文字解析！', 'success');
  });

  el.btnClearManual.addEventListener('click', () => {
    el.manualRawText.value = '';
    el.manualRawText.focus();
  });

  el.btnLoadSample.addEventListener('click', () => {
    state.attachments = [];
    renderAttachments();
    processExtractedContent(SAMPLE_OFFICIAL_DOC, {
      url: 'https://edoc.cyc.edu.tw/demo',
      title: '嘉義縣政府函 - 數位閱讀研習',
      links: []
    });
    showStatus('已載入模擬公文範例！你可以測試公佈欄排版與行事曆日期偵測。', 'info');
  });

  el.tabBtnBulletin.addEventListener('click', () => switchTab('bulletin'));
  el.tabBtnCalendar.addEventListener('click', () => switchTab('calendar'));

  el.selectParseMode.addEventListener('change', (e) => {
    state.forceMode = e.target.value;
    if (state.rawText) {
      processExtractedContent(state.rawText, state.pageMeta, { saveToHistory: false });
    }
  });

  const formatTriggerControls = [
    el.selectTemplate,
    el.optSimplifyTitle,
    el.optIncludeAgency,
    el.optIncludeDocNumber,
    el.optIncludeDates,
    el.optIncludeAttachments,
    el.optIncludeUrl,
    el.optIncludeContact
  ];
  formatTriggerControls.forEach((ctrl) => {
    ctrl.addEventListener('change', regenerateBulletin);
  });

  el.btnViewPreview.addEventListener('click', () => {
    state.viewMode = 'preview';
    el.btnViewPreview.classList.add('active');
    el.btnViewPlain.classList.remove('active');
    el.bulletinPreview.classList.remove('hidden');
    el.bulletinPlaintext.classList.add('hidden');
  });

  el.btnViewPlain.addEventListener('click', () => {
    state.viewMode = 'plain';
    el.btnViewPlain.classList.add('active');
    el.btnViewPreview.classList.remove('active');
    el.bulletinPlaintext.classList.remove('hidden');
    el.bulletinPreview.classList.add('hidden');
  });

  el.btnDownloadAttachments.addEventListener('click', downloadSelectedAttachments);
  el.btnDebugAttachments?.addEventListener('click', copyAttachmentDebugSnapshot);
  el.btnOpenDownloads.addEventListener('click', () => {
    if (chrome.downloads?.showDefaultFolder) {
      chrome.downloads.showDefaultFolder();
    }
  });

  el.btnAutofillNsps.addEventListener('click', autofillCurrentTab);
  el.btnCopyRich.addEventListener('click', copyRichToClipboard);
  el.btnCopyPlain.addEventListener('click', copyPlainToClipboard);

  el.btnAddCustomEvent.addEventListener('click', addCustomEvent);
  el.btnDownloadIcs.addEventListener('click', downloadSelectedIcs);
  el.btnOpenGcalSelected.addEventListener('click', openSelectedInGoogleCalendar);

  el.btnRefreshTabs.addEventListener('click', () => {
    refreshSourceTabs().then(() => {
      showStatus('已重新整理開啟中的分頁與彈出視窗清單。', 'info');
    });
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'CONTEXT_EXTRACT_READY') {
      consumePendingContextExtract().catch(() => {});
    }
  });

  // 當公文彈出視窗開啟或分頁切換時，自動同步來源清單
  let refreshTimer = null;
  const scheduleRefreshTabs = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshSourceTabs().catch(() => {});
    }, 300);
  };
  chrome.tabs.onCreated.addListener(scheduleRefreshTabs);
  chrome.tabs.onRemoved.addListener(scheduleRefreshTabs);
  chrome.tabs.onUpdated.addListener((_id, info) => {
    if (info.status === 'complete' || info.title) scheduleRefreshTabs();
  });
}

async function bootstrap() {
  const version = chrome.runtime.getManifest?.().version;
  if (version) {
    const label = `v${version}`;
    const headerVer = document.getElementById('app-version');
    const footerVer = document.getElementById('footer-version');
    if (headerVer) headerVer.textContent = label;
    if (footerVer) footerVer.textContent = label;
  }

  initListeners();
  const stored = await chrome.storage.local.get(STORAGE_KEY_HISTORY);
  state.history = Array.isArray(stored?.[STORAGE_KEY_HISTORY]) ? stored[STORAGE_KEY_HISTORY] : [];
  renderHistory();
  await refreshSourceTabs();
  await consumePendingContextExtract();
}

bootstrap();
