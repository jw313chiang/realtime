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
import { AlwaysOnTopManager, selectAutoTargetTab } from './lib/pin-on-top.js';
import {
  buildSafeExportFilename,
  buildPlainTextExport,
  buildWordDocExport
} from './lib/exporter.js';
import {
  STORAGE_KEY_SCHOOL_CONFIG,
  DEFAULT_SCHOOL_CONFIG,
  normalizeSchoolConfig,
  normalizeHttpUrl,
  findBuiltinSchools,
  lookupSchoolUrlByName,
  matchBulletinTab
} from './lib/school-config.js';
import {
  STORAGE_KEY_CUSTOM_SIGN_TEMPLATES,
  STORAGE_KEY_SIGN_ROLE,
  STORAGE_KEY_BUILTIN_OVERRIDES,
  STORAGE_KEY_FILING_PRESETS,
  ROLE_PROFILES,
  SCHOOL_FILING_REFERENCES,
  BUILTIN_SIGN_TEMPLATES,
  getTemplates,
  getTemplatesForRole,
  renderTemplateText,
  formatRocDate,
  upsertCustomTemplate,
  deleteCustomTemplate,
  upsertBuiltinOverride,
  normalizeBuiltinOverrides,
  normalizeFilingPresets,
  upsertFilingPreset
} from './lib/sign-templates.js';
import { buildWcagBulletinHtml, auditWcagBulletin } from './lib/wcag-bulletin.js';
import {
  STORAGE_KEY_EMAIL_GROUPS,
  normalizeEmailGroups,
  upsertEmailGroup,
  deleteEmailGroup,
  buildForwardMailto,
  parseEmailList
} from './lib/email-forward.js';
import {
  STORAGE_KEY_SELECTOR_HEALTH,
  normalizeHealthStore,
  getOverallHealthStatus,
  buildSanitizedHealthDiagnostic
} from './lib/selector-health.js';
import {
  STORAGE_KEY_SIGN_RULES,
  DEFAULT_SIGN_KEYWORD_RULES,
  normalizeKeywordRules,
  upsertKeywordRule,
  deleteKeywordRule
} from './lib/sign-recommender.js';
import {
  STORAGE_KEY_TASK_HOME_PREFS,
  STORAGE_KEY_ACTIVE_PAGE_STATE,
  normalizeTaskHomePrefs,
  detectPageBadgeInfo,
  resolveAutoFlowContext,
  getTaskVisibilityMap
} from './lib/task-home.js';
import {
  STORAGE_KEY_DECISION_OPINIONS,
  normalizeOpinionCache,
  isPureRuNiRecord
} from './lib/decision-opinion-cache.js';

const STORAGE_KEY_HISTORY = 'nspsExtractHistory';
const STORAGE_KEY_PREFS = 'nspsFormatPrefs';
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

const TEMPLATE_LABELS = {
  standard: '校網標準',
  concise: '簡潔轉知',
  full: '完整原文'
};

const WEEKDAYS_ZH = ['日', '一', '二', '三', '四', '五', '六'];

const state = {
  rawText: '',
  pageMeta: { url: '', title: '', links: [] },
  lastExtractedTabId: null,
  forceMode: 'auto',
  parsed: null,
  events: [],
  attachments: [],
  bulletin: { title: '', html: '', plainText: '', suggestedTag: '公告', suggestedOffice: '教務處' },
  schoolConfig: { ...DEFAULT_SCHOOL_CONFIG },
  viewMode: 'preview', // 'preview' | 'plain'
  activeTab: 'bulletin',
  stepDone: { extract: false, bulletin: false, calendar: false },
  history: [],
  customSignTemplates: [],
  signRole: 'section_chief',
  builtinOverrides: {},
  selectedSignTemplateId: BUILTIN_SIGN_TEMPLATES[0].id
};

// DOM Elements
const el = {
  btnExtractTab: document.getElementById('btn-extract-tab'),
  btnTogglePaste: document.getElementById('btn-toggle-paste'),
  btnLoadSample: document.getElementById('btn-load-sample'),
  btnEmptySample: document.getElementById('btn-empty-sample'),
  selectSourceTab: document.getElementById('select-source-tab'),
  btnRefreshTabs: document.getElementById('btn-refresh-tabs'),

  step1: document.getElementById('step-1'),
  step2: document.getElementById('step-2'),
  step3: document.getElementById('step-3'),

  pasteDrawer: document.getElementById('paste-drawer'),
  manualRawText: document.getElementById('manual-raw-text'),
  btnParseManual: document.getElementById('btn-parse-manual'),
  btnClearManual: document.getElementById('btn-clear-manual'),
  btnClosePaste: document.getElementById('btn-close-paste'),
  statusBanner: document.getElementById('status-banner'),

  tabBtnBulletin: document.getElementById('tab-btn-bulletin'),
  tabBtnCalendar: document.getElementById('tab-btn-calendar'),
  tabBtnSign: document.getElementById('tab-btn-sign'),
  attachmentsTabBadge: document.getElementById('attachments-tab-badge'),
  calendarCountBadge: document.getElementById('calendar-count-badge'),

  emptyState: document.getElementById('empty-state'),
  panelBulletin: document.getElementById('panel-bulletin'),
  panelCalendar: document.getElementById('panel-calendar'),
  panelSign: document.getElementById('panel-sign'),
  dockBulletin: document.getElementById('dock-bulletin'),
  dockCalendar: document.getElementById('dock-calendar'),

  chipSourceType: document.getElementById('chip-source-type'),
  chipSuggestedTag: document.getElementById('chip-suggested-tag'),
  chipSuggestedOffice: document.getElementById('chip-suggested-office'),
  selectParseMode: document.getElementById('select-parse-mode'),
  selectTemplate: document.getElementById('select-template'),
  settingsSummaryHint: document.getElementById('settings-summary-hint'),

  optSimplifyTitle: document.getElementById('opt-simplify-title'),
  optIncludeAgency: document.getElementById('opt-include-agency'),
  optIncludeDocNumber: document.getElementById('opt-include-doc-number'),
  optIncludeDates: document.getElementById('opt-include-dates'),
  optIncludeAttachments: document.getElementById('opt-include-attachments'),
  optIncludeUrl: document.getElementById('opt-include-url'),
  optIncludeContact: document.getElementById('opt-include-contact'),

  bulletinTitle: document.getElementById('bulletin-title'),
  btnCopyTitle: document.getElementById('btn-copy-title'),
  bulletinPreview: document.getElementById('bulletin-preview'),
  bulletinPlaintext: document.getElementById('bulletin-plaintext'),
  btnViewPreview: document.getElementById('btn-view-preview'),
  btnViewPlain: document.getElementById('btn-view-plain'),

  attachmentsCard: document.getElementById('attachments-card'),
  attachmentsCount: document.getElementById('attachments-count'),
  attachmentsEmpty: document.getElementById('attachments-empty'),
  attachmentsList: document.getElementById('attachments-list'),
  attachmentsFooter: document.getElementById('attachments-footer'),
  btnToggleAllAtt: document.getElementById('btn-toggle-all-att'),
  optAutoAttach: document.getElementById('opt-auto-attach'),
  btnDownloadAttachments: document.getElementById('btn-download-attachments'),
  btnOpenDownloads: document.getElementById('btn-open-downloads'),
  btnDebugAttachments: document.getElementById('btn-debug-attachments'),

  btnAutofillNsps: document.getElementById('btn-autofill-nsps'),
  btnCopyRich: document.getElementById('btn-copy-rich'),
  btnCopyPlain: document.getElementById('btn-copy-plain'),
  btnDownloadTxt: document.getElementById('btn-download-txt'),
  btnDownloadDoc: document.getElementById('btn-download-doc'),
  btnCopyWcag: document.getElementById('btn-copy-wcag'),
  wcagAuditDetails: document.getElementById('wcag-audit-details'),
  wcagAuditSummary: document.getElementById('wcag-audit-summary'),
  wcagAuditList: document.getElementById('wcag-audit-list'),
  btnOpenForwardEmail: document.getElementById('btn-open-forward-email'),
  emailForwardModal: document.getElementById('email-forward-modal'),
  btnCloseEmailModal: document.getElementById('btn-close-email-modal'),
  btnCancelEmailModal: document.getElementById('btn-cancel-email-modal'),
  selectEmailGroup: document.getElementById('select-email-group'),
  btnDeleteEmailGroup: document.getElementById('btn-delete-email-group'),
  inputEmailGroupName: document.getElementById('input-email-group-name'),
  inputEmailGroupAddrs: document.getElementById('input-email-group-addrs'),
  btnSaveEmailGroup: document.getElementById('btn-save-email-group'),
  inputEmailTo: document.getElementById('input-email-to'),
  inputEmailSubject: document.getElementById('input-email-subject'),
  inputEmailBody: document.getElementById('input-email-body'),
  emailModalStatus: document.getElementById('email-modal-status'),
  linkOpenMailto: document.getElementById('link-open-mailto'),
  btnCopyEmailDraft: document.getElementById('btn-copy-email-draft'),
  selectorHealthDetails: document.getElementById('selector-health-details'),
  selectorHealthBadge: document.getElementById('selector-health-badge'),
  selectorHealthWarning: document.getElementById('selector-health-warning'),
  selectorHealthList: document.getElementById('selector-health-list'),
  btnCopySelectorHealth: document.getElementById('btn-copy-selector-health'),
  signRulesList: document.getElementById('sign-rules-list'),
  inputRuleName: document.getElementById('input-rule-name'),
  inputRuleKeywords: document.getElementById('input-rule-keywords'),
  selectRuleTemplate: document.getElementById('select-rule-template'),
  inputRuleFiling: document.getElementById('input-rule-filing'),
  btnSaveSignRule: document.getElementById('btn-save-sign-rule'),
  btnResetSignRules: document.getElementById('btn-reset-sign-rules'),
  signRuleStatus: document.getElementById('sign-rule-status'),

  calSelectionSummary: document.getElementById('cal-selection-summary'),
  btnToggleAllCal: document.getElementById('btn-toggle-all-cal'),
  btnAddCustomEvent: document.getElementById('btn-add-custom-event'),
  calendarEventsList: document.getElementById('calendar-events-list'),
  btnDownloadIcs: document.getElementById('btn-download-ics'),
  btnOpenGcalSelected: document.getElementById('btn-open-gcal-selected'),

  historyCount: document.getElementById('history-count'),
  historyList: document.getElementById('history-list'),

  appRoot: document.getElementById('app-root'),
  pipHostNotice: document.getElementById('pip-host-notice'),
  helpModal: document.getElementById('help-modal'),
  btnOpenHelp: document.getElementById('btn-open-help'),
  btnCloseHelp: document.getElementById('btn-close-help'),
  btnPinTop: document.getElementById('btn-pin-top'),
  pinCallout: document.getElementById('pin-callout'),
  btnPinCalloutGo: document.getElementById('btn-pin-callout-go'),
  btnPinCalloutDismiss: document.getElementById('btn-pin-callout-dismiss'),
  btnFocusPip: document.getElementById('btn-focus-pip'),
  btnRestoreFromPip: document.getElementById('btn-restore-from-pip'),
  linkOpenPostPage: document.getElementById('link-open-post-page'),

  btnOpenSchoolSetup: document.getElementById('btn-open-school-setup'),
  schoolModal: document.getElementById('school-modal'),
  btnCloseSchool: document.getElementById('btn-close-school'),
  inputSchoolQuery: document.getElementById('input-school-query'),
  btnLookupSchool: document.getElementById('btn-lookup-school'),
  schoolLookupStatus: document.getElementById('school-lookup-status'),
  schoolSuggestions: document.getElementById('school-suggestions'),
  inputSchoolName: document.getElementById('input-school-name'),
  inputSchoolUrl: document.getElementById('input-school-url'),
  inputBulletinUrl: document.getElementById('input-bulletin-url'),
  btnUseCurrentTabUrl: document.getElementById('btn-use-current-tab-url'),
  btnPresetTadnews: document.getElementById('btn-preset-tadnews'),
  btnSaveSchool: document.getElementById('btn-save-school'),
  btnSkipSchool: document.getElementById('btn-skip-school'),

  selectSignRole: document.getElementById('select-sign-role'),
  btnResetBuiltinOverrides: document.getElementById('btn-reset-builtin-overrides'),
  selectSignTemplate: document.getElementById('select-sign-template'),
  btnAddSignTemplate: document.getElementById('btn-add-sign-template'),
  signMetaDecision: document.getElementById('sign-meta-decision'),
  signMetaFiling: document.getElementById('sign-meta-filing'),
  inputSignQuickDecision: document.getElementById('input-sign-quick-decision'),
  inputSignQuickFiling: document.getElementById('input-sign-quick-filing'),
  signTemplateSourceHint: document.getElementById('sign-template-source-hint'),
  btnCloneSignTemplate: document.getElementById('btn-clone-sign-template'),
  btnEditSignTemplate: document.getElementById('btn-edit-sign-template'),
  btnDeleteSignTemplate: document.getElementById('btn-delete-sign-template'),
  signTemplatePreview: document.getElementById('sign-template-preview'),
  btnResetSignPreview: document.getElementById('btn-reset-sign-preview'),
  btnCopySignTemplate: document.getElementById('btn-copy-sign-template'),
  signCopyFeedback: document.getElementById('sign-copy-feedback'),
  signTemplateModal: document.getElementById('sign-template-modal'),
  signModalTitle: document.getElementById('sign-modal-title'),
  btnCloseSignModal: document.getElementById('btn-close-sign-modal'),
  inputSignId: document.getElementById('input-sign-id'),
  inputSignName: document.getElementById('input-sign-name'),
  inputSignContent: document.getElementById('input-sign-content'),
  inputSignDecision: document.getElementById('input-sign-decision'),
  inputSignFiling: document.getElementById('input-sign-filing'),
  inputSignRetention: document.getElementById('input-sign-retention'),
  selectSignFilingRef: document.getElementById('select-sign-filing-ref'),
  signModalError: document.getElementById('sign-modal-error'),
  btnSaveSignTemplate: document.getElementById('btn-save-sign-template'),
  btnCancelSignTemplate: document.getElementById('btn-cancel-sign-template')
};

const urlParams = new URLSearchParams(window.location.search);
const isWindowMode = urlParams.get('mode') === 'window';
let pinCalloutDismissed = false;

function updatePinUi({ mode, supported }) {
  if (el.btnPinTop) {
    const pinned = mode === 'pip' || mode === 'fallback';
    el.btnPinTop.classList.toggle('is-pinned', pinned);
    if (mode === 'pip') {
      el.btnPinTop.textContent = '📌 已置頂';
      el.btnPinTop.title = '目前已於全視窗最上層浮動，點擊可收回原視窗';
    } else if (mode === 'fallback') {
      el.btnPinTop.textContent = '📌 相容置頂';
      el.btnPinTop.title = '相容置頂模式（動作後自動拉回前置），點擊取消';
    } else {
      el.btnPinTop.textContent = '📌 置頂';
      el.btnPinTop.title = supported
        ? '啟動作業系統層級最上層置頂浮動視窗（蓋在公文與校網上方）'
        : '此瀏覽器不支援最上層置頂 API，點擊啟用相容置頂模式';
    }
  }

  if (el.pinCallout) {
    const showCallout = mode === 'normal' && !pinCalloutDismissed && supported;
    el.pinCallout.classList.toggle('hidden', !showCallout);
  }
}

const pinManager = new AlwaysOnTopManager({
  rootEl: el.appRoot,
  modalEls: [el.helpModal, el.schoolModal, el.signTemplateModal, el.emailForwardModal],
  hostNoticeEl: el.pipHostNotice,
  cssHref: chrome.runtime?.getURL ? chrome.runtime.getURL('sidepanel.css') : 'sidepanel.css',
  title: '📌 校務快轉（置頂）',
  onStateChange: updatePinUi
});

function applySchoolConfigToUi() {
  const cfg = state.schoolConfig || DEFAULT_SCHOOL_CONFIG;
  if (el.linkOpenPostPage) {
    el.linkOpenPostPage.href = cfg.bulletinPostUrl;
    el.linkOpenPostPage.title = `開啟 ${cfg.schoolName} 公佈欄發文頁（${cfg.bulletinPostUrl}）`;
  }
  if (el.btnOpenSchoolSetup) {
    el.btnOpenSchoolSetup.title = `目前學校：${cfg.schoolName}（點擊可修改網址與公佈欄位置）`;
  }
}

async function loadSchoolConfig() {
  const stored = await chrome.storage.local.get(STORAGE_KEY_SCHOOL_CONFIG).catch(() => ({}));
  const saved = stored?.[STORAGE_KEY_SCHOOL_CONFIG];
  state.schoolConfig = normalizeSchoolConfig(saved || {});
  applySchoolConfigToUi();
  return Boolean(saved && saved.configured);
}

function setSchoolLookupStatus(text, isWarn = false) {
  if (!el.schoolLookupStatus) return;
  if (!text) {
    el.schoolLookupStatus.classList.add('hidden');
    el.schoolLookupStatus.textContent = '';
    return;
  }
  el.schoolLookupStatus.textContent = text;
  el.schoolLookupStatus.className = `school-lookup-status${isWarn ? ' warn' : ''}`;
}

function applyCandidateToSchoolForm(cand) {
  if (!cand) return;
  if (el.inputSchoolName && cand.name) el.inputSchoolName.value = cand.name;
  if (el.inputSchoolUrl && cand.url) el.inputSchoolUrl.value = cand.url;
  if (el.inputBulletinUrl) {
    const targetUrl =
      cand.fullUrl && cand.fullUrl !== cand.url
        ? cand.fullUrl
        : `${cand.url.replace(/\/+$/, '')}/modules/tadnews/post.php`;
    el.inputBulletinUrl.value = targetUrl;
  }
}

function renderSchoolSuggestions(list) {
  if (!el.schoolSuggestions) return;
  const doc = el.schoolSuggestions.ownerDocument || document;
  el.schoolSuggestions.innerHTML = '';
  for (const item of (list || []).slice(0, 6)) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'school-chip';
    btn.textContent = item.name === item.url ? item.url : `${item.name}`;
    btn.title = item.url;
    btn.addEventListener('click', () => {
      applyCandidateToSchoolForm(item);
      setSchoolLookupStatus(`已帶入：${item.name}（${item.url}）`);
    });
    el.schoolSuggestions.appendChild(btn);
  }
}

function openSchoolSetupModal() {
  const cfg = state.schoolConfig || DEFAULT_SCHOOL_CONFIG;
  if (el.inputSchoolQuery) el.inputSchoolQuery.value = '';
  if (el.inputSchoolName) el.inputSchoolName.value = cfg.schoolName || '';
  if (el.inputSchoolUrl) el.inputSchoolUrl.value = cfg.schoolUrl || '';
  if (el.inputBulletinUrl) el.inputBulletinUrl.value = cfg.bulletinPostUrl || '';
  setSchoolLookupStatus('');
  renderSchoolSuggestions(findBuiltinSchools(''));
  el.schoolModal?.showModal?.();
}

async function handleLookupSchool() {
  const q = el.inputSchoolQuery?.value?.trim() || '';
  if (!q) {
    setSchoolLookupStatus('請先輸入學校名稱或貼上學校網址。', true);
    return;
  }
  setSchoolLookupStatus('正在比對並抓取學校網址...');
  const res = await lookupSchoolUrlByName(q);
  if (res.ok && res.candidates.length > 0) {
    applyCandidateToSchoolForm(res.candidates[0]);
    renderSchoolSuggestions(res.candidates);
    const srcLabel =
      res.source === 'local'
        ? '已從內建清單找到'
        : res.source === 'url'
          ? '已解析輸入網址'
          : '已自動抓到學校官網';
    setSchoolLookupStatus(`✓ ${srcLabel}：${res.candidates[0].url}（可於下方微調公佈欄路徑）`);
  } else {
    renderSchoolSuggestions(findBuiltinSchools(''));
    setSchoolLookupStatus(
      '找不到對應學校網址，請直接於下方貼上貴校首頁或發文頁網址，或點「⚡ 帶入目前分頁網址」。',
      true
    );
  }
}

async function handleUseCurrentTabUrl() {
  const tab = await resolveTargetExtractTab();
  if (!tab?.url || !isExtractableUrl(tab.url)) {
    setSchoolLookupStatus('找不到開啟中的網頁分頁，請先開啟貴校公佈欄發文頁再試。', true);
    return;
  }
  try {
    const u = new URL(tab.url);
    if (el.inputSchoolUrl) el.inputSchoolUrl.value = u.origin;
    if (el.inputBulletinUrl) el.inputBulletinUrl.value = tab.url;
    if (el.inputSchoolName && !el.inputSchoolName.value.trim() && tab.title) {
      el.inputSchoolName.value = tab.title.split(/[-|｜]/)[0].trim().slice(0, 20);
    }
    setSchoolLookupStatus(`✓ 已帶入目前分頁網址：${tab.url}`);
  } catch {
    setSchoolLookupStatus('無法解析目前分頁網址，請手動貼上。', true);
  }
}

async function handleSaveSchoolConfig(skipWithDefault = false) {
  let next;
  if (skipWithDefault) {
    next = normalizeSchoolConfig({ ...state.schoolConfig, configured: true });
  } else {
    const rawSchoolUrl = el.inputSchoolUrl?.value?.trim() || '';
    const rawBulletinUrl = el.inputBulletinUrl?.value?.trim() || '';
    if (!normalizeHttpUrl(rawSchoolUrl) && !normalizeHttpUrl(rawBulletinUrl)) {
      setSchoolLookupStatus('請輸入有效的學校網址或公佈欄發文頁網址（需含網域名稱）。', true);
      return;
    }
    next = normalizeSchoolConfig({
      configured: true,
      schoolName: el.inputSchoolName?.value?.trim() || '',
      schoolUrl: rawSchoolUrl,
      bulletinPostUrl: rawBulletinUrl,
      cmsPreset: /\/modules\/tadnews\/post\.php/i.test(rawBulletinUrl) ? 'tadnews' : 'custom'
    });
  }

  state.schoolConfig = next;
  await chrome.storage.local.set({ [STORAGE_KEY_SCHOOL_CONFIG]: next }).catch(() => {});
  applySchoolConfigToUi();
  el.schoolModal?.close?.();
  showStatus(`✓ 已設定公佈欄位置：${next.schoolName}（${next.bulletinPostUrl}）`, 'success');
}

async function togglePinOnTop() {
  if (pinManager.isPipActive()) {
    pinManager.closePip();
    showStatus('已收回置頂視窗。', 'info');
    return;
  }

  if (pinManager.supported) {
    const res = await pinManager.openPip({ minimizeLauncher: isWindowMode });
    if (res.ok) {
      showStatus(
        '📌 已啟動全視窗最上層置頂！無論點公文視窗或校網發文頁，小幫手都會穩穩留在最上方。',
        'success'
      );
      return;
    }

    if (!isWindowMode) {
      await chrome.runtime.sendMessage({ type: 'OPEN_PIP_LAUNCHER' }).catch(() => {});
      showStatus('已開啟獨立啟動視窗，請在新視窗按一下「📌 置頂」即可常駐所有視窗最上方。', 'info');
      return;
    }

    pinManager.setFallbackPinned(true);
    showStatus(
      '無法啟動瀏覽器原生置頂視窗，已改用相容置頂模式（操作後自動拉回前置，按 Alt+Shift+N 亦可隨時叫出）。',
      'warn'
    );
    return;
  }

  const next = !pinManager.fallbackPinned;
  pinManager.setFallbackPinned(next);
  showStatus(
    next
      ? '此瀏覽器版本不支援原生置頂 API（需 Chrome / Edge 116+），已啟用相容置頂模式。'
      : '已關閉相容置頂模式。',
    next ? 'warn' : 'info'
  );
}

function showStatus(message, type = 'info', action = null) {
  const doc = el.statusBanner.ownerDocument || document;
  el.statusBanner.className = `status-banner ${type}`;
  el.statusBanner.innerHTML = '';

  const textSpan = doc.createElement('span');
  textSpan.textContent = message;
  el.statusBanner.appendChild(textSpan);

  if (action?.label && action?.onClick) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'status-action-btn';
    btn.textContent = action.label;
    btn.addEventListener('click', action.onClick);
    el.statusBanner.appendChild(btn);
  }
}

function updateStepper() {
  const applyStep = (node, num, isDone, isActive) => {
    if (!node) return;
    node.classList.toggle('done', isDone);
    node.classList.toggle('active', !isDone && isActive);
    const numEl = node.querySelector('.step-num');
    if (numEl) numEl.textContent = isDone ? '✓' : String(num);
  };

  applyStep(el.step1, 1, state.stepDone.extract, !state.stepDone.extract);
  applyStep(
    el.step2,
    2,
    state.stepDone.bulletin,
    state.stepDone.extract && state.activeTab === 'bulletin'
  );
  applyStep(
    el.step3,
    3,
    state.stepDone.calendar,
    state.stepDone.extract && state.activeTab === 'calendar'
  );
}

function formatDateWithWeekday(isoDate = '') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const w = WEEKDAYS_ZH[dt.getUTCDay()];
  return `${isoDate}（${w}）`;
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

function updateSettingsSummaryHint() {
  if (!el.settingsSummaryHint) return;
  const tpl = TEMPLATE_LABELS[el.selectTemplate.value] || '校網標準';
  const tags = [tpl];
  if (el.optIncludeDocNumber.checked) tags.push('含文號');
  tags.push(el.optIncludeContact.checked ? '含聯絡人' : '已隱藏個資');
  el.settingsSummaryHint.textContent = tags.join('・');
}

const DEFAULT_PREFS = {
  template: 'standard',
  simplifyTitle: true,
  includeAgency: true,
  includeDocNumber: false,
  includeDatesSummary: true,
  includeAttachments: true,
  includeContact: false,
  autoAttach: true
};

async function savePreferences() {
  updateSettingsSummaryHint();
  const prefs = {
    template: el.selectTemplate.value,
    simplifyTitle: el.optSimplifyTitle.checked,
    includeAgency: el.optIncludeAgency.checked,
    includeDocNumber: el.optIncludeDocNumber.checked,
    includeDatesSummary: el.optIncludeDates.checked,
    includeAttachments: el.optIncludeAttachments.checked,
    includeContact: el.optIncludeContact.checked,
    autoAttach: el.optAutoAttach.checked
  };
  await chrome.storage.local.set({ [STORAGE_KEY_PREFS]: prefs }).catch(() => {});
}

async function loadPreferences() {
  const stored = await chrome.storage.local.get(STORAGE_KEY_PREFS).catch(() => ({}));
  const saved = stored?.[STORAGE_KEY_PREFS];
  const prefs = { ...DEFAULT_PREFS, ...(saved && typeof saved === 'object' ? saved : {}) };
  if (prefs.template && TEMPLATE_LABELS[prefs.template]) {
    el.selectTemplate.value = prefs.template;
  }
  el.optSimplifyTitle.checked = Boolean(prefs.simplifyTitle);
  el.optIncludeAgency.checked = Boolean(prefs.includeAgency);
  el.optIncludeDocNumber.checked = Boolean(prefs.includeDocNumber);
  el.optIncludeDates.checked = Boolean(prefs.includeDatesSummary);
  el.optIncludeAttachments.checked = Boolean(prefs.includeAttachments);
  el.optIncludeContact.checked = Boolean(prefs.includeContact);
  el.optAutoAttach.checked = Boolean(prefs.autoAttach);
  updateSettingsSummaryHint();
}

function switchTab(tabName) {
  state.activeTab = tabName;
  const isBulletin = tabName === 'bulletin';
  const isCalendar = tabName === 'calendar';
  const isSign = tabName === 'sign';

  el.tabBtnBulletin.classList.toggle('active', isBulletin);
  el.tabBtnBulletin.setAttribute('aria-selected', String(isBulletin));
  el.tabBtnCalendar.classList.toggle('active', isCalendar);
  el.tabBtnCalendar.setAttribute('aria-selected', String(isCalendar));
  el.tabBtnSign?.classList.toggle('active', isSign);
  el.tabBtnSign?.setAttribute('aria-selected', String(isSign));

  if (isSign) {
    el.emptyState.classList.add('hidden');
    el.panelBulletin.classList.add('hidden');
    el.panelCalendar.classList.add('hidden');
    el.panelSign?.classList.remove('hidden');
    el.dockBulletin.classList.add('hidden');
    el.dockCalendar.classList.add('hidden');
    updateStepper();
    return;
  }

  el.panelSign?.classList.add('hidden');

  if (!state.parsed) {
    el.emptyState.classList.remove('hidden');
    el.panelBulletin.classList.add('hidden');
    el.panelCalendar.classList.add('hidden');
    el.dockBulletin.classList.add('hidden');
    el.dockCalendar.classList.add('hidden');
    updateStepper();
    return;
  }

  el.emptyState.classList.add('hidden');
  el.panelBulletin.classList.toggle('hidden', !isBulletin);
  el.panelCalendar.classList.toggle('hidden', !isCalendar);
  el.dockBulletin.classList.toggle('hidden', !isBulletin);
  el.dockCalendar.classList.toggle('hidden', !isCalendar);
  updateStepper();
}

let signCopyFeedbackTimer = null;

function getSignTemplateVars() {
  const subject =
    state.parsed?.simplifiedTitle ||
    state.parsed?.subject ||
    el.bulletinTitle?.value?.trim() ||
    '';
  return {
    主旨: subject,
    日期: formatRocDate(new Date()),
    發文機關: state.parsed?.agency || '',
    發文字號: state.parsed?.docNumber || ''
  };
}

function getAllActiveSignTemplates() {
  return getTemplatesForRole(
    state.signRole || 'section_chief',
    state.customSignTemplates || [],
    state.builtinOverrides || {}
  );
}

function getSelectedSignTemplate() {
  const all = getAllActiveSignTemplates();
  return all.find((t) => t.id === state.selectedSignTemplateId) || all[0] || null;
}

function renderSignTemplatePreview() {
  const tpl = getSelectedSignTemplate();
  if (!tpl) return;
  state.selectedSignTemplateId = tpl.id;

  if (el.signMetaDecision) {
    el.signMetaDecision.textContent = `決行層級：${tpl.decisionLevel || '未指定'}`;
  }
  if (el.signMetaFiling) {
    el.signMetaFiling.textContent = tpl.filingCode
      ? `檔號分類：${tpl.filingCode}`
      : '檔號分類：未設定（待填入）';
  }
  if (el.inputSignQuickDecision && document.activeElement !== el.inputSignQuickDecision) {
    el.inputSignQuickDecision.value = tpl.decisionLevel || '';
  }
  if (el.inputSignQuickFiling && document.activeElement !== el.inputSignQuickFiling) {
    el.inputSignQuickFiling.value = tpl.filingCode || '';
  }
  if (el.signTemplateSourceHint) {
    el.signTemplateSourceHint.textContent = tpl.builtin
      ? tpl.overridden
        ? '內建範本（已依個人需求微調）'
        : '內建範本（可依職務切換或點修改微調）'
      : '我的自訂範本（存於本機）';
  }

  el.btnCloneSignTemplate?.classList.toggle('hidden', !tpl.builtin);
  el.btnEditSignTemplate?.classList.remove('hidden');
  el.btnDeleteSignTemplate?.classList.toggle('hidden', tpl.builtin);
  el.btnResetBuiltinOverrides?.classList.toggle(
    'hidden',
    Object.keys(state.builtinOverrides || {}).length === 0
  );

  if (el.signTemplatePreview) {
    el.signTemplatePreview.value = renderTemplateText(tpl.content, getSignTemplateVars());
  }
}

function renderSignRoleSelect() {
  if (!el.selectSignRole) return;
  el.selectSignRole.textContent = '';
  for (const role of ROLE_PROFILES) {
    const opt = document.createElement('option');
    opt.value = role.id;
    opt.textContent = role.label;
    el.selectSignRole.appendChild(opt);
  }
  el.selectSignRole.value = state.signRole || 'section_chief';
}

function renderSignTemplateSelect() {
  if (!el.selectSignTemplate) return;
  const all = getAllActiveSignTemplates();
  const builtins = all.filter((t) => t.builtin);
  const customs = all.filter((t) => !t.builtin);

  if (!all.some((t) => t.id === state.selectedSignTemplateId)) {
    state.selectedSignTemplateId = builtins[0]?.id || '';
  }

  const doc = el.selectSignTemplate.ownerDocument || document;
  el.selectSignTemplate.innerHTML = '';

  const builtinGroup = doc.createElement('optgroup');
  builtinGroup.label = '內建範本';
  for (const tpl of builtins) {
    const opt = doc.createElement('option');
    opt.value = tpl.id;
    opt.textContent = tpl.overridden ? `${tpl.name}（已調整）` : tpl.name;
    builtinGroup.appendChild(opt);
  }
  el.selectSignTemplate.appendChild(builtinGroup);

  if (customs.length > 0) {
    const customGroup = doc.createElement('optgroup');
    customGroup.label = `我的自訂範本（${customs.length}）`;
    for (const tpl of customs) {
      const opt = doc.createElement('option');
      opt.value = tpl.id;
      opt.textContent = `★ ${tpl.name}`;
      customGroup.appendChild(opt);
    }
    el.selectSignTemplate.appendChild(customGroup);
  }

  el.selectSignTemplate.value = state.selectedSignTemplateId;
  renderSignTemplatePreview();
}

async function loadCustomSignTemplates() {
  const stored = await chrome.storage.local
    .get([STORAGE_KEY_CUSTOM_SIGN_TEMPLATES, STORAGE_KEY_SIGN_ROLE, STORAGE_KEY_BUILTIN_OVERRIDES])
    .catch(() => ({}));
  const saved = stored?.[STORAGE_KEY_CUSTOM_SIGN_TEMPLATES];
  state.customSignTemplates = Array.isArray(saved) ? saved : [];
  state.signRole = typeof stored?.[STORAGE_KEY_SIGN_ROLE] === 'string' ? stored[STORAGE_KEY_SIGN_ROLE] : 'section_chief';
  state.builtinOverrides = normalizeBuiltinOverrides(stored?.[STORAGE_KEY_BUILTIN_OVERRIDES]);
  renderSignRoleSelect();
  renderSignTemplateSelect();
}

async function saveCustomSignTemplates() {
  await chrome.storage.local
    .set({ [STORAGE_KEY_CUSTOM_SIGN_TEMPLATES]: state.customSignTemplates })
    .catch(() => {});
}

function showSignModalError(msg = '') {
  if (!el.signModalError) return;
  if (!msg) {
    el.signModalError.classList.add('hidden');
    el.signModalError.textContent = '';
    return;
  }
  el.signModalError.textContent = msg;
  el.signModalError.classList.remove('hidden');
}

function populateSidepanelFilingRefSelect() {
  if (!el.selectSignFilingRef) return;
  el.selectSignFilingRef.textContent = '';
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = '— 選取學校常見單位與檔號參考（僅供參考，可自由調整）—';
  el.selectSignFilingRef.appendChild(placeholder);
  for (const group of SCHOOL_FILING_REFERENCES) {
    const og = document.createElement('optgroup');
    og.label = group.unit;
    for (const item of group.items) {
      const opt = document.createElement('option');
      opt.value = `${item.code}|${item.retentionYears}`;
      opt.textContent = `${item.code}｜${item.category}（${item.retentionYears}）`;
      og.appendChild(opt);
    }
    el.selectSignFilingRef.appendChild(og);
  }
}

async function openSignTemplateModal({ mode = 'add', template = null } = {}) {
  if (!el.signTemplateModal) return;
  showSignModalError('');
  populateSidepanelFilingRefSelect();

  let presetRetention = '';
  if (template?.id) {
    try {
      const stored = await chrome.storage.local.get(STORAGE_KEY_FILING_PRESETS);
      const presets = normalizeFilingPresets(stored?.[STORAGE_KEY_FILING_PRESETS]);
      presetRetention = presets?.[template.id]?.retentionYears || '';
      if (!template.filingCode && presets?.[template.id]?.filingCode && el.inputSignFiling) {
        template = { ...template, filingCode: presets[template.id].filingCode };
      }
    } catch {
      // 忽略
    }
  }
  if (el.inputSignRetention) el.inputSignRetention.value = presetRetention;

  if (mode === 'edit' && template) {
    if (el.signModalTitle) {
      el.signModalTitle.textContent = template.builtin
        ? '✏️ 調整內建簽辦範本（個人微調）'
        : '✏️ 修改自訂簽辦範本';
    }
    if (el.inputSignId) el.inputSignId.value = template.id;
    if (el.inputSignName) {
      el.inputSignName.value = template.name;
      el.inputSignName.readOnly = Boolean(template.builtin);
    }
    if (el.inputSignContent) el.inputSignContent.value = template.content;
    if (el.inputSignDecision) el.inputSignDecision.value = template.decisionLevel || '';
    if (el.inputSignFiling) el.inputSignFiling.value = template.filingCode || '';
  } else if (mode === 'clone' && template) {
    if (el.signModalTitle) el.signModalTitle.textContent = '📑 另存為自訂簽辦範本';
    if (el.inputSignId) el.inputSignId.value = '';
    if (el.inputSignName) {
      el.inputSignName.value = `${template.name}（自訂）`;
      el.inputSignName.readOnly = false;
    }
    if (el.inputSignContent) el.inputSignContent.value = template.content;
    if (el.inputSignDecision) el.inputSignDecision.value = template.decisionLevel || '';
    if (el.inputSignFiling) el.inputSignFiling.value = template.filingCode || '';
  } else {
    if (el.signModalTitle) el.signModalTitle.textContent = '✍️ 新增自訂簽辦範本';
    if (el.inputSignId) el.inputSignId.value = '';
    if (el.inputSignName) {
      el.inputSignName.value = '';
      el.inputSignName.readOnly = false;
    }
    if (el.inputSignContent) el.inputSignContent.value = '';
    if (el.inputSignDecision) el.inputSignDecision.value = '一層決行（校長）';
    if (el.inputSignFiling) el.inputSignFiling.value = '';
  }

  el.signTemplateModal.showModal?.();
  if (el.inputSignName?.readOnly) {
    el.inputSignContent?.focus();
  } else {
    el.inputSignName?.focus();
  }
}

async function handleSaveSignTemplate() {
  const editingId = el.inputSignId?.value?.trim() || '';
  const isBuiltinEdit = BUILTIN_SIGN_TEMPLATES.some((b) => b.id === editingId);

  if (isBuiltinEdit) {
    const content = el.inputSignContent?.value?.trim() || '';
    if (!content) {
      showSignModalError('請填寫擬辦文字內容。');
      return;
    }
    state.builtinOverrides = upsertBuiltinOverride(state.builtinOverrides || {}, editingId, {
      content,
      decisionLevel: el.inputSignDecision?.value?.trim() || '',
      filingCode: el.inputSignFiling?.value?.trim() || ''
    });
    const retentionVal = el.inputSignRetention?.value?.trim() || '';
    const filingVal = el.inputSignFiling?.value?.trim() || '';
    try {
      const stored = await chrome.storage.local.get(STORAGE_KEY_FILING_PRESETS);
      const nextPresets = upsertFilingPreset(
        normalizeFilingPresets(stored?.[STORAGE_KEY_FILING_PRESETS]),
        editingId,
        { filingCode: filingVal, retentionYears: retentionVal }
      );
      await chrome.storage.local.set({
        [STORAGE_KEY_BUILTIN_OVERRIDES]: state.builtinOverrides,
        [STORAGE_KEY_FILING_PRESETS]: nextPresets
      });
    } catch {
      // 忽略本機寫入例外
    }
    state.selectedSignTemplateId = editingId;
    renderSignTemplateSelect();
    el.signTemplateModal?.close?.();
    showStatus('✓ 已儲存內建範本個人決行與檔號設定（與編輯器同步，可隨時恢復預設）。', 'success');
    return;
  }

  const res = upsertCustomTemplate(state.customSignTemplates, {
    id: editingId,
    name: el.inputSignName?.value?.trim() || '',
    content: el.inputSignContent?.value?.trim() || '',
    decisionLevel: el.inputSignDecision?.value?.trim() || '',
    filingCode: el.inputSignFiling?.value?.trim() || ''
  });

  if (!res.ok) {
    showSignModalError(res.error || '請填寫必要欄位。');
    return;
  }

  state.customSignTemplates = res.templates;
  state.selectedSignTemplateId = res.saved.id;
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY_FILING_PRESETS);
    const nextPresets = upsertFilingPreset(
      normalizeFilingPresets(stored?.[STORAGE_KEY_FILING_PRESETS]),
      res.saved.id,
      {
        filingCode: el.inputSignFiling?.value?.trim() || '',
        retentionYears: el.inputSignRetention?.value?.trim() || ''
      }
    );
    await chrome.storage.local.set({ [STORAGE_KEY_FILING_PRESETS]: nextPresets });
  } catch {
    // 忽略本機寫入例外
  }
  await saveCustomSignTemplates();
  renderSignTemplateSelect();
  renderSignRuleTemplateOptions();
  el.signTemplateModal?.close?.();
  showStatus(`✓ 已儲存自訂簽辦範本「${res.saved.name}」（僅存於本機）。`, 'success');
}

async function handleDeleteSignTemplate() {
  const tpl = getSelectedSignTemplate();
  if (!tpl || tpl.builtin) return;
  const confirmed = pinManager.confirm(`確定要刪除自訂範本「${tpl.name}」嗎？`);
  if (!confirmed) return;

  const res = deleteCustomTemplate(state.customSignTemplates, tpl.id);
  if (!res.ok) {
    showStatus(res.error || '無法刪除此範本。', 'warn');
    return;
  }

  state.customSignTemplates = res.templates;
  state.selectedSignTemplateId = BUILTIN_SIGN_TEMPLATES[0].id;
  await saveCustomSignTemplates();
  renderSignTemplateSelect();
  showStatus(`已刪除自訂範本「${tpl.name}」。`, 'info');
}

async function copySignTemplateToClipboard() {
  const text = el.signTemplatePreview?.value?.trim() || '';
  if (!text) {
    showStatus('目前沒有可複製的擬辦文字。', 'warn');
    return;
  }
  await pinManager.writeClipboardText(text);
  showStatus('✓ 已複製擬辦文字至剪貼簿！', 'success');

  if (el.signCopyFeedback) {
    el.signCopyFeedback.textContent = '✓ 已複製擬辦文字，可直接 Ctrl+V 貼到公文編輯器';
    el.signCopyFeedback.classList.remove('hidden');
    clearTimeout(signCopyFeedbackTimer);
    signCopyFeedbackTimer = setTimeout(() => {
      el.signCopyFeedback?.classList.add('hidden');
    }, 3200);
  }
}

function regenerateBulletin() {
  if (!state.parsed) return;
  state.bulletin = formatBulletin(state.parsed, state.events, getFormatOptions());

  el.chipSourceType.textContent =
    state.parsed.sourceType === 'official_doc' ? '公文格式' : '一般網頁';
  el.chipSuggestedTag.textContent = `標籤：${state.bulletin.suggestedTag}`;
  el.chipSuggestedOffice.textContent = `處室：${state.bulletin.suggestedOffice}`;

  el.bulletinTitle.value = state.bulletin.title;
  el.bulletinPreview.innerHTML = state.bulletin.html;
  el.bulletinPlaintext.value = state.bulletin.plainText;
  runBulletinWcagAudit();
}

function renderCalendarEvents() {
  const events = state.events;
  const selectedCount = events.filter((e) => e.selected).length;

  el.calendarCountBadge.textContent = String(selectedCount);
  el.calSelectionSummary.textContent = `已勾選 ${selectedCount} / ${events.length} 筆`;
  if (el.btnToggleAllCal) {
    el.btnToggleAllCal.textContent = selectedCount === events.length && events.length > 0 ? '全不選' : '全選';
    el.btnToggleAllCal.classList.toggle('hidden', events.length === 0);
  }

  if (events.length === 0) {
    el.calendarEventsList.innerHTML = `
      <div class="empty-state">
        <p style="margin:0;">這份內容未自動偵測到日期，可點右上角「＋ 手動新增」建立個人行事曆事件。</p>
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
            <span class="event-weekday">${escapeHtml(formatDateWithWeekday(ev.startDate))}</span>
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

        ${ev.context ? `<div class="event-context">摘錄：${escapeHtml(ev.context)}</div>` : ''}

        <div class="event-card-footer">
          <button type="button" class="btn-delete-ev" data-action="delete">移除</button>
          <button type="button" class="btn btn-secondary btn-xs" data-action="open-gcal">
            單筆加入 Google 日曆 ↗
          </button>
        </div>
      </article>
    `
    )
    .join('');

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
      state.stepDone.calendar = true;
      updateStepper();
      window.open(buildGoogleCalendarUrl(ev), '_blank', 'noopener');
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
    showStatus('沒有擷取到文字內容。若為 PDF 公文，請按「📋 貼上」手動貼上。', 'warn');
    return;
  }

  state.rawText = cleaned;
  state.pageMeta = pageMeta;
  state.parsed = parseInput(cleaned, pageMeta, state.forceMode);
  state.events = extractCalendarEvents(state.parsed);
  state.stepDone = { extract: true, bulletin: false, calendar: false };

  // 根據是否為內網公文系統自動決定來源網址開關
  el.optIncludeUrl.checked = Boolean(state.parsed.sourceUrl && !state.parsed.isInternalSource);

  el.emptyState.classList.add('hidden');
  switchTab(state.activeTab);
  renderCalendarEvents();
  regenerateBulletin();
  renderSignTemplatePreview();

  if (saveToHistory) {
    saveHistoryEntry().catch(() => {});
  }
}

function isExtractableUrl(url = '') {
  return /^https?:\/\//i.test(url);
}

async function refreshSourceTabs(preferredTabId = null) {
  if (!el.selectSourceTab) return;
  try {
    const windows = await chrome.windows.getAll({ populate: true });
    const [currentActive] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    const stored = await chrome.storage.local
      .get(['lastFocusedWebTabId', 'lastFocusedWebTabAt'])
      .catch(() => ({}));
    const autoTarget = selectAutoTargetTab({
      currentActiveTab: currentActive || null,
      windows,
      lastFocusedWebTabId: stored?.lastFocusedWebTabId || null,
      lastFocusedWebTabAt: stored?.lastFocusedWebTabAt || 0,
      isExtractableUrl
    });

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
          focused: Boolean(win.focused),
          lastAccessed: Number(tab.lastAccessed) || 0
        });
      }
    }

    candidates.sort((a, b) => {
      if (a.lastAccessed !== b.lastAccessed) return b.lastAccessed - a.lastAccessed;
      if (a.active !== b.active) return a.active ? -1 : 1;
      if (a.isPopup !== b.isPopup) return a.isPopup ? -1 : 1;
      if (a.focused !== b.focused) return a.focused ? -1 : 1;
      return (b.id || 0) - (a.id || 0);
    });

    const autoHint = autoTarget?.title
      ? `自動（目前：${autoTarget.title.trim().slice(0, 18)}${autoTarget.title.trim().length > 18 ? '…' : ''}）`
      : '自動（最新檢視的網頁／公文視窗）';
    const optionsHtml = [`<option value="">${escapeHtml(autoHint)}</option>`];
    for (const item of candidates) {
      const prefix = item.isPopup ? '🪟 [彈出視窗] ' : item.active ? '● ' : '';
      const shortTitle = item.title.length > 34 ? `${item.title.slice(0, 34)}…` : item.title;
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

  const [currentActive] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  const windows = await chrome.windows.getAll({ populate: true });
  const stored = await chrome.storage.local
    .get(['lastFocusedWebTabId', 'lastFocusedWebTabAt'])
    .catch(() => ({}));

  const autoTab = selectAutoTargetTab({
    currentActiveTab: currentActive || null,
    windows,
    lastFocusedWebTabId: stored?.lastFocusedWebTabId || null,
    lastFocusedWebTabAt: stored?.lastFocusedWebTabAt || 0,
    isExtractableUrl
  });

  return autoTab || currentActive || null;
}

function isCyhgOfficialDocUrl(url) {
  try {
    const u = new URL(String(url || ''));
    const h = u.hostname.toLowerCase();
    return (u.protocol === 'https:' || u.protocol === 'http:') && (h === 'edmscloud.cyhg.gov.tw' || h === 'odiscloud.cyhg.gov.tw');
  } catch {
    return false;
  }
}

function sanitizeDiagUrl(rawUrl) {
  try {
    const u = new URL(String(rawUrl || ''));
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return `${u.origin}${u.pathname}`;
    }
    return `${u.protocol}//[system]`;
  } catch {
    return 'unknown';
  }
}

function sanitizeDiagLine(line) {
  return String(line || '')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]')
    .replace(/\b\d{6,14}\b/g, '[NUM]')
    .replace(/=[^&\s"']+/g, '=***');
}

async function collectSanitizedAbortDiagnostic({ reason = '', tab = null, hasExpectedDocNo = false } = {}) {
  const ver = chrome.runtime.getManifest?.().version || '';
  const lines = [
    `[校務快轉 v${ver} 去識別化自動診斷報告]`,
    '說明：已去識別化，不含文號、主旨、姓名、公文內文、Cookie、Token 或網址查詢參數。',
    `時間：${new Date().toISOString()}`,
    `中止原因：${sanitizeDiagLine(reason)}`,
    `目標頁面路徑：${tab?.url ? sanitizeDiagUrl(tab.url) : 'none'}`,
    `具預期文號核對：${hasExpectedDocNo ? '是（文號已隱藏）' : '否'}`
  ];

  if (tab?.id && /^https?:\/\//i.test(tab.url || '')) {
    try {
      const res = await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        func: inspectAttachmentStructureInFrame
      });
      lines.push('');
      lines.push('--- 去識別化框架與介面結構快照 ---');
      let frameLogged = 0;
      for (const item of res || []) {
        const r = item?.result;
        if (!r) continue;
        frameLogged += 1;
        lines.push(`[frameId=${item.frameId} visible=${r.isVisible} host=${r.host || ''} path=${r.path || ''}]`);
        (r.snippets || []).slice(0, 25).forEach((s) => lines.push(`  ${sanitizeDiagLine(s)}`));
      }
      if (frameLogged === 0) {
        lines.push('（無可讀取框架結構）');
      }
    } catch {
      lines.push('');
      lines.push('--- 去識別化框架與介面結構快照 ---');
      lines.push('（目標頁面不允許腳本注入讀取結構）');
    }
  } else {
    lines.push('結構快照：目標為系統頁面或無有效分頁，無法注入讀取。');
  }

  return lines.join('\r\n');
}

async function abortExtractAndCloseUi(message, diagContext = {}) {
  const msg = String(message || '不能擷取：找不到正確的擷取頁面或特徵。');
  showStatus(`${msg} 正在產生去識別化診斷…`, 'warn');
  chrome.storage.local.remove('pendingContextExtract').catch(() => {});

  let diagDownloadId = null;
  let diagFilename = '';
  try {
    const reportText = await collectSanitizedAbortDiagnostic({
      reason: diagContext.reason || msg,
      tab: diagContext.tab || null,
      hasExpectedDocNo: Boolean(diagContext.expectedDocDigits)
    });
    // 1. 同步複製剪貼簿備援
    await pinManager.writeClipboardText(reportText).catch(() => {});
    // 2. 下載 UTF-8 BOM 純文字診斷檔（背景自動嘗試開啟或定位於檔案總管）
    const resp = await new Promise((resolve) =>
      chrome.runtime.sendMessage({ type: 'OPEN_SANITIZED_DIAG_TXT', content: reportText }, (r) => resolve(r || {}))
    );
    if (typeof resp?.downloadId === 'number') {
      diagDownloadId = resp.downloadId;
      diagFilename = resp.filename || '';
    }
  } catch {
    // 診斷產生失敗仍正常關閉插件
  }

  // 顯示 5 秒提示訊息；若系統政策阻擋自動開檔，點此按鈕（具真實使用者手勢）可直接用記事本／文字編輯開啟
  const openAction =
    typeof diagDownloadId === 'number'
      ? {
          label: '📝 以預設文字軟體開啟診斷檔',
          onClick: () => {
            try {
              chrome.downloads.open(diagDownloadId);
            } catch {
              try {
                chrome.downloads.show(diagDownloadId);
              } catch {
                // ignore
              }
            }
          }
        }
      : null;

  const fileHint = diagFilename ? `已存診斷檔 ${diagFilename} 並複製剪貼簿，` : '已複製去識別化診斷至剪貼簿，';
  showStatus(`${msg} ${fileHint}5 秒後自動關閉。`, 'warn', openAction);

  setTimeout(() => {
    try {
      if (pinManager.isPipActive()) {
        pinManager.closePip();
      }
    } catch {
      // ignore
    }
    try {
      window.close();
    } catch {
      // ignore
    }
  }, 5000);
}

async function extractFromActiveTab(targetTabId = null, options = {}) {
  const strictTabOnly = Boolean(options?.strictTabOnly);
  const expectedDocDigits = String(options?.expectedDocNo || '').match(/\d{6,14}/)?.[0] || '';
  let tab = null;
  try {
    if (strictTabOnly) {
      if (!targetTabId) {
        await abortExtractAndCloseUi('不能擷取：找不到目標公文頁面，即將關閉插件。', {
          reason: 'strictTabOnly 缺少目標分頁 ID',
          tab: null,
          expectedDocDigits
        });
        return;
      }
      tab = await chrome.tabs.get(targetTabId).catch(() => null);
      if (!tab?.id || !isCyhgOfficialDocUrl(tab.url || '')) {
        await abortExtractAndCloseUi('不能擷取：目標分頁非嘉義縣公文頁面，即將關閉插件。', {
          reason: '目標分頁非嘉義縣公文網域',
          tab,
          expectedDocDigits
        });
        return;
      }
    } else {
      tab = await resolveTargetExtractTab(targetTabId);
    }

    if (!tab?.id) {
      await abortExtractAndCloseUi('不能擷取：找不到可擷取的公文或網頁視窗，即將關閉插件。', {
        reason: '找不到可擷取分頁',
        tab: null,
        expectedDocDigits
      });
      return;
    }

    if (/^(?:chrome|edge|about|chrome-extension):/i.test(tab.url || '')) {
      await abortExtractAndCloseUi('不能擷取：目前頁面為瀏覽器系統頁，即將關閉插件。', {
        reason: '目前頁面為瀏覽器系統頁',
        tab,
        expectedDocDigits
      });
      return;
    }

    await refreshSourceTabs();
    showStatus(`正在掃描「${(tab.title || '目標頁面').slice(0, 22)}」...`, 'info');

    const maxAttempts = strictTabOnly && expectedDocDigits ? 3 : 1;
    let best = null;
    let matchedExpectedDoc = !expectedDocDigits;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const injectionResults = await chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        func: extractFrameContent
      });

      const frames = injectionResults
        .map((r) => (r.result ? { ...r.result, frameId: r.frameId } : null))
        .filter(Boolean);
      best = selectBestFrameResult(frames, tab.id);

      if (expectedDocDigits) {
        const allText = [
          tab.title || '',
          best?.text || '',
          ...frames.map((f) => `${f.navDocNo || ''} ${f.title || ''} ${f.text || ''}`)
        ].join('\n');
        matchedExpectedDoc = allText.includes(expectedDocDigits);
        if (matchedExpectedDoc && best?.text) break;
        if (attempt < maxAttempts - 1) {
          await new Promise((r) => setTimeout(r, 900));
        }
      } else {
        break;
      }
    }

    if (strictTabOnly && expectedDocDigits && !matchedExpectedDoc) {
      await abortExtractAndCloseUi(
        `不能擷取：找不到目標公文（文號 ${expectedDocDigits}）頁面或特徵，即將關閉插件。`,
        {
          reason: '目標公文文號未出現於分頁結構中',
          tab,
          expectedDocDigits
        }
      );
      return;
    }

    if (!best || !best.text) {
      await abortExtractAndCloseUi(
        best?.isPdfPage
          ? '不能擷取：此頁為 PDF 檢視頁，無法自動擷取內容，即將關閉插件。'
          : '不能擷取：找不到可擷取的公文或網頁內容特徵，即將關閉插件。',
        {
          reason: best?.isPdfPage ? '目標頁面為 PDF 檢視頁' : '目標頁面無可擷取內容特徵',
          tab,
          expectedDocDigits
        }
      );
      return;
    }

    state.lastExtractedTabId = tab.id;
    state.lastExtractedNavDocNo =
      expectedDocDigits ||
      frames.map((f) => f.navDocNo || '').find(Boolean) ||
      '';
    state.attachments = (best.attachments || []).map((a) => ({ ...a, downloaded: false }));
    renderAttachments();

    processExtractedContent(best.text, {
      url: best.url || tab.url || '',
      title: best.title || tab.title || '',
      links: best.links || []
    });

    const modeLabel = state.parsed.sourceType === 'official_doc' ? '公文' : '一般網頁';
    const selHint = best.usedSelection ? '（反白範圍）' : '';
    const activeEventCount = state.events.filter((e) => e.selected).length;
    const attHint =
      state.attachments.length > 0 ? `、${state.attachments.length} 個附件` : '';
    const tabTitle = (tab.title || '').trim();
    const tabHint = tabTitle ? `「${tabTitle.slice(0, 16)}${tabTitle.length > 16 ? '…' : ''}」` : '';
    showStatus(
      `已擷取${tabHint}（${modeLabel}${selHint}）：${activeEventCount} 個行事曆日期${attHint}。`,
      'success'
    );
  } catch (err) {
    await abortExtractAndCloseUi(
      `不能擷取：${err?.message || '此頁面限制存取或找不到正確特徵'}，即將關閉插件。`,
      {
        reason: err?.message || '頁面腳本注入例外',
        tab,
        expectedDocDigits
      }
    );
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
      showStatus('此頁面未找到含「附件」或副檔名的可見元素。', 'warn');
      return;
    }

    await pinManager.writeClipboardText(reportLines.join('\n'));
    showStatus('已複製去敏頁面結構至剪貼簿！', 'success');
  } catch (err) {
    showStatus(`無法讀取結構：${err?.message || '請確認公文分頁仍開啟中。'}`, 'error');
  }
}

function updateAttachmentControlsSummary() {
  const list = state.attachments || [];
  const selectedCount = list.filter((a) => a.selected).length;
  el.attachmentsCount.textContent = String(list.length);

  if (el.attachmentsTabBadge) {
    el.attachmentsTabBadge.textContent = `${list.length} 附件`;
    el.attachmentsTabBadge.classList.toggle('hidden', list.length === 0);
  }

  if (el.btnDownloadAttachments) {
    el.btnDownloadAttachments.textContent =
      selectedCount > 0 ? `📥 批次下載已勾選附件（${selectedCount}）` : '📥 請先勾選附件';
  }

  if (el.btnToggleAllAtt) {
    el.btnToggleAllAtt.classList.toggle('hidden', list.length <= 1);
    el.btnToggleAllAtt.textContent = selectedCount === list.length ? '全不選' : '全選';
  }
}

function renderAttachments() {
  if (!el.attachmentsCard) return;
  const list = state.attachments || [];
  updateAttachmentControlsSummary();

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
      <li class="attachment-row ${att.downloaded ? 'downloaded' : ''}" data-aidx="${idx}">
        <label title="${escapeHtml(att.href || att.name)}">
          <input type="checkbox" class="att-check" ${att.selected ? 'checked' : ''} />
          <span class="attachment-name">${escapeHtml(att.name)}</span>
        </label>
        <span class="attachment-kind ${att.downloaded ? 'done' : att.kind === 'click' ? 'click' : ''}">
          ${att.downloaded ? '✓ 已下載' : att.kind === 'click' ? '公文附件' : '網址'}
        </span>
        <button type="button" class="btn-dl-one" data-action="dl-one" title="立即下載此附件">
          ${att.downloaded ? '↻ 重下' : '⬇ 下載'}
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
      updateAttachmentControlsSummary();
    });
    row.querySelector('[data-action="dl-one"]').addEventListener('click', async () => {
      const ok = await downloadSingleAttachment(att);
      if (ok) {
        att.downloaded = true;
        renderAttachments();
        showStatus(`已下載：${att.name}`, 'success');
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

function resolveCaseFolderName() {
  if (state.lastExtractedNavDocNo) return state.lastExtractedNavDocNo;
  const parsedDocNo = String(state.parsed?.docNumber || '').trim();
  if (parsedDocNo) {
    const digits = parsedDocNo.match(/\d{6,14}/)?.[0];
    return digits || parsedDocNo;
  }
  return el.bulletinTitle.value.trim() || state.bulletin.title || '公文附件';
}

async function downloadSingleAttachment(att) {
  if (!att) return false;
  const caseFolder = resolveCaseFolderName();

  // 先通知 background.js 設定案號資料夾（讓公文系統原生點擊下載也能自動存入「下載/<案號>/」）
  await new Promise((resolve) =>
    chrome.runtime.sendMessage({ type: 'SET_DOWNLOAD_CASE_FOLDER', folder: caseFolder, ttlMs: 30000 }, () => resolve())
  );

  if (att.kind === 'url' && att.href) {
    const okWithFolder = await tryChromeDownload(att.href, buildDownloadPath(caseFolder, att.name));
    if (okWithFolder) return true;

    const okDefault = await tryChromeDownload(att.href, '');
    if (okDefault) return true;
  }

  const clickRes = await triggerNativeClickDownload(att);
  if (!clickRes?.ok) {
    showStatus(
      `無法下載「${att.name}」：${clickRes?.message || '請確認原公文視窗尚未關閉'}`,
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

  const caseFolder = resolveCaseFolderName();
  showStatus(`正在依序下載 ${selected.length} 個附件至「下載/${caseFolder}/」...`, 'info');
  let okCount = 0;

  for (let i = 0; i < selected.length; i++) {
    const att = selected[i];
    const ok = await downloadSingleAttachment(att);
    if (ok) {
      att.downloaded = true;
      okCount++;
      renderAttachments();
    }
    if (i < selected.length - 1) {
      await delay(att.kind === 'click' ? 750 : 300);
    }
  }

  if (pinManager.fallbackPinned) {
    await pinManager.focusSelf();
  }

  if (okCount > 0) {
    showStatus(
      `已完成 ${okCount}/${selected.length} 個附件下載，已存放於系統「下載/${caseFolder}/」資料夾。`,
      'success',
      {
        label: '📂 開啟案號資料夾',
        onClick: () => {
          chrome.runtime.sendMessage({ type: 'SHOW_LAST_CASE_DOWNLOAD' }, (resp) => {
            if (!resp?.ok) chrome.downloads?.showDefaultFolder?.();
          });
        }
      }
    );
  } else {
    showStatus('附件下載失敗，請確認原公文視窗仍開啟中。', 'error');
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

  const mode = await pinManager.writeClipboardRich(fullHtml, fullPlain);
  state.stepDone.bulletin = true;
  updateStepper();
  showStatus(
    mode === 'rich'
      ? '✓ 已複製含排版內容，可直接 Ctrl+V 貼到編輯器！'
      : '✓ 已複製公告內容至剪貼簿。',
    'success'
  );
}

async function copyPlainToClipboard() {
  const payload = getCurrentBulletinPayload();
  const fullPlain = payload.title ? `${payload.title}\n\n${payload.plainText}` : payload.plainText;
  await pinManager.writeClipboardText(fullPlain);
  state.stepDone.bulletin = true;
  updateStepper();
  showStatus('✓ 已複製純文字（含標題），可直接貼到 LINE 或其他位置！', 'success');
}

function downloadBulletinAsText() {
  const payload = getCurrentBulletinPayload();
  if (!payload.title && !payload.plainText) {
    showStatus('目前沒有可下載的內容，請先擷取或貼上文字。', 'warn');
    return;
  }
  const content = buildPlainTextExport(payload);
  const filename = buildSafeExportFilename(payload.title || state.bulletin.title, 'txt');
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  pinManager.triggerDownload(blob, filename);
  state.stepDone.bulletin = true;
  updateStepper();
  showStatus(`✓ 已下載純文字檔：${filename}`, 'success', {
    label: '📂 開啟資料夾',
    onClick: () => chrome.downloads?.showDefaultFolder?.()
  });
}

function downloadBulletinAsWord() {
  const payload = getCurrentBulletinPayload();
  if (!payload.title && !payload.plainText) {
    showStatus('目前沒有可下載的內容，請先擷取或貼上文字。', 'warn');
    return;
  }
  const content = buildWordDocExport(payload);
  const filename = buildSafeExportFilename(payload.title || state.bulletin.title, 'doc');
  const blob = new Blob([content], { type: 'application/msword;charset=utf-8' });
  pinManager.triggerDownload(blob, filename);
  state.stepDone.bulletin = true;
  updateStepper();
  showStatus(`✓ 已下載標楷體 Word 檔：${filename}`, 'success', {
    label: '📂 開啟資料夾',
    onClick: () => chrome.downloads?.showDefaultFolder?.()
  });
}

async function resolveTargetAutofillTab() {
  const [currentActive] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  const allTabs = await chrome.tabs.query({});
  return matchBulletinTab({
    allTabs,
    currentActiveTab: currentActive || null,
    schoolConfig: state.schoolConfig,
    isExtractableUrl
  });
}

async function fetchSelectedAttachmentsForAutofill() {
  if (!el.optAutoAttach?.checked) return { files: [], skipped: 0 };
  const selected = (state.attachments || []).filter((a) => a.selected && a.kind === 'url');
  if (selected.length === 0) return { files: [], skipped: 0 };

  const files = [];
  let skipped = 0;

  for (const att of selected) {
    if (!att.href || !att.tabId) {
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
    const postUrl = state.schoolConfig?.bulletinPostUrl || DEFAULT_SCHOOL_CONFIG.bulletinPostUrl;
    const schoolLabel = state.schoolConfig?.schoolName || '學校';
    const tab = await resolveTargetAutofillTab();
    if (!tab?.id) {
      showStatus(`尚未開啟「${schoolLabel}」公佈欄發文頁，請先開啟並登入。`, 'warn', {
        label: '開啟發文頁 ↗',
        onClick: () => pinManager.openExternalUrl(postUrl)
      });
      return;
    }

    const payload = getCurrentBulletinPayload();
    if (!payload.title && !payload.plainText) {
      showStatus('請先擷取或輸入公告內容。', 'warn');
      return;
    }

    let skippedUrlAtt = 0;
    if (el.optAutoAttach?.checked && state.attachments.some((a) => a.selected && a.kind === 'url')) {
      showStatus('正在準備公告內容並讀取網址型附件...', 'info');
      const { files, skipped } = await fetchSelectedAttachmentsForAutofill();
      payload.files = files;
      skippedUrlAtt = skipped;
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      world: 'MAIN',
      func: fillTadnewsForm,
      args: [payload]
    });

    const report = results?.[0]?.result;
    if (report?.ok) {
      state.stepDone.bulletin = true;
      updateStepper();
      if (tab.windowId) {
        await chrome.tabs.update(tab.id, { active: true }).catch(() => {});
        await chrome.windows.update(tab.windowId, { focused: true }).catch(() => {});
      }
      const clickAttCount = state.attachments.filter((a) => a.selected && a.kind === 'click' && !a.downloaded).length;
      const hint =
        clickAttCount > 0 || skippedUrlAtt > 0
          ? ` 提醒：還有 ${clickAttCount + skippedUrlAtt} 個附件尚未下載上傳。`
          : '';
      showStatus(`${report.message}${hint}`, 'success');
    } else {
      showStatus(report?.message || '找不到公佈欄發文表單，請先開啟並登入發文頁（或點「🏫 學校」調整網址）。', 'warn', {
        label: '開啟發文頁 ↗',
        onClick: () => pinManager.openExternalUrl(postUrl)
      });
    }
  } catch (err) {
    showStatus(`無法自動填入此分頁：${err?.message || '請改用「📑 複製含排版」手動貼上。'}`, 'error');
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

  const safeName = (state.bulletin.title || 'nsps-events')
    .replace(/[\\/:*?"<>|\s]+/g, '_')
    .slice(0, 32);

  pinManager.triggerDownload(blob, `${safeName}.ics`);

  state.stepDone.calendar = true;
  updateStepper();
  showStatus(`✓ 已下載 ${selected.length} 筆事件至 .ics 檔（Google / Apple / Outlook 通用）。`, 'success');
}

function openSelectedInGoogleCalendar() {
  const selected = state.events.filter((e) => e.selected && e.startDate);
  if (selected.length === 0) {
    showStatus('請至少勾選一筆行事曆事件。', 'warn');
    return;
  }

  if (selected.length > 4) {
    const ok = pinManager.confirm(
      `目前勾選了 ${selected.length} 筆事件，將開啟 ${selected.length} 個 Google 日曆分頁；若要一次匯入建議改用「下載 .ics」。確定要全部開啟嗎？`
    );
    if (!ok) return;
  }

  selected.forEach((ev) => {
    pinManager.openExternalUrl(buildGoogleCalendarUrl(ev));
  });
  state.stepDone.calendar = true;
  updateStepper();
  showStatus(`✓ 已開啟 ${selected.length} 筆 Google 日曆預填視窗，按「儲存」即可！`, 'success');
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

function loadSampleDemo() {
  state.attachments = [];
  renderAttachments();
  processExtractedContent(SAMPLE_OFFICIAL_DOC, {
    url: 'https://edoc.cyc.edu.tw/demo',
    title: '嘉義縣政府函 - 數位閱讀研習',
    links: []
  });
  showStatus('已載入模擬公文範例！可測試公佈欄排版與行事曆日期偵測。', 'info');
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
    await extractFromActiveTab(pending.tabId || null, {
      strictTabOnly: Boolean(pending.strictDocOnly),
      expectedDocNo: pending.expectedDocNo || ''
    });
  }
}

function initListeners() {
  el.btnExtractTab.addEventListener('click', () => extractFromActiveTab());

  el.btnTogglePaste.addEventListener('click', () => {
    el.pasteDrawer.classList.toggle('hidden');
    if (!el.pasteDrawer.classList.contains('hidden')) {
      el.manualRawText.focus();
    }
  });

  el.btnClosePaste?.addEventListener('click', () => {
    el.pasteDrawer.classList.add('hidden');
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

  el.btnLoadSample.addEventListener('click', loadSampleDemo);
  el.btnEmptySample?.addEventListener('click', loadSampleDemo);

  el.tabBtnBulletin.addEventListener('click', () => switchTab('bulletin'));
  el.tabBtnCalendar.addEventListener('click', () => switchTab('calendar'));
  el.tabBtnSign?.addEventListener('click', () => switchTab('sign'));

  el.selectSignTemplate?.addEventListener('change', (e) => {
    state.selectedSignTemplateId = e.target.value;
    renderSignTemplatePreview();
  });
  el.btnResetSignPreview?.addEventListener('click', () => {
    renderSignTemplatePreview();
    showStatus('已重新套用簽辦範本。', 'info');
  });
  el.btnCopySignTemplate?.addEventListener('click', () => {
    copySignTemplateToClipboard().catch(() => {});
  });
  el.btnAddSignTemplate?.addEventListener('click', () => {
    openSignTemplateModal({ mode: 'add' });
  });
  el.btnCloneSignTemplate?.addEventListener('click', () => {
    openSignTemplateModal({ mode: 'clone', template: getSelectedSignTemplate() });
  });
  el.selectSignRole?.addEventListener('change', async () => {
    state.signRole = el.selectSignRole.value || 'section_chief';
    await chrome.storage.local.set({ [STORAGE_KEY_SIGN_ROLE]: state.signRole }).catch(() => {});
    renderSignTemplateSelect();
    showStatus('已切換職務角色，簽辦用語與決行層級已更新。', 'info');
  });
  el.btnResetBuiltinOverrides?.addEventListener('click', async () => {
    state.builtinOverrides = {};
    await chrome.storage.local.remove(STORAGE_KEY_BUILTIN_OVERRIDES).catch(() => {});
    renderSignTemplateSelect();
    showStatus('已恢復目前職務之預設簽辦範本內容與決行層級。', 'info');
  });
  const saveQuickSignMeta = async () => {
    const tpl = getSelectedSignTemplate();
    if (!tpl) return;
    const nextDecision = (el.inputSignQuickDecision?.value || '').trim();
    const nextFiling = (el.inputSignQuickFiling?.value || '').trim();

    if (tpl.builtin) {
      state.builtinOverrides = upsertBuiltinOverride(state.builtinOverrides || {}, tpl.id, {
        content: tpl.content,
        decisionLevel: nextDecision || tpl.decisionLevel,
        filingCode: nextFiling
      });
      await chrome.storage.local
        .set({ [STORAGE_KEY_BUILTIN_OVERRIDES]: state.builtinOverrides })
        .catch(() => {});
    } else {
      const res = upsertCustomTemplate(state.customSignTemplates, {
        ...tpl,
        decisionLevel: nextDecision || tpl.decisionLevel,
        filingCode: nextFiling
      });
      if (res.ok) {
        state.customSignTemplates = res.templates;
        await saveCustomSignTemplates();
      }
    }
    renderSignTemplatePreview();
    showStatus('✓ 已即時更新決行層級與檔號分類（同步至編輯器）。', 'success');
  };
  el.inputSignQuickDecision?.addEventListener('change', saveQuickSignMeta);
  el.inputSignQuickFiling?.addEventListener('change', saveQuickSignMeta);
  el.btnEditSignTemplate?.addEventListener('click', () => {
    openSignTemplateModal({ mode: 'edit', template: getSelectedSignTemplate() });
  });
  el.btnDeleteSignTemplate?.addEventListener('click', () => {
    handleDeleteSignTemplate().catch(() => {});
  });
  el.selectSignFilingRef?.addEventListener('change', () => {
    const val = String(el.selectSignFilingRef.value || '').trim();
    if (!val) return;
    const [code, retention] = val.split('|');
    if (code && el.inputSignFiling) el.inputSignFiling.value = code;
    if (retention && el.inputSignRetention) el.inputSignRetention.value = retention;
    el.selectSignFilingRef.value = '';
  });

  el.btnSaveSignTemplate?.addEventListener('click', () => {
    handleSaveSignTemplate().catch(() => {});
  });
  el.btnCancelSignTemplate?.addEventListener('click', () => {
    el.signTemplateModal?.close?.();
  });
  el.btnCloseSignModal?.addEventListener('click', () => {
    el.signTemplateModal?.close?.();
  });
  el.signTemplateModal?.addEventListener('click', (e) => {
    if (e.target === el.signTemplateModal) el.signTemplateModal.close();
  });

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
    ctrl.addEventListener('change', () => {
      savePreferences();
      regenerateBulletin();
    });
  });

  el.optAutoAttach?.addEventListener('change', () => savePreferences());

  el.btnCopyTitle?.addEventListener('click', async () => {
    const t = el.bulletinTitle.value.trim();
    if (!t) return;
    await pinManager.writeClipboardText(t);
    showStatus('✓ 已複製標題！', 'success');
  });

  el.btnPinTop?.addEventListener('click', () => {
    togglePinOnTop().catch(() => {});
  });
  el.btnPinCalloutGo?.addEventListener('click', () => {
    togglePinOnTop().catch(() => {});
  });
  el.btnPinCalloutDismiss?.addEventListener('click', () => {
    pinCalloutDismissed = true;
    el.pinCallout?.classList.add('hidden');
  });
  el.btnFocusPip?.addEventListener('click', () => {
    pinManager.focusSelf().catch(() => {});
  });
  el.btnRestoreFromPip?.addEventListener('click', () => {
    pinManager.closePip();
  });
  el.linkOpenPostPage?.addEventListener('click', (e) => {
    e.preventDefault();
    pinManager.openExternalUrl(
      state.schoolConfig?.bulletinPostUrl || DEFAULT_SCHOOL_CONFIG.bulletinPostUrl
    );
  });

  el.btnOpenSchoolSetup?.addEventListener('click', openSchoolSetupModal);
  el.btnCloseSchool?.addEventListener('click', () => el.schoolModal?.close?.());
  el.schoolModal?.addEventListener('click', (e) => {
    if (e.target === el.schoolModal) el.schoolModal.close();
  });
  el.btnLookupSchool?.addEventListener('click', () => {
    handleLookupSchool().catch(() => {});
  });
  el.inputSchoolQuery?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleLookupSchool().catch(() => {});
    }
  });
  el.inputSchoolQuery?.addEventListener('input', () => {
    const hits = findBuiltinSchools(el.inputSchoolQuery.value);
    if (hits.length > 0) renderSchoolSuggestions(hits);
  });
  el.btnUseCurrentTabUrl?.addEventListener('click', () => {
    handleUseCurrentTabUrl().catch(() => {});
  });
  el.btnPresetTadnews?.addEventListener('click', () => {
    const norm = normalizeHttpUrl(el.inputSchoolUrl?.value || '');
    if (!norm) {
      setSchoolLookupStatus('請先填入「學校官網首頁」網址。', true);
      return;
    }
    const origin = new URL(norm).origin;
    if (el.inputBulletinUrl) {
      el.inputBulletinUrl.value = `${origin}/modules/tadnews/post.php`;
      setSchoolLookupStatus(`已套用 XOOPS TadNews 路徑：${el.inputBulletinUrl.value}`);
    }
  });
  el.btnSaveSchool?.addEventListener('click', () => {
    handleSaveSchoolConfig(false).catch(() => {});
  });
  el.btnSkipSchool?.addEventListener('click', () => {
    handleSaveSchoolConfig(true).catch(() => {});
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

  el.btnToggleAllAtt?.addEventListener('click', () => {
    const allChecked = state.attachments.every((a) => a.selected);
    state.attachments.forEach((a) => {
      a.selected = !allChecked;
    });
    renderAttachments();
  });

  el.btnDownloadAttachments.addEventListener('click', downloadSelectedAttachments);
  el.btnDebugAttachments?.addEventListener('click', copyAttachmentDebugSnapshot);
  el.btnOpenDownloads.addEventListener('click', () => {
    chrome.downloads?.showDefaultFolder?.();
  });

  el.btnAutofillNsps.addEventListener('click', autofillCurrentTab);
  el.btnCopyRich.addEventListener('click', copyRichToClipboard);
  el.btnCopyPlain.addEventListener('click', copyPlainToClipboard);
  el.btnDownloadTxt?.addEventListener('click', downloadBulletinAsText);
  el.btnDownloadDoc?.addEventListener('click', downloadBulletinAsWord);
  el.btnCopyWcag?.addEventListener('click', copyWcagHtmlToClipboard);
  el.bulletinTitle?.addEventListener('input', runBulletinWcagAudit);
  el.bulletinPreview?.addEventListener('input', runBulletinWcagAudit);
  el.btnOpenForwardEmail?.addEventListener('click', openForwardEmailModal);
  el.btnCloseEmailModal?.addEventListener('click', () => el.emailForwardModal?.close?.());
  el.btnCancelEmailModal?.addEventListener('click', () => el.emailForwardModal?.close?.());
  el.emailForwardModal?.addEventListener('click', (e) => {
    if (e.target === el.emailForwardModal) el.emailForwardModal.close();
  });
  el.selectEmailGroup?.addEventListener('change', applySelectedEmailGroup);
  el.btnSaveEmailGroup?.addEventListener('click', saveNewEmailGroup);
  el.btnDeleteEmailGroup?.addEventListener('click', removeSelectedEmailGroup);
  el.inputEmailTo?.addEventListener('input', refreshMailtoHref);
  el.inputEmailSubject?.addEventListener('input', refreshMailtoHref);
  el.inputEmailBody?.addEventListener('input', refreshMailtoHref);
  el.btnCopyEmailDraft?.addEventListener('click', copyForwardEmailDraft);
  el.btnCopySelectorHealth?.addEventListener('click', copySelectorHealthDiagnostic);
  el.btnSaveSignRule?.addEventListener('click', saveNewSignKeywordRule);
  el.btnResetSignRules?.addEventListener('click', resetDefaultSignKeywordRules);
  el.selectorHealthDetails?.addEventListener('toggle', () => {
    if (el.selectorHealthDetails.open) {
      loadSelectorHealthStatus();
    }
  });

  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (Object.prototype.hasOwnProperty.call(changes, STORAGE_KEY_SELECTOR_HEALTH)) {
        renderSelectorHealthUi(changes[STORAGE_KEY_SELECTOR_HEALTH]?.newValue);
      }
      if (
        Object.prototype.hasOwnProperty.call(changes, STORAGE_KEY_SIGN_ROLE) ||
        Object.prototype.hasOwnProperty.call(changes, STORAGE_KEY_BUILTIN_OVERRIDES) ||
        Object.prototype.hasOwnProperty.call(changes, STORAGE_KEY_CUSTOM_SIGN_TEMPLATES)
      ) {
        loadCustomSignTemplates().catch(() => {});
      }
    });
  }

  el.btnToggleAllCal?.addEventListener('click', () => {
    const allChecked = state.events.every((e) => e.selected);
    state.events.forEach((e) => {
      e.selected = !allChecked;
    });
    renderCalendarEvents();
    regenerateBulletin();
  });

  el.btnAddCustomEvent.addEventListener('click', addCustomEvent);
  el.btnDownloadIcs.addEventListener('click', downloadSelectedIcs);
  el.btnOpenGcalSelected.addEventListener('click', openSelectedInGoogleCalendar);

  el.btnRefreshTabs.addEventListener('click', () => {
    refreshSourceTabs().then(() => {
      showStatus('已重新整理分頁與彈出視窗清單。', 'info');
    });
  });

  el.btnOpenHelp?.addEventListener('click', () => {
    el.helpModal?.showModal?.();
  });
  el.btnCloseHelp?.addEventListener('click', () => {
    el.helpModal?.close?.();
  });
  el.helpModal?.addEventListener('click', (e) => {
    if (e.target === el.helpModal) el.helpModal.close();
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'CONTEXT_EXTRACT_READY') {
      consumePendingContextExtract().catch(() => {});
      return false;
    }
    if (msg?.type === 'FOCUS_ASSISTANT') {
      pinManager.focusSelf().catch(() => {});
      sendResponse({ handled: true, mode: pinManager.getMode() });
      return false;
    }
    return false;
  });

  let refreshTimer = null;
  const scheduleRefreshTabs = () => {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshSourceTabs().catch(() => {});
    }, 300);
  };
  chrome.tabs.onCreated.addListener(scheduleRefreshTabs);
  chrome.tabs.onRemoved.addListener(scheduleRefreshTabs);
  chrome.tabs.onActivated.addListener(scheduleRefreshTabs);
  chrome.windows.onFocusChanged?.addListener(scheduleRefreshTabs);
  chrome.tabs.onUpdated.addListener((_id, info) => {
    if (info.status === 'complete' || info.title || info.url) scheduleRefreshTabs();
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
  updatePinUi({ mode: pinManager.getMode(), supported: pinManager.supported });
  const isSchoolConfigured = await loadSchoolConfig();
  await loadPreferences();
  await loadCustomSignTemplates();
  await loadEmailRecipientGroups();
  await loadSelectorHealthStatus();
  await loadSignKeywordRules();
  const stored = await chrome.storage.local.get(STORAGE_KEY_HISTORY);
  state.history = Array.isArray(stored?.[STORAGE_KEY_HISTORY]) ? stored[STORAGE_KEY_HISTORY] : [];
  renderHistory();
  updateStepper();
  await refreshSourceTabs();
  await consumePendingContextExtract();

  // 首次使用時自動開啟學校與公佈欄位置設定視窗
  if (!isSchoolConfigured) {
    openSchoolSetupModal();
  }
}

/* ==================== v3.5.0：WCAG 無障礙 HTML 與純本機轉寄 Email ==================== */

let emailRecipientGroups = [];

function runBulletinWcagAudit() {
  if (!el.wcagAuditSummary || !el.wcagAuditList) return null;
  if (!state.parsed) {
    el.wcagAuditSummary.textContent = '♿ 無障礙公告檢查：尚未產生貼文';
    el.wcagAuditList.textContent = '';
    return null;
  }

  const title = (el.bulletinTitle?.value || '').trim();
  const html = el.bulletinPreview?.innerHTML || state.bulletin?.html || '';
  const selectedAttachments = Array.isArray(state.attachments)
    ? state.attachments.filter((a) => a.selected !== false)
    : [];

  const audit = auditWcagBulletin({
    title,
    html,
    attachments: selectedAttachments
  });

  const iconMap = { pass: '🟢', warn: '🟡', fail: '🔴' };
  const itemIcon = { pass: '✔', warn: '⚠', fail: '✖' };
  el.wcagAuditSummary.textContent = `${iconMap[audit.level] || '♿'} 無障礙公告檢查：${audit.summary}`;
  el.wcagAuditList.textContent = '';

  for (const c of audit.checks) {
    const row = document.createElement('div');
    row.textContent = `${itemIcon[c.status] || '•'} 【${c.label}】${c.message}`;
    el.wcagAuditList.appendChild(row);
  }
  return audit;
}

async function copyWcagHtmlToClipboard() {
  if (!state.parsed) {
    showStatus('請先擷取公文或網頁內容後再檢查與複製無障礙 HTML。', 'warn');
    return;
  }
  const title = (el.bulletinTitle?.value || '').trim();
  const bodyHtml = el.bulletinPreview?.innerHTML || state.bulletin?.html || '';
  const bodyPlainText = el.bulletinPlaintext?.value || state.bulletin?.plainText || '';
  const selectedAttachments = Array.isArray(state.attachments)
    ? state.attachments.filter((a) => a.selected !== false)
    : [];

  const wcag = buildWcagBulletinHtml({
    title,
    bodyHtml,
    bodyPlainText,
    parsed: state.parsed,
    events: state.events || [],
    attachments: selectedAttachments
  });
  const audit = runBulletinWcagAudit();
  if (el.wcagAuditDetails && audit && !audit.passed) {
    el.wcagAuditDetails.open = true;
  }

  try {
    await navigator.clipboard.writeText(wcag.html);
    const altNote = wcag.hasImageHint
      ? `（偵測到 ${wcag.missingAltCount} 張圖片缺少 alt，已自動補上預設提醒，請發布前修改為具體描述）`
      : '';
    showStatus(`已完成無障礙檢查並複製 WCAG 無障礙 HTML（只複製，未自動發布）${altNote}。`, 'success');
  } catch (err) {
    showStatus(`複製無障礙 HTML 失敗：${err?.message || '剪貼簿權限不足'}`, 'error');
  }
}

async function loadEmailRecipientGroups() {
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY_EMAIL_GROUPS);
    emailRecipientGroups = normalizeEmailGroups(stored?.[STORAGE_KEY_EMAIL_GROUPS]);
  } catch {
    emailRecipientGroups = [];
  }
  renderEmailGroupOptions();
}

function renderEmailGroupOptions() {
  if (!el.selectEmailGroup) return;
  el.selectEmailGroup.textContent = '';
  const emptyOpt = document.createElement('option');
  emptyOpt.value = '';
  emptyOpt.textContent =
    emailRecipientGroups.length > 0 ? '— 選擇常用收件群組帶入 —' : '（尚未建立收件群組，可點下方新增）';
  el.selectEmailGroup.appendChild(emptyOpt);

  for (const grp of emailRecipientGroups) {
    const opt = document.createElement('option');
    opt.value = grp.id;
    opt.textContent = `${grp.name}（${grp.emails.length} 人）`;
    el.selectEmailGroup.appendChild(opt);
  }
}

function showEmailModalStatus(msg, isError = false) {
  if (!el.emailModalStatus) return;
  if (!msg) {
    el.emailModalStatus.classList.add('hidden');
    el.emailModalStatus.textContent = '';
    return;
  }
  el.emailModalStatus.textContent = msg;
  el.emailModalStatus.classList.remove('hidden');
  el.emailModalStatus.classList.toggle('warn', isError);
}

function refreshMailtoHref() {
  if (!el.linkOpenMailto) return;
  const toList = parseEmailList(el.inputEmailTo?.value || '');
  const subject = el.inputEmailSubject?.value || '';
  const body = el.inputEmailBody?.value || '';
  el.linkOpenMailto.href = `mailto:${toList.join(',')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function applySelectedEmailGroup() {
  const id = el.selectEmailGroup?.value || '';
  if (!id) return;
  const found = emailRecipientGroups.find((g) => g.id === id);
  if (!found || !el.inputEmailTo) return;
  el.inputEmailTo.value = found.emails.join(', ');
  refreshMailtoHref();
  showEmailModalStatus(`已帶入群組「${found.name}」（${found.emails.length} 筆收件人）。`);
}

async function saveNewEmailGroup() {
  const res = upsertEmailGroup(emailRecipientGroups, {
    name: el.inputEmailGroupName?.value || '',
    emails: el.inputEmailGroupAddrs?.value || ''
  });
  if (!res.ok) {
    showEmailModalStatus(res.error || '儲存失敗', true);
    return;
  }
  emailRecipientGroups = res.groups;
  await chrome.storage.local.set({ [STORAGE_KEY_EMAIL_GROUPS]: emailRecipientGroups });
  renderEmailGroupOptions();
  if (el.selectEmailGroup && res.saved?.id) {
    el.selectEmailGroup.value = res.saved.id;
    applySelectedEmailGroup();
  }
  if (el.inputEmailGroupName) el.inputEmailGroupName.value = '';
  if (el.inputEmailGroupAddrs) el.inputEmailGroupAddrs.value = '';
}

async function removeSelectedEmailGroup() {
  const id = el.selectEmailGroup?.value || '';
  if (!id) {
    showEmailModalStatus('請先選擇要刪除的收件群組。', true);
    return;
  }
  const res = deleteEmailGroup(emailRecipientGroups, id);
  if (!res.ok) {
    showEmailModalStatus(res.error || '刪除失敗', true);
    return;
  }
  emailRecipientGroups = res.groups;
  await chrome.storage.local.set({ [STORAGE_KEY_EMAIL_GROUPS]: emailRecipientGroups });
  renderEmailGroupOptions();
  showEmailModalStatus('已刪除選取的收件群組。');
}

function openForwardEmailModal() {
  if (!state.parsed) {
    showStatus('請先擷取公文或網頁內容後再使用轉寄 Email。', 'warn');
    return;
  }
  const firstEvent = Array.isArray(state.events)
    ? state.events.find((e) => e.selected !== false) || state.events[0]
    : null;
  const deadlineText = firstEvent?.startDate || '';

  const draft = buildForwardMailto({
    parsed: state.parsed,
    title: (el.bulletinTitle?.value || '').trim(),
    summaryText: (el.bulletinPlain?.value || state.bulletin?.plainText || '').trim(),
    deadlineText,
    toEmails: el.inputEmailTo?.value || ''
  });

  if (el.inputEmailSubject) el.inputEmailSubject.value = draft.subject;
  if (el.inputEmailBody) el.inputEmailBody.value = draft.body;
  refreshMailtoHref();
  showEmailModalStatus(
    draft.isUrgent ? '⚡ 偵測為速件，已自動於主旨前加上【速件】。' : ''
  );
  el.emailForwardModal?.showModal?.();
}

async function copyForwardEmailDraft() {
  const text = `主旨：${el.inputEmailSubject?.value || ''}\n\n${el.inputEmailBody?.value || ''}`;
  try {
    await navigator.clipboard.writeText(text);
    showEmailModalStatus('已複製信件主旨與內文至剪貼簿。');
  } catch (err) {
    showEmailModalStatus(`複製失敗：${err?.message || '剪貼簿權限不足'}`, true);
  }
}

/* ==================== v3.6.0：選擇器健康檢查狀態顯示 ==================== */

let selectorHealthStore = {};

async function loadSelectorHealthStatus() {
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY_SELECTOR_HEALTH);
    renderSelectorHealthUi(stored?.[STORAGE_KEY_SELECTOR_HEALTH]);
  } catch {
    renderSelectorHealthUi({});
  }
}

function renderSelectorHealthUi(rawStore) {
  selectorHealthStore = normalizeHealthStore(rawStore);
  const overall = getOverallHealthStatus(selectorHealthStore);

  const iconMap = { green: '🟢', yellow: '🟡', red: '🔴', unknown: '⚪' };
  const icon = iconMap[overall.level] || '⚪';
  const topHealthPill = getActiveUiDoc().getElementById('top-health-pill');
  if (topHealthPill) {
    topHealthPill.className = `top-status-pill health-${overall.level || 'unknown'}`;
    topHealthPill.textContent =
      overall.level === 'unknown'
        ? '⚪ 健康：待檢測'
        : `${icon} 健康：${overall.summary}`;
  }
  if (el.selectorHealthBadge) {
    if (overall.level === 'unknown') {
      el.selectorHealthBadge.textContent = '⚪ 選擇器健康：尚未檢查（請開啟公文頁面）';
    } else {
      const suffix = overall.needsAttention ? '（公文系統可能改版）' : '';
      el.selectorHealthBadge.textContent = `${icon} 選擇器健康：${overall.summary}${suffix}`;
    }
  }
  if (el.selectorHealthWarning) {
    el.selectorHealthWarning.classList.toggle('hidden', !overall.needsAttention);
    if (overall.warningMessage) {
      el.selectorHealthWarning.textContent = `⚠ ${overall.warningMessage}`;
    }
  }
  if (el.selectorHealthList) {
    el.selectorHealthList.textContent = '';
    if (overall.reports.length === 0) {
      el.selectorHealthList.textContent =
        '上次檢查時間：尚未檢查｜請開啟公文頁面（編輯器 DocEditorHome 或清單頁 USER_LIST_WORK）後自動檢測。';
      return;
    }
    const latestTs = Math.max(...overall.reports.map((r) => r.checkedAt || 0));
    if (latestTs > 0) {
      const timeRow = document.createElement('div');
      timeRow.textContent = `上次檢查時間：${new Date(latestTs).toLocaleString('zh-TW', { hour12: false })}`;
      el.selectorHealthList.appendChild(timeRow);
    }
    for (const r of overall.reports) {
      const row = document.createElement('div');
      const rIcon = iconMap[r.level] || '⚪';
      const passedText = r.passed.map((p) => p.label).join('、') || '無';
      const failedText = r.failed.map((f) => f.label).join('、') || '無';
      row.textContent = `${rIcon} ${r.pageLabel}｜通過：${passedText}｜失效：${failedText}`;
      el.selectorHealthList.appendChild(row);
    }
  }
}

async function copySelectorHealthDiagnostic() {
  const diag = buildSanitizedHealthDiagnostic(selectorHealthStore);
  try {
    await navigator.clipboard.writeText(JSON.stringify(diag, null, 2));
    showStatus('已複製去敏選擇器健康診斷報告（不含文號、主旨、姓名或 Token）。', 'success');
  } catch (err) {
    showStatus(`複製診斷失敗：${err?.message || '剪貼簿權限不足'}`, 'error');
  }
}

/* ==================== v3.7.0：主旨關鍵字自動推薦規則管理 ==================== */

let signKeywordRules = [];

async function loadSignKeywordRules() {
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY_SIGN_RULES);
    signKeywordRules = normalizeKeywordRules(stored?.[STORAGE_KEY_SIGN_RULES]);
  } catch {
    signKeywordRules = normalizeKeywordRules();
  }
  renderSignRuleTemplateOptions();
  renderSignKeywordRules();
}

function renderSignRuleTemplateOptions() {
  if (!el.selectRuleTemplate) return;
  const templates = getTemplates(state.customSignTemplates || []);
  const prev = el.selectRuleTemplate.value;
  el.selectRuleTemplate.textContent = '';
  for (const tpl of templates) {
    const opt = document.createElement('option');
    opt.value = tpl.id;
    opt.textContent = tpl.builtin ? tpl.name : `${tpl.name}（自訂）`;
    el.selectRuleTemplate.appendChild(opt);
  }
  if (prev && templates.some((t) => t.id === prev)) {
    el.selectRuleTemplate.value = prev;
  }
}

function showSignRuleStatus(msg, isError = false) {
  if (!el.signRuleStatus) return;
  if (!msg) {
    el.signRuleStatus.classList.add('hidden');
    el.signRuleStatus.textContent = '';
    return;
  }
  el.signRuleStatus.textContent = msg;
  el.signRuleStatus.classList.remove('hidden');
  el.signRuleStatus.classList.toggle('warn', isError);
}

function renderSignKeywordRules() {
  if (!el.signRulesList) return;
  const templates = getTemplates(state.customSignTemplates || []);
  el.signRulesList.textContent = '';

  if (signKeywordRules.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'font-size:11.5px;color:#64748b;';
    empty.textContent = '目前無關鍵字規則，可新增或按「恢復預設」。';
    el.signRulesList.appendChild(empty);
    return;
  }

  for (const rule of signKeywordRules) {
    const row = document.createElement('div');
    row.style.cssText =
      'display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 8px;border:1px solid #e2e8f0;border-radius:6px;background:#fff;font-size:11.5px;';
    const tplName = templates.find((t) => t.id === rule.templateId)?.name || rule.templateId;
    const info = document.createElement('div');
    const filingPart = rule.filingCode ? `｜檔號：${rule.filingCode}` : '';
    info.textContent = `${rule.name}（${rule.keywords.join('、')}）→ ${tplName}${filingPart}`;

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-ghost btn-xs';
    delBtn.textContent = '🗑';
    delBtn.title = '刪除此規則';
    delBtn.addEventListener('click', async () => {
      const res = deleteKeywordRule(signKeywordRules, rule.id);
      if (!res.ok) return;
      signKeywordRules = res.rules;
      await chrome.storage.local.set({ [STORAGE_KEY_SIGN_RULES]: signKeywordRules });
      renderSignKeywordRules();
      showSignRuleStatus(`已刪除規則「${rule.name}」。`);
    });

    row.append(info, delBtn);
    el.signRulesList.appendChild(row);
  }
}

async function saveNewSignKeywordRule() {
  const res = upsertKeywordRule(signKeywordRules, {
    name: el.inputRuleName?.value || '',
    keywords: el.inputRuleKeywords?.value || '',
    templateId: el.selectRuleTemplate?.value || '',
    filingCode: el.inputRuleFiling?.value || ''
  });
  if (!res.ok) {
    showSignRuleStatus(res.error || '新增規則失敗', true);
    return;
  }
  signKeywordRules = res.rules;
  await chrome.storage.local.set({ [STORAGE_KEY_SIGN_RULES]: signKeywordRules });
  renderSignKeywordRules();
  if (el.inputRuleName) el.inputRuleName.value = '';
  if (el.inputRuleKeywords) el.inputRuleKeywords.value = '';
  if (el.inputRuleFiling) el.inputRuleFiling.value = '';
  showSignRuleStatus(`已新增規則「${res.saved.name}」，編輯器開啟時將自動推薦。`);
}

async function resetDefaultSignKeywordRules() {
  signKeywordRules = DEFAULT_SIGN_KEYWORD_RULES.map((r) => ({ ...r, keywords: [...r.keywords] }));
  await chrome.storage.local.set({ [STORAGE_KEY_SIGN_RULES]: signKeywordRules });
  renderSignKeywordRules();
  showSignRuleStatus('已恢復預設關鍵字推薦規則。');
}

const STORAGE_KEY_UI_THEME = 'nspsUiTheme';
const SP_THEME_ORDER = ['warm', 'fresh'];
const SP_THEME_LABELS = { warm: '溫潤公務', fresh: '教育清新' };
let currentUiTheme = 'warm';

function normalizeSidepanelTheme(theme) {
  if (theme === 'fresh' || theme === 'vibrant') return 'fresh';
  return 'warm';
}

function applySidepanelTheme(theme) {
  currentUiTheme = normalizeSidepanelTheme(theme);
  const targets = [document.documentElement];
  if (pinManager?.isPipActive?.() && pinManager.pipWindow?.document?.documentElement) {
    targets.push(pinManager.pipWindow.document.documentElement);
  }
  for (const htmlEl of targets) {
    if (currentUiTheme === 'warm') {
      htmlEl.removeAttribute('data-sf-theme');
    } else {
      htmlEl.setAttribute('data-sf-theme', currentUiTheme);
    }
  }
  pinManager?.syncTheme?.(currentUiTheme);
  const activeDoc = el.appRoot?.ownerDocument || document;
  const labelEl = activeDoc.getElementById('btn-ui-theme-label') || document.getElementById('btn-ui-theme-label');
  if (labelEl) {
    labelEl.textContent = SP_THEME_LABELS[currentUiTheme];
  } else {
    const btn = activeDoc.getElementById('btn-ui-theme') || document.getElementById('btn-ui-theme');
    if (btn) btn.textContent = SP_THEME_LABELS[currentUiTheme];
  }
}

async function initSidepanelThemeSwitcher() {
  try {
    const stored = await chrome.storage.local.get(STORAGE_KEY_UI_THEME);
    applySidepanelTheme(stored?.[STORAGE_KEY_UI_THEME]);
  } catch {
    applySidepanelTheme('warm');
  }
  const btn = document.getElementById('btn-ui-theme');
  if (btn) {
    btn.addEventListener('click', async () => {
      const idx = SP_THEME_ORDER.indexOf(currentUiTheme);
      const next = SP_THEME_ORDER[(idx + 1) % SP_THEME_ORDER.length];
      applySidepanelTheme(next);
      try {
        await chrome.storage.local.set({ [STORAGE_KEY_UI_THEME]: next });
      } catch {
        // 忽略本機寫入例外
      }
      showStatus(`已切換介面風格：${SP_THEME_LABELS[next]}（同步所有公文頁）`, 'success');
    });
  }
  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[STORAGE_KEY_UI_THEME]) {
        applySidepanelTheme(changes[STORAGE_KEY_UI_THEME].newValue);
      }
    });
  }
}

/* =========================================================
   v4.1 第一／二段：流程導向三大區塊（處理中／工具箱／設定與狀態）、
   頂部常駐狀態列與手動任務覆寫（純介面重組，只收合不刪任何功能）
   ========================================================= */
let currentTaskMode = 'auto';
let currentPageBadgeInfo = detectPageBadgeInfo(null);

function getActiveUiDoc() {
  return el.appRoot?.ownerDocument || document;
}

function renderTopPageBadge(rawPageState) {
  const doc = getActiveUiDoc();
  const info = detectPageBadgeInfo(rawPageState);
  currentPageBadgeInfo = info;
  const badgeEl = doc.getElementById('top-page-badge');
  if (badgeEl) {
    badgeEl.className = `top-status-pill ${info.recognized ? 'page-recognized' : 'page-unknown'}`;
    badgeEl.textContent = info.badgeText;
  }
  const archivePendingBadge = doc.getElementById('archive-pending-badge');
  if (archivePendingBadge) {
    archivePendingBadge.textContent = info.badgeText;
  }
  // 若目前為「自動流程」模式，依最新偵測頁面自動更新處理中區塊
  if (currentTaskMode === 'auto') {
    applyTaskHomeMode('auto', { persist: false });
  }
}

function renderOpinionCachePanels(rawCache) {
  const doc = getActiveUiDoc();
  const normalized = normalizeOpinionCache(rawCache);
  const entries = Object.entries(normalized);
  const count = entries.length;

  const archiveCountEl = doc.getElementById('archive-opinion-cache-count');
  if (archiveCountEl) {
    archiveCountEl.textContent = `${count} 筆`;
  }
  const settingsCacheCountEl = doc.getElementById('settings-cache-count');
  if (settingsCacheCountEl) {
    settingsCacheCountEl.textContent = `${count} 筆`;
  }
  const opinionsBadgeEl = doc.getElementById('opinions-cache-badge');
  if (opinionsBadgeEl) {
    opinionsBadgeEl.textContent = `${count} 筆`;
  }
  const listEl = doc.getElementById('opinions-summary-list');
  if (!listEl) return;

  listEl.textContent = '';
  if (count === 0) {
    const empty = doc.createElement('div');
    empty.className = 'opinions-empty';
    empty.textContent = '尚無已快取之決行批示，請於決行公文頁按「預讀本頁批示」或開啟決行公文檢視。';
    listEl.appendChild(empty);
    return;
  }

  for (const [docNo, rec] of entries.slice(0, 30)) {
    const row = doc.createElement('div');
    row.className = 'opinion-cache-row';

    const head = doc.createElement('div');
    head.className = 'opinion-cache-row-head';
    const titleWrap = doc.createElement('div');
    titleWrap.className = 'opinion-cache-title-wrap';
    const noSpan = doc.createElement('span');
    noSpan.className = 'opinion-cache-docno';
    noSpan.textContent = `文號 ${docNo}`;
    titleWrap.appendChild(noSpan);
    if (rec.subject) {
      const subSpan = doc.createElement('span');
      subSpan.className = 'opinion-cache-subject';
      subSpan.textContent = `｜${rec.subject}`;
      subSpan.title = rec.subject;
      titleWrap.appendChild(subSpan);
    }
    const tagSpan = doc.createElement('span');
    tagSpan.className = 'opinion-cache-status';
    const isRuNi = isPureRuNiRecord(rec);
    tagSpan.textContent = isRuNi ? '🟢 如擬' : '🟡 有批示意見';
    head.append(titleWrap, tagSpan);

    const body = doc.createElement('div');
    if (Array.isArray(rec.unitOpinions) && rec.unitOpinions.length > 0) {
      body.textContent = rec.unitOpinions.map((u) => `${u.unit}：${u.opinion}`).join(' ｜ ');
    } else {
      body.textContent = rec.opinion || '—';
    }

    row.append(head, body);
    listEl.appendChild(row);
  }
}

function renderFlowActiveCard(vis) {
  const doc = getActiveUiDoc();
  const card = doc.getElementById('flow-sec-active');
  const titleEl = doc.getElementById('flow-active-title');
  const subEl = doc.getElementById('flow-active-subtitle');
  const listEl = doc.getElementById('flow-active-highlights');
  const overrideBadge = doc.getElementById('flow-override-badge');
  const restoreAutoBtn = doc.getElementById('btn-flow-restore-auto');
  if (!card || !titleEl || !subEl || !listEl) return;

  card.classList.toggle('hidden', !vis.showFlowActiveCard);
  if (!vis.showFlowActiveCard) return;

  const isManualOverride = !vis.isAuto && vis.requestedMode !== 'all';
  overrideBadge?.classList.toggle('hidden', !isManualOverride);
  restoreAutoBtn?.classList.toggle('hidden', !isManualOverride);

  if (isManualOverride) {
    const manualMeta = {
      sign: {
        title: '手動切換｜我要簽辦',
        subtitle: '已展開簽辦範本與主任會辦管理區；點右上角「切回自動流程」可恢復依頁面自動切換。',
        highlights: ['嚴格只填不送、不碰自然人憑證 PIN']
      },
      archive: {
        title: '手動切換｜我要歸檔',
        subtitle: '已展開決行歸檔引導與批示快取管理區；點右上角「切回自動流程」可恢復自動切換。',
        highlights: ['批示快取僅存本機、上限 200 筆、30 天自動過期']
      },
      bulletin: {
        title: '手動切換｜貼校網',
        subtitle: '已展開公文擷取、內文預覽、WCAG 無障礙檢測與公佈欄預填工具。',
        highlights: ['下載附件自動歸入系統「下載/<案號>/」資料夾']
      },
      opinions: {
        title: '手動切換｜查批示',
        subtitle: '已展開本機決行公文各級簽辦批示摘要清單。',
        highlights: ['可於決行公文核對視窗按「預讀本頁批示」更新']
      }
    }[vis.mode] || vis.flowContext;
    titleEl.textContent = manualMeta.title;
    subEl.textContent = manualMeta.subtitle;
    listEl.textContent = '';
    for (const h of manualMeta.highlights || []) {
      const li = doc.createElement('li');
      li.textContent = h;
      listEl.appendChild(li);
    }
    return;
  }

  const flow = vis.flowContext || resolveAutoFlowContext(currentPageBadgeInfo);
  titleEl.textContent = flow.title;
  subEl.textContent = flow.subtitle;
  listEl.textContent = '';
  for (const h of flow.highlights || []) {
    const li = doc.createElement('li');
    li.textContent = h;
    listEl.appendChild(li);
  }
}

function applyTaskHomeMode(mode, { persist = false } = {}) {
  const doc = getActiveUiDoc();
  const vis = getTaskVisibilityMap(mode, currentPageBadgeInfo);
  currentTaskMode = vis.requestedMode;

  // 更新任務按鈕、「✨ 自動流程」與「全部顯示」啟用樣式
  doc.querySelectorAll('#task-home-bar [data-task-mode]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.taskMode === currentTaskMode);
  });

  renderFlowActiveCard(vis);

  const captureGroup = doc.getElementById('capture-tools-group');
  const legacyTabsNav = doc.getElementById('legacy-tabs-nav');
  const panelArchive = doc.getElementById('panel-archive-task');
  const panelOpinions = doc.getElementById('panel-opinions-task');

  captureGroup?.classList.toggle('hidden', !vis.showCaptureTools);
  legacyTabsNav?.classList.toggle('hidden', !vis.showLegacyTabs);
  panelArchive?.classList.toggle('hidden', !vis.showArchivePanel);
  panelOpinions?.classList.toggle('hidden', !vis.showOpinionsPanel);

  // 在歸檔／查批示／未辨識專注模式下收合下方舊分頁內容與底部 dock（不刪除任何元素）
  const legacySections = [
    el.emptyState,
    el.panelBulletin,
    el.panelCalendar,
    el.panelSign,
    el.dockBulletin,
    el.dockCalendar
  ];
  if (!vis.showLegacyTabs) {
    legacySections.forEach((node) => node?.classList.add('hidden'));
  } else if (vis.activeLegacyTab) {
    switchTab(vis.activeLegacyTab);
  } else {
    switchTab(state.activeTab || 'bulletin');
  }

  if (persist) {
    chrome.storage.local
      .set({ [STORAGE_KEY_TASK_HOME_PREFS]: { mode: currentTaskMode } })
      .catch(() => {});
  }
}

async function initTaskHomeAndStatusBar() {
  const stored = await chrome.storage.local
    .get([STORAGE_KEY_TASK_HOME_PREFS, STORAGE_KEY_ACTIVE_PAGE_STATE, STORAGE_KEY_DECISION_OPINIONS])
    .catch(() => ({}));

  const prefs = normalizeTaskHomePrefs(stored?.[STORAGE_KEY_TASK_HOME_PREFS]);
  currentTaskMode = prefs.mode;
  currentPageBadgeInfo = detectPageBadgeInfo(stored?.[STORAGE_KEY_ACTIVE_PAGE_STATE]);

  renderTopPageBadge(stored?.[STORAGE_KEY_ACTIVE_PAGE_STATE]);
  renderOpinionCachePanels(stored?.[STORAGE_KEY_DECISION_OPINIONS]);
  applyTaskHomeMode(prefs.mode, { persist: false });

  document.querySelectorAll('#task-home-bar [data-task-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetMode = btn.dataset.taskMode || 'auto';
      applyTaskHomeMode(targetMode, { persist: true });
    });
  });

  document.getElementById('btn-flow-restore-auto')?.addEventListener('click', () => {
    applyTaskHomeMode('auto', { persist: true });
  });

  // 頂部健康燈號點擊：自動展開「③ 設定與狀態」與健康檢查明細
  const topHealthPill = document.getElementById('top-health-pill');
  topHealthPill?.addEventListener('click', () => {
    const settingsBox = getActiveUiDoc().getElementById('flow-sec-settings');
    if (settingsBox) settingsBox.open = true;
    if (el.selectorHealthDetails) {
      el.selectorHealthDetails.open = true;
      el.selectorHealthDetails.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  });

  // ② 工具箱快捷按鈕（直連既有功能，不刪除原按鈕）
  document.getElementById('tb-go-bulletin')?.addEventListener('click', () => {
    applyTaskHomeMode('bulletin', { persist: true });
  });
  document.getElementById('tb-go-wcag')?.addEventListener('click', () => {
    applyTaskHomeMode('bulletin', { persist: false });
    el.btnCopyWcag?.click();
  });
  document.getElementById('tb-go-forward')?.addEventListener('click', () => {
    applyTaskHomeMode('bulletin', { persist: false });
    el.btnOpenForwardEmail?.click();
  });
  document.getElementById('tb-go-calendar')?.addEventListener('click', () => {
    applyTaskHomeMode('bulletin', { persist: false });
    switchTab('calendar');
  });
  document.getElementById('tb-go-extract')?.addEventListener('click', () => {
    applyTaskHomeMode('bulletin', { persist: false });
    el.btnExtractTab?.click();
  });
  document.getElementById('tb-go-pin')?.addEventListener('click', () => {
    el.btnPinTop?.click();
  });

  // ③ 設定與狀態快捷按鈕
  const clearCacheAction = async () => {
    await chrome.storage.local.set({ [STORAGE_KEY_DECISION_OPINIONS]: {} }).catch(() => {});
    renderOpinionCachePanels({});
    showStatus('已清除本機決行批示快取（上限 200 筆、30 天過期機制不變）。', 'success');
  };

  document.getElementById('st-go-school')?.addEventListener('click', () => {
    el.btnOpenSchoolSetup?.click();
  });
  document.getElementById('st-go-templates')?.addEventListener('click', () => {
    applyTaskHomeMode('sign', { persist: true });
  });
  document.getElementById('st-copy-health')?.addEventListener('click', () => {
    el.btnCopySelectorHealth?.click();
  });
  document.getElementById('st-clear-cache')?.addEventListener('click', clearCacheAction);

  document.getElementById('btn-refresh-opinion-cache')?.addEventListener('click', async () => {
    const data = await chrome.storage.local
      .get([STORAGE_KEY_DECISION_OPINIONS, STORAGE_KEY_ACTIVE_PAGE_STATE])
      .catch(() => ({}));
    renderTopPageBadge(data?.[STORAGE_KEY_ACTIVE_PAGE_STATE]);
    renderOpinionCachePanels(data?.[STORAGE_KEY_DECISION_OPINIONS]);
    showStatus('已重新整理批示快取與目前頁面狀態。', 'info');
  });

  document.getElementById('btn-clear-opinion-cache')?.addEventListener('click', clearCacheAction);

  if (chrome?.storage?.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[STORAGE_KEY_ACTIVE_PAGE_STATE]) {
        renderTopPageBadge(changes[STORAGE_KEY_ACTIVE_PAGE_STATE].newValue);
      }
      if (changes[STORAGE_KEY_DECISION_OPINIONS]) {
        renderOpinionCachePanels(changes[STORAGE_KEY_DECISION_OPINIONS].newValue);
      }
    });
  }
}

initSidepanelThemeSwitcher();
bootstrap().then(() => initTaskHomeAndStatusBar());
