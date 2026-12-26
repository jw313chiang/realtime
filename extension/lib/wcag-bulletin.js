/**
 * WCAG 2.1 AA 無障礙校網公告 HTML 產生模組（純本機離線運作）
 *
 * 功能：
 *   - 產出語意標籤（<article>、<section>、<h2>、<h3>、<ul class="list-unstyled">）。
 *   - 附件連結自動標註檔案類型與檔案大小說明，附另開新視窗無障礙提示（target="_blank" rel="noopener noreferrer"）。
 *   - 自動偵測圖片 alt 屬性缺失，補上預設提示並回傳 altWarnings 提醒承辦人補填替代文字。
 *   - 只產生與複製 HTML，絕不自動發布。
 */

import { escapeHtml, linkifyHtml } from './formatter.js';

const FILE_TYPE_MAP = Object.freeze({
  pdf: 'PDF 檔',
  doc: 'Word 檔',
  docx: 'Word 檔',
  odt: 'ODT 檔',
  ods: 'ODS 檔',
  odp: 'ODP 檔',
  xls: 'Excel 檔',
  xlsx: 'Excel 檔',
  ppt: 'PowerPoint 檔',
  pptx: 'PowerPoint 檔',
  zip: 'ZIP 壓縮檔',
  rar: 'RAR 壓縮檔',
  '7z': '7Z 壓縮檔',
  jpg: 'JPG 圖片檔',
  jpeg: 'JPEG 圖片檔',
  png: 'PNG 圖片檔',
  gif: 'GIF 圖片檔',
  webp: 'WebP 圖片檔',
  txt: '純文字檔',
  csv: 'CSV 檔'
});

/**
 * 格式化檔案大小（位元組轉易讀字串）
 * @param {number | string | undefined} size
 * @returns {string}
 */
export function formatFileSize(size) {
  if (typeof size === 'string' && size.trim()) {
    const trimmed = size.trim();
    if (/^\d+$/.test(trimmed)) {
      return formatFileSize(Number(trimmed));
    }
    return trimmed;
  }
  const bytes = Number(size);
  if (!Number.isFinite(bytes) || bytes <= 0) return '大小依實際下載為準';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * 推論單筆附件的檔案類型與大小無障礙說明文字
 * @param {{ name?: string, url?: string, size?: number | string, sizeBytes?: number }} att
 * @returns {{ name: string, fileType: string, sizeLabel: string, ariaDesc: string }}
 */
export function inferAttachmentAccessibleMeta(att = {}) {
  const name = String(att.name || att.filename || '未命名附件').trim();
  const source = `${name} ${String(att.url || '')}`;
  const extMatch = source.match(/\.([a-z0-9]{2,5})(?:[?#\s]|$)/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : '';
  const fileType = FILE_TYPE_MAP[ext] || '檔案';
  const sizeLabel = formatFileSize(att.size ?? att.sizeBytes);
  const ariaDesc = `${fileType}，${sizeLabel}`;
  return { name, fileType, sizeLabel, ariaDesc };
}

/**
 * 檢查並補齊 HTML 片段中缺少 alt 屬性的 <img> 標籤
 * @param {string} htmlFragment
 * @returns {{ html: string, missingAltCount: number }}
 */
export function ensureImageAltHints(htmlFragment = '') {
  let missingAltCount = 0;
  const fixed = String(htmlFragment ?? '').replace(/<img\b([^>]*)>/gi, (match, attrs) => {
    const hasNonEmptyAlt = /\balt\s*=\s*(?:"[^"]+"|'[^']+')/i.test(attrs);
    if (hasNonEmptyAlt) return match;
    missingAltCount += 1;
    const cleanedAttrs = attrs.replace(/\balt\s*=\s*(?:""|'')/i, '').trim();
    const space = cleanedAttrs ? ` ${cleanedAttrs}` : '';
    return `<img${space} alt="公告附圖（請承辦人補充具體替代文字）">`;
  });
  return { html: fixed, missingAltCount };
}

/**
 * 產出 WCAG 2.1 AA 語意無障礙公告 HTML（只供複製，絕不自動發布）
 *
 * @param {{
 *   title?: string,
 *   bodyHtml?: string,
 *   bodyPlainText?: string,
 *   parsed?: Record<string, any>,
 *   events?: Array<Record<string, any>>,
 *   attachments?: Array<Record<string, any>>
 * }} params
 * @returns {{ html: string, missingAltCount: number, hasImageHint: boolean }}
 */
export function buildWcagBulletinHtml({
  title = '',
  bodyHtml = '',
  bodyPlainText = '',
  parsed = {},
  events = [],
  attachments = []
} = {}) {
  const safeTitle = String(title || parsed?.simplifiedTitle || parsed?.subject || '校園公告').trim();
  const sections = [];

  sections.push(`<h2>${escapeHtml(safeTitle)}</h2>`);

  // 1. 公文基本資訊（語意清單 list-unstyled）
  const metaItems = [];
  if (parsed?.agency) {
    metaItems.push(`<li><strong>發文機關：</strong>${escapeHtml(parsed.agency)}</li>`);
  }
  if (parsed?.docNumber) {
    metaItems.push(`<li><strong>發文字號：</strong>${escapeHtml(parsed.docNumber)}</li>`);
  }
  if (metaItems.length > 0) {
    sections.push(
      `<section aria-label="公告基本資訊">\n  <ul class="list-unstyled">\n    ${metaItems.join('\n    ')}\n  </ul>\n</section>`
    );
  }

  // 2. 重要時間提醒
  const activeEvents = Array.isArray(events) ? events.filter((e) => e && e.selected !== false) : [];
  if (activeEvents.length > 0) {
    const evLis = activeEvents.map((ev) => {
      const dateStr =
        ev.endDate && ev.endDate !== ev.startDate ? `${ev.startDate} 至 ${ev.endDate}` : ev.startDate || '';
      const timeStr = ev.allDay ? '' : ev.startTime ? ` ${ev.startTime}${ev.endTime ? `-${ev.endTime}` : ''}` : '';
      const locStr = ev.location ? `（地點：${ev.location}）` : '';
      const label = ev.label ? `${ev.label}：` : '';
      return `<li>${escapeHtml(`${label}${dateStr}${timeStr}${locStr}`)}</li>`;
    });
    sections.push(
      `<section aria-label="重要時間提醒">\n  <h3>重要時間提醒</h3>\n  <ul class="list-unstyled">\n    ${evLis.join('\n    ')}\n  </ul>\n</section>`
    );
  }

  // 3. 公告內文（優先保留純文字轉語意段落；若帶入 bodyHtml 檢查圖片 alt）
  let missingAltCount = 0;
  let bodyBlock = '';
  const hasImgInBodyHtml = /<img\b/i.test(String(bodyHtml || ''));

  if (hasImgInBodyHtml) {
    const altRes = ensureImageAltHints(bodyHtml);
    missingAltCount = altRes.missingAltCount;
    bodyBlock = altRes.html;
  } else {
    const lines = String(bodyPlainText || parsed?.bodyText || '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length > 0) {
      bodyBlock = lines.map((line) => `<p>${linkifyHtml(line)}</p>`).join('\n  ');
    } else if (bodyHtml) {
      const altRes = ensureImageAltHints(bodyHtml);
      missingAltCount = altRes.missingAltCount;
      bodyBlock = altRes.html;
    }
  }

  if (bodyBlock) {
    sections.push(`<section aria-label="公告內容">\n  <h3>說明</h3>\n  ${bodyBlock}\n</section>`);
  }

  // 4. 相關附件（list-unstyled，每個附件連結含檔案類型與大小說明）
  const attList = Array.isArray(attachments) && attachments.length > 0
    ? attachments
    : Array.isArray(parsed?.attachments)
      ? parsed.attachments
      : [];

  if (attList.length > 0) {
    const attLis = attList.map((att) => {
      const meta = inferAttachmentAccessibleMeta(att);
      const url = String(att?.url || '').trim();
      const descText = `${meta.name}（${meta.ariaDesc}，另開新視窗）`;
      if (url && /^https?:\/\//i.test(url)) {
        return `<li><a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(descText)}">${escapeHtml(meta.name)}（${escapeHtml(meta.ariaDesc)}）</a></li>`;
      }
      return `<li>${escapeHtml(meta.name)}（${escapeHtml(meta.ariaDesc)}，請於公告下方附件區下載）</li>`;
    });
    sections.push(
      `<section aria-label="相關附件下載">\n  <h3>相關附件</h3>\n  <ul class="list-unstyled">\n    ${attLis.join('\n    ')}\n  </ul>\n</section>`
    );
  }

  // 若有缺 alt 的圖片，附上可見的無障礙提醒註解（HTML comment，不會破壞前端版面）
  const altNote =
    missingAltCount > 0
      ? `\n<!-- 無障礙提示：偵測到 ${missingAltCount} 張圖片缺少 alt 替代文字，已補上預設提醒，發布前請修改為具體圖片描述。 -->`
      : '';

  const html = `<article aria-label="${escapeHtml(safeTitle)}">\n${sections.join('\n')}${altNote}\n</article>`;
  return {
    html,
    missingAltCount,
    hasImageHint: missingAltCount > 0
  };
}

const GENERIC_LINK_TEXT_RE = /^(?:點此|按此|這裡|按這裡|點擊這裡|連結|網址|詳情|更多|查看|下載|here|click here|link|more)$/i;
const GENERIC_ATTACHMENT_NAME_RE = /^(?:附件|附檔|檔案)\s*[0-9一二三四五六七八九十]+(?:\.[a-z0-9]{2,5})?$/i;
const GENERIC_ALT_RE = /^(?:圖片|照片|圖|img|image|photo|picture|公告附圖（請承辦人補充具體替代文字）)$/i;

/**
 * 檢查產生後的公佈欄貼文是否符合 WCAG 2.1 AA 無障礙公告規定
 *
 * 檢核項目：
 *   1. 標題完整性（非空且簡明）
 *   2. 圖片替代文字（<img> 須具備有意義的非空 alt）
 *   3. 連結文字語意與另開新視窗提示（避免「點此／連結」、target="_blank" 應含另開新視窗提示）
 *   4. 附件無障礙命名與格式說明（避開「附件1／附件2」並含檔案類型提示）
 *   5. 表格結構（若含 <table> 應具 <th> 表頭）
 *   6. 空白段落雜訊（避免過多連續空白段落干擾螢幕報讀器）
 *
 * @param {{ title?: string, html?: string, attachments?: Array<Record<string, any>> }} params
 * @returns {{
 *   passed: boolean,
 *   level: 'pass' | 'warn' | 'fail',
 *   passCount: number,
 *   totalCount: number,
 *   summary: string,
 *   checks: Array<{ key: string, label: string, status: 'pass' | 'warn' | 'fail', message: string }>
 * }}
 */
export function auditWcagBulletin({ title = '', html = '', attachments = [] } = {}) {
  const safeTitle = String(title ?? '').trim();
  const safeHtml = String(html ?? '');
  const checks = [];

  // 1. 標題檢核
  if (!safeTitle) {
    checks.push({
      key: 'title',
      label: '公告標題',
      status: 'fail',
      message: '缺少公告標題，請填寫明確主旨。'
    });
  } else {
    checks.push({
      key: 'title',
      label: '公告標題',
      status: 'pass',
      message: '已具備明確公告標題。'
    });
  }

  // 2. 圖片 alt 檢核
  const imgMatches = [...safeHtml.matchAll(/<img\b([^>]*)>/gi)];
  if (imgMatches.length === 0) {
    checks.push({
      key: 'imageAlt',
      label: '圖片替代文字（alt）',
      status: 'pass',
      message: '本篇無內嵌圖片，符合規範。'
    });
  } else {
    let missingAlt = 0;
    let genericAlt = 0;
    for (const m of imgMatches) {
      const attrs = m[1] || '';
      const altMatch = attrs.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      const altVal = (altMatch?.[1] ?? altMatch?.[2] ?? '').trim();
      if (!altVal) missingAlt += 1;
      else if (GENERIC_ALT_RE.test(altVal)) genericAlt += 1;
    }
    if (missingAlt > 0) {
      checks.push({
        key: 'imageAlt',
        label: '圖片替代文字（alt）',
        status: 'fail',
        message: `有 ${missingAlt} 張圖片缺少 alt 替代文字，請補充圖片描述。`
      });
    } else if (genericAlt > 0) {
      checks.push({
        key: 'imageAlt',
        label: '圖片替代文字（alt）',
        status: 'warn',
        message: `有 ${genericAlt} 張圖片的 alt 過於籠統（如預設提醒或「圖片」），建議改為具體說明。`
      });
    } else {
      checks.push({
        key: 'imageAlt',
        label: '圖片替代文字（alt）',
        status: 'pass',
        message: `共 ${imgMatches.length} 張圖片皆具備有效 alt 替代文字。`
      });
    }
  }

  // 3. 超連結語意與另開新視窗檢核
  const linkMatches = [...safeHtml.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
  if (linkMatches.length === 0) {
    checks.push({
      key: 'links',
      label: '超連結語意',
      status: 'pass',
      message: '本篇無內嵌超連結。'
    });
  } else {
    let badText = 0;
    let missingBlankHint = 0;
    for (const m of linkMatches) {
      const attrs = m[1] || '';
      const innerText = (m[2] || '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (!innerText || GENERIC_LINK_TEXT_RE.test(innerText)) {
        badText += 1;
      }
      if (/target\s*=\s*["']?_blank["']?/i.test(attrs)) {
        const titleAttr = attrs.match(/\btitle\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
        const combined = `${innerText} ${titleAttr?.[1] || titleAttr?.[2] || ''}`;
        if (!/另開|新視窗|new window/i.test(combined)) {
          missingBlankHint += 1;
        }
      }
    }
    if (badText > 0) {
      checks.push({
        key: 'links',
        label: '超連結語意',
        status: 'fail',
        message: `有 ${badText} 個連結文字過於籠統（如「點此」「連結」），請改為具體頁面或檔案名稱。`
      });
    } else if (missingBlankHint > 0) {
      checks.push({
        key: 'links',
        label: '超連結語意',
        status: 'warn',
        message: `有 ${missingBlankHint} 個另開新視窗連結缺少「另開新視窗」提示（可用「複製無障礙 HTML」自動補齊）。`
      });
    } else {
      checks.push({
        key: 'links',
        label: '超連結語意',
        status: 'pass',
        message: `共 ${linkMatches.length} 個連結皆具語意說明。`
      });
    }
  }

  // 4. 附件命名與格式檢核
  const attList = Array.isArray(attachments) ? attachments : [];
  if (attList.length === 0) {
    checks.push({
      key: 'attachments',
      label: '附件無障礙命名',
      status: 'pass',
      message: '本篇無附件項目。'
    });
  } else {
    const vagueNames = attList.filter((a) => GENERIC_ATTACHMENT_NAME_RE.test(String(a?.name || a?.filename || '').trim()));
    if (vagueNames.length > 0) {
      checks.push({
        key: 'attachments',
        label: '附件無障礙命名',
        status: 'warn',
        message: `有 ${vagueNames.length} 個附件名稱為「附件1／附件2」等籠統命名，建議改為具體文件名稱並註明檔案格式。`
      });
    } else {
      checks.push({
        key: 'attachments',
        label: '附件無障礙命名',
        status: 'pass',
        message: `共 ${attList.length} 個附件皆具具體檔名，可附檔案類型與大小說明。`
      });
    }
  }

  // 5. 表格結構檢核（若有 <table>）
  const tableMatches = [...safeHtml.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)];
  if (tableMatches.length > 0) {
    const missingTh = tableMatches.filter((m) => !/<th\b/i.test(m[1] || '')).length;
    if (missingTh > 0) {
      checks.push({
        key: 'tables',
        label: '表格表頭（<th>）',
        status: 'fail',
        message: `有 ${missingTh} 個表格缺少 <th> 表頭儲存格，螢幕報讀器難以辨識欄列關係。`
      });
    } else {
      checks.push({
        key: 'tables',
        label: '表格表頭（<th>）',
        status: 'pass',
        message: `共 ${tableMatches.length} 個表格皆具 <th> 表頭。`
      });
    }
  }

  // 6. 空白段落雜訊檢核
  const emptyParaCount = (safeHtml.match(/<p[^>]*>\s*(?:&nbsp;|\u00a0|<br\s*\/?>|\s)*<\/p>/gi) || []).length;
  if (emptyParaCount >= 2) {
    checks.push({
      key: 'emptyParagraphs',
      label: '空白段落雜訊',
      status: 'warn',
      message: `偵測到 ${emptyParaCount} 個空白段落，建議清除以免螢幕報讀器朗讀多餘空白。`
    });
  } else {
    checks.push({
      key: 'emptyParagraphs',
      label: '空白段落雜訊',
      status: 'pass',
      message: '無多餘空白段落。'
    });
  }

  const hasFail = checks.some((c) => c.status === 'fail');
  const hasWarn = checks.some((c) => c.status === 'warn');
  const passCount = checks.filter((c) => c.status === 'pass').length;
  const level = hasFail ? 'fail' : hasWarn ? 'warn' : 'pass';
  const summary =
    level === 'pass'
      ? `符合無障礙公告規定（${passCount}/${checks.length} 項全數通過）`
      : level === 'warn'
        ? `大致符合，有 ${checks.filter((c) => c.status === 'warn').length} 項無障礙建議可優化（${passCount}/${checks.length} 項通過）`
        : `未符合無障礙規定：有 ${checks.filter((c) => c.status === 'fail').length} 項必要修正（${passCount}/${checks.length} 項通過）`;

  return {
    passed: level === 'pass',
    level,
    passCount,
    totalCount: checks.length,
    summary,
    checks
  };
}
