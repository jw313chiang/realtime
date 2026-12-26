/**
 * 附件檔名辨識、過濾、去重與下載路徑產生工具（純函式，便於單元測試）
 */

export const FILE_EXT_PATTERN =
  /\.(?:pdf|docx?|xlsx?|pptx?|odt|ods|odp|zip|rar|7z|jpe?g|png|gif|tiff?|csv|txt|rtf|mp4|mp3|di)(?:$|[?#])/i;

export const FILENAME_IN_TEXT_PATTERN =
  /([^\s\\/:*?"<>|()（）[\]【】]{1,120}\.(?:pdf|docx?|xlsx?|pptx?|odt|ods|odp|zip|rar|7z|jpe?g|png|gif|tiff?|csv|txt|rtf|mp4|mp3|di))/i;

export const DOWNLOAD_URL_HINT_PATTERN =
  /(?:\/download\b|download\.(?:aspx|php|jsp|do)|getfile|getatt|downfile|downloadfile|attach(?:ment)?|file_sn=|op=tufdl|att_id=|fileid=|act=download)/i;

export const ONCLICK_DOWNLOAD_PATTERN =
  /(?:download|downfile|getfile|getatt|attach|openfile|docfile|__dopostback)/i;

/**
 * 清理不合法的檔名字元（相容 Windows / macOS）
 * @param {string} name
 * @param {string} fallback
 * @returns {string}
 */
export function sanitizeFilename(name = '', fallback = 'attachment') {
  const cleaned = String(name || '')
    .replace(/[\u0000-\u001f\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim();

  if (!cleaned) return fallback;
  return cleaned.length > 100 ? cleaned.slice(0, 100).trim() : cleaned;
}

/**
 * 判斷 DOM 元素屬性是否屬於可下載附件
 * @param {{href?: string, text?: string, title?: string, downloadAttr?: string, onclick?: string, inAttachmentSection?: boolean}} info
 * @returns {boolean}
 */
export function isAttachmentCandidate(info = {}) {
  const href = String(info.href || '').trim();
  const text = String(info.text || '').trim();
  const title = String(info.title || '').trim();
  const downloadAttr = String(info.downloadAttr || '').trim();
  const onclick = String(info.onclick || '').trim();

  const hasHttpHref = /^https?:\/\//i.test(href);
  const hasJsAction = Boolean(onclick) || /^javascript:/i.test(href);
  if (!hasHttpHref && !hasJsAction && !downloadAttr) return false;

  // 1. 明確有 download 屬性
  if (downloadAttr) return true;

  // 2. 網址以常見附件副檔名結尾
  if (hasHttpHref && FILE_EXT_PATTERN.test(href)) return true;

  // 3. 文字或 title 中包含明確檔名與副檔名（例如「實施計畫.pdf」）
  if (FILENAME_IN_TEXT_PATTERN.test(text) || FILENAME_IN_TEXT_PATTERN.test(title)) return true;

  // 4. 動態下載網址（台灣公文系統與 XOOPS 常見）
  if (hasHttpHref && DOWNLOAD_URL_HINT_PATTERN.test(href)) return true;

  // 5. JavaScript onclick 下載按鈕
  if (hasJsAction && ONCLICK_DOWNLOAD_PATTERN.test(`${onclick} ${href}`)) {
    if (info.inAttachmentSection || /下載|附件|檔案|簡章|計畫|報名表|名冊/.test(`${text} ${title}`)) {
      return true;
    }
  }

  // 6. 位於「附件」區塊內的連結或按鈕
  if (info.inAttachmentSection && (hasHttpHref || hasJsAction) && text.length >= 2 && text.length <= 120) {
    if (!/^(?:關閉|取消|返回|上一頁|下一頁|列印|登出)$/.test(text)) {
      return true;
    }
  }

  return false;
}

/**
 * 從連結文字、download 屬性或 URL 推論最乾淨的中文附件檔名
 * @param {string} label
 * @param {string} href
 * @param {string} downloadAttr
 * @returns {string}
 */
export function inferFilenameFromUrlOrLabel(label = '', href = '', downloadAttr = '') {
  if (downloadAttr && downloadAttr.trim()) {
    return sanitizeFilename(downloadAttr.trim());
  }

  // 1. 優先從文字抓明確「檔名.副檔名」（去掉如 (256KB) 大小標註）
  const labelMatch = String(label || '').match(FILENAME_IN_TEXT_PATTERN);
  if (labelMatch) {
    return sanitizeFilename(labelMatch[1]);
  }

  // 2. 從 URL 路徑或 query string 抓檔名
  if (href && /^https?:\/\//i.test(href)) {
    try {
      const u = new URL(href);
      for (const key of ['filename', 'file', 'name', 'fname', 'attname']) {
        const val = u.searchParams.get(key);
        if (val && FILENAME_IN_TEXT_PATTERN.test(val)) {
          return sanitizeFilename(decodeURIComponent(val));
        }
      }
      const lastSeg = decodeURIComponent(u.pathname.split('/').pop() || '');
      if (lastSeg && FILE_EXT_PATTERN.test(lastSeg)) {
        return sanitizeFilename(lastSeg);
      }
    } catch {
      // Ignore malformed URL
    }
  }

  // 3. 退回整理後的按鈕文字（移除檔案大小、下載字樣）
  const cleanedLabel = String(label || '')
    .replace(/[（(]\s*\d+(?:\.\d+)?\s*(?:KB|MB|GB|Bytes?)\s*[）)]/gi, '')
    .replace(/^(?:\d+[.)、]\s*)/, '')
    .trim();

  return sanitizeFilename(cleanedLabel || '公文附件');
}

/**
 * 正規化案號資料夾名稱（優先取案號／公文文號，無案號時退回安全標題）
 * @param {string} caseNoOrTitle
 * @param {string} [fallback='公文附件']
 * @returns {string}
 */
export function normalizeCaseFolderName(caseNoOrTitle = '', fallback = '公文附件') {
  const raw = String(caseNoOrTitle || '').trim();
  if (!raw) return sanitizeFilename(fallback, '公文附件');
  // 若為校內案號／總收文號（如 1150006198 或含「文號：1150006198」），優先取乾淨數字案號
  const pureCase = raw.match(/^(?:(?:公文)?(?:案號|文號)\s*[：:]?\s*)?(\d{6,14})$/);
  if (pureCase) return pureCase[1];
  return sanitizeFilename(raw, fallback).slice(0, 32).trim();
}

/**
 * 組合 Chrome downloads API 使用的相對子資料夾路徑（系統「下載/<案號>/<檔名>」）
 * @param {string} caseNoOrTitle 案號（優先）或公文標題
 * @param {string} filename
 * @returns {string}
 */
export function buildDownloadPath(caseNoOrTitle = '', filename = 'attachment') {
  const safeFolder = normalizeCaseFolderName(caseNoOrTitle, '公文附件');
  const safeFile = sanitizeFilename(filename, 'attachment');
  return `${safeFolder}/${safeFile}`;
}

/**
 * 判斷是否為公文系統／網站共用的說明手冊或元件下載（非單一公文的附件）
 * @param {string} name
 * @param {string} href
 * @returns {boolean}
 */
export function isSystemChromeOrHelpAttachment(name = '', href = '') {
  const combined = `${name} ${href}`;
  return /(?:操作手冊|使用手冊|教學手冊|系統說明|元件下載|跨平台元件|自然人憑證|驅動程式|安裝程式|安裝說明|常見問題|manual|userguide|driver|setup\.exe)/i.test(
    combined
  );
}

/**
 * 去除重複偵測到的附件（同一網址或同一框架同一按鈕只留一筆）
 * @param {Array<object>} items
 * @returns {Array<object>}
 */
export function dedupeAttachments(items = []) {
  const seen = new Set();
  const result = [];

  for (const item of items) {
    if (!item) continue;
    const key =
      item.kind === 'url' && item.href
        ? `url:${item.href}`
        : `click:${item.frameId ?? 0}:${item.attId || item.name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
  }

  return result;
}
