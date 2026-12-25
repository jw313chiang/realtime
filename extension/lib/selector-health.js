/**
 * 校務快轉選擇器健康檢查模組（純本機離線、唯讀 DOM 檢查）
 *
 * 功能：
 *   - 評估編輯器頁（DocEditorHome）與清單頁（USER_LIST_WORK_*）關鍵選擇器狀態：
 *     綠燈（green = 正常）、黃燈（yellow = 部分失效）、紅燈（red = 主要功能失效）。
 *   - 檢查結果存 chrome.storage.local（nspsSelectorHealth），供側邊欄即時顯示。
 *   - 失效時提供「公文系統可能改版」提示與去敏診斷輸出（絕不含文號、主旨、姓名、Token）。
 */

export const STORAGE_KEY_SELECTOR_HEALTH = 'nspsSelectorHealth';

export const HEALTH_PAGE_LABELS = Object.freeze({
  edmsEditor: '公文編輯器（DocEditorHome）',
  odisList: '公文清單頁（USER_LIST_WORK）'
});

/**
 * 去敏路徑：去除查詢參數、hash 與 5 碼以上數字／長亂碼 Token
 * @param {string} rawPath
 * @returns {string}
 */
export function sanitizeHealthPath(rawPath) {
  const s = String(rawPath ?? '').trim();
  if (!s) return '';
  return s
    .split(/[?#]/)[0]
    .replace(/\d{5,}/g, '[NUM]')
    .replace(/[A-Za-z0-9_-]{24,}/g, '[TOKEN]');
}

/**
 * 依檢查項目清單評估健康狀態：
 * - 全部通過 -> green（正常）
 * - 任一 critical 項目失效 -> red（主要功能失效）
 * - 僅非 critical 項目失效 -> yellow（部分失效）
 *
 * @param {{
 *   pageType: 'edmsEditor' | 'odisList',
 *   pathname?: string,
 *   checks: Array<{ key: string, label: string, ok: boolean, critical?: boolean }>,
 *   checkedAt?: number
 * }} params
 */
export function evaluateSelectorHealth({
  pageType,
  pathname = '',
  checks = [],
  checkedAt = Date.now()
}) {
  const safeChecks = Array.isArray(checks)
    ? checks
        .filter((c) => c && typeof c.key === 'string')
        .map((c) => ({
          key: String(c.key).trim(),
          label: String(c.label || c.key).trim(),
          ok: Boolean(c.ok),
          critical: Boolean(c.critical)
        }))
    : [];

  const passed = safeChecks.filter((c) => c.ok).map(({ key, label }) => ({ key, label }));
  const failed = safeChecks
    .filter((c) => !c.ok)
    .map(({ key, label, critical }) => ({ key, label, critical }));

  let level = 'green';
  let summary = '正常';
  if (failed.some((f) => f.critical)) {
    level = 'red';
    summary = '主要功能失效';
  } else if (failed.length > 0) {
    level = 'yellow';
    summary = '部分失效';
  }

  return {
    pageType: pageType === 'odisList' ? 'odisList' : 'edmsEditor',
    pageLabel: HEALTH_PAGE_LABELS[pageType] || '公文頁面',
    pathname: sanitizeHealthPath(pathname),
    checkedAt: Number.isFinite(checkedAt) ? checkedAt : Date.now(),
    level,
    summary,
    needsAttention: level !== 'green',
    warningMessage:
      level !== 'green'
        ? '公文系統可能改版，部分選擇器未找到，請複製去敏診斷回報維修。'
        : '',
    passed,
    failed
  };
}

/**
 * 正規化儲存於 chrome.storage.local 的健康檢查資料
 * @param {Record<string, any>} [raw]
 */
export function normalizeHealthStore(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const key of ['edmsEditor', 'odisList']) {
    const entry = raw[key];
    if (!entry || typeof entry !== 'object') continue;
    const level = ['green', 'yellow', 'red'].includes(entry.level) ? entry.level : 'yellow';
    out[key] = {
      pageType: key,
      pageLabel: HEALTH_PAGE_LABELS[key],
      pathname: sanitizeHealthPath(entry.pathname || ''),
      checkedAt: Number(entry.checkedAt) || 0,
      level,
      summary: String(entry.summary || (level === 'green' ? '正常' : level === 'red' ? '主要功能失效' : '部分失效')),
      needsAttention: level !== 'green',
      warningMessage:
        level !== 'green'
          ? '公文系統可能改版，部分選擇器未找到，請複製去敏診斷回報維修。'
          : '',
      passed: Array.isArray(entry.passed)
        ? entry.passed.map((p) => ({ key: String(p?.key || ''), label: String(p?.label || '') })).filter((p) => p.key)
        : [],
      failed: Array.isArray(entry.failed)
        ? entry.failed
            .map((f) => ({
              key: String(f?.key || ''),
              label: String(f?.label || ''),
              critical: Boolean(f?.critical)
            }))
            .filter((f) => f.key)
        : []
    };
  }
  return out;
}

/**
 * 合併單一頁面最新檢查報告至總健康儲存物件
 */
export function mergeHealthReport(store = {}, report) {
  const next = normalizeHealthStore(store);
  if (!report || !report.pageType) return next;
  next[report.pageType] = normalizeHealthStore({ [report.pageType]: report })[report.pageType];
  return next;
}

/**
 * 彙總編輯器頁與清單頁的整體健康燈號（red > yellow > green；皆無紀錄為 unknown）
 */
export function getOverallHealthStatus(store = {}) {
  const normalized = normalizeHealthStore(store);
  const reports = Object.values(normalized);
  if (reports.length === 0) {
    return {
      level: 'unknown',
      summary: '待檢測',
      needsAttention: false,
      warningMessage: '',
      reports: []
    };
  }

  let level = 'green';
  let summary = '正常';
  if (reports.some((r) => r.level === 'red')) {
    level = 'red';
    summary = '主要功能失效';
  } else if (reports.some((r) => r.level === 'yellow')) {
    level = 'yellow';
    summary = '部分失效';
  }

  return {
    level,
    summary,
    needsAttention: level !== 'green',
    warningMessage:
      level !== 'green'
        ? '公文系統可能改版，請點擊「複製去敏診斷」回報維修。'
        : '',
    reports
  };
}

/**
 * 產出去敏選擇器健康診斷報告（不含文號、主旨、姓名、欄位值、Cookie、Token）
 */
export function buildSanitizedHealthDiagnostic(store = {}) {
  const overall = getOverallHealthStatus(store);
  return {
    schemaVersion: 1,
    sanitized: true,
    note: '已去敏：僅含選擇器健康狀態與路徑，不含文號、主旨、姓名、欄位值或 Token',
    overallLevel: overall.level,
    overallSummary: overall.summary,
    pages: overall.reports.map((r) => ({
      pageType: r.pageType,
      pathname: sanitizeHealthPath(r.pathname),
      checkedAtIso: r.checkedAt ? new Date(r.checkedAt).toISOString() : '',
      level: r.level,
      summary: r.summary,
      passed: r.passed.map((p) => p.key),
      failed: r.failed.map((f) => ({ key: f.key, critical: f.critical }))
    }))
  };
}
