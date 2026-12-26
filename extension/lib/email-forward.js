/**
 * 純本機公文轉寄 Email 模組（產生 mailto: 連結，不連網、不自動寄送）
 *
 * 功能：
 *   - 產生標準 mailto: 連結：主旨含文號、速件自動加【速件】，內文含主旨／說明摘要／限辦日期。
 *   - 收件群組可自訂並儲存於本機 chrome.storage.local（nspsEmailRecipientGroups）。
 *   - 不連線任何外部伺服器、不自動寄出，由使用者於預設信箱檢視後親自按送出。
 */

export const STORAGE_KEY_EMAIL_GROUPS = 'nspsEmailRecipientGroups';

const URGENT_RE = /(?:最速件|速件|急件|特急件)/;
const EMAIL_TOKEN_RE = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;

/**
 * 解析並標準化收件人 Email 清單字串（支援逗號、分號、頓號、空白分隔）
 * @param {string | string[]} input
 * @returns {string[]}
 */
export function parseEmailList(input) {
  const raw = Array.isArray(input) ? input.join(',') : String(input ?? '');
  const parts = raw
    .split(/[\s,;，；、\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const seen = new Set();
  const valid = [];
  for (const item of parts) {
    const key = item.toLowerCase();
    if (!EMAIL_TOKEN_RE.test(item) || seen.has(key)) continue;
    seen.add(key);
    valid.push(item);
  }
  return valid;
}

/**
 * 標準化使用者自訂收件群組清單
 * @param {Array<Record<string, any>>} [raw]
 * @returns {Array<{ id: string, name: string, emails: string[] }>}
 */
export function normalizeEmailGroups(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const name = String(item.name || '').trim();
    const emails = parseEmailList(item.emails);
    if (!name || emails.length === 0) continue;
    const id = String(item.id || '').trim() || `grp-${out.length + 1}-${name}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name, emails });
  }
  return out;
}

/**
 * 新增或更新收件群組
 * @param {Array<Record<string, any>>} groups
 * @param {{ id?: string, name?: string, emails?: string | string[] }} draft
 * @returns {{ ok: boolean, groups: Array<{ id: string, name: string, emails: string[] }>, saved?: any, error?: string }}
 */
export function upsertEmailGroup(groups = [], draft = {}) {
  const existing = normalizeEmailGroups(groups);
  const name = String(draft?.name || '').trim();
  const emails = parseEmailList(draft?.emails);
  if (!name) {
    return { ok: false, groups: existing, error: '請輸入收件群組名稱。' };
  }
  if (emails.length === 0) {
    return { ok: false, groups: existing, error: '請輸入至少一筆有效的 Email 位址。' };
  }

  const id = String(draft?.id || '').trim() || `grp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const saved = { id, name, emails };
  const idx = existing.findIndex((g) => g.id === id);
  const next = [...existing];
  if (idx >= 0) next[idx] = saved;
  else next.push(saved);

  return { ok: true, groups: next, saved };
}

/**
 * 刪除收件群組
 * @param {Array<Record<string, any>>} groups
 * @param {string} id
 */
export function deleteEmailGroup(groups = [], id = '') {
  const existing = normalizeEmailGroups(groups);
  const targetId = String(id || '').trim();
  const next = existing.filter((g) => g.id !== targetId);
  if (next.length === existing.length) {
    return { ok: false, groups: existing, error: '找不到要刪除的收件群組。' };
  }
  return { ok: true, groups: next };
}

/**
 * 偵測公文是否為速件（最速件／速件／急件）
 * @param {Record<string, any>} [parsed]
 * @returns {boolean}
 */
export function detectUrgentDoc(parsed = {}) {
  const hay = [
    parsed?.speed,
    parsed?.urgency,
    parsed?.subject,
    parsed?.rawText ? String(parsed.rawText).slice(0, 600) : ''
  ]
    .filter(Boolean)
    .join(' ');
  return URGENT_RE.test(hay);
}

/**
 * 產生 Gmail 網頁版撰寫視窗 URL（純文字連結，不連網、不自動寄送，由使用者確認後親自按傳送）
 * @param {{ toList?: string[], ccList?: string[], subject?: string, body?: string }} params
 * @returns {{ gmailUrl: string, truncated: boolean }}
 */
export function buildGmailComposeUrl({ toList = [], ccList = [], subject = '', body = '' } = {}) {
  const MAX_BODY_CHARS = 1800;
  let safeBody = String(body || '');
  let truncated = false;
  if (safeBody.length > MAX_BODY_CHARS) {
    safeBody = `${safeBody.slice(0, MAX_BODY_CHARS - 24)}…\n（全文較長，已同步複製剪貼簿可貼上）`;
    truncated = true;
  }
  const params = new URLSearchParams();
  params.set('view', 'cm');
  params.set('fs', '1');
  if (toList.length > 0) params.set('to', toList.join(','));
  if (ccList.length > 0) params.set('cc', ccList.join(','));
  if (subject) params.set('su', String(subject));
  if (safeBody) params.set('body', safeBody);
  return {
    gmailUrl: `https://mail.google.com/mail/?${params.toString()}`,
    truncated
  };
}

/**
 * 產生純本機轉寄 Email 的 Gmail 撰寫連結與 mailto: 連結（不連網、不自動寄送）
 *
 * @param {{
 *   parsed?: Record<string, any>,
 *   title?: string,
 *   summaryText?: string,
 *   deadlineText?: string,
 *   customNote?: string,
 *   attachmentNames?: string[],
 *   toEmails?: string | string[],
 *   ccEmails?: string | string[],
 *   forceUrgent?: boolean
 * }} params
 * @returns {{ mailtoUrl: string, gmailUrl: string, gmailBodyTruncated: boolean, subject: string, body: string, isUrgent: boolean, toList: string[], ccList: string[] }}
 */
export function buildForwardMailto({
  parsed = {},
  title = '',
  summaryText = '',
  deadlineText = '',
  customNote = '',
  attachmentNames = [],
  toEmails = [],
  ccEmails = [],
  forceUrgent
} = {}) {
  const isUrgent = typeof forceUrgent === 'boolean' ? forceUrgent : detectUrgentDoc(parsed);
  const docNo = String(parsed?.docNumber || '').trim();
  const baseTitle = String(title || parsed?.simplifiedTitle || parsed?.subject || '公文轉知').trim();

  const subjectParts = [];
  if (isUrgent && !baseTitle.startsWith('【速件】')) {
    subjectParts.push('【速件】');
  }
  if (docNo && !baseTitle.includes(docNo)) {
    subjectParts.push(`[${docNo}] `);
  }
  subjectParts.push(baseTitle);
  const subject = subjectParts.join('');

  const bodyLines = [];
  const cleanNote = String(customNote || '').trim();
  if (cleanNote) {
    bodyLines.push(cleanNote);
    bodyLines.push('');
  }
  bodyLines.push(`主旨：${String(parsed?.subject || baseTitle).trim()}`);
  if (docNo) {
    bodyLines.push(`發文字號：${docNo}`);
  }
  if (parsed?.agency) {
    bodyLines.push(`發文機關：${String(parsed.agency).trim()}`);
  }
  const cleanDeadline = String(deadlineText || '').trim();
  if (cleanDeadline) {
    bodyLines.push(`限辦日期：${cleanDeadline}`);
  }

  const rawSummary = String(summaryText || parsed?.bodyText || '').trim();
  if (rawSummary) {
    const truncated = rawSummary.length > 1000 ? `${rawSummary.slice(0, 999)}…` : rawSummary;
    bodyLines.push('');
    bodyLines.push('說明摘要：');
    bodyLines.push(truncated);
  }

  const cleanAtts = Array.isArray(attachmentNames)
    ? attachmentNames.map((n) => String(n || '').trim()).filter(Boolean)
    : [];
  if (cleanAtts.length > 0) {
    bodyLines.push('');
    bodyLines.push(`附件清單（共 ${cleanAtts.length} 項，詳見夾帶檔案或公文系統該文號附件）：`);
    cleanAtts.forEach((name, idx) => {
      bodyLines.push(`${idx + 1}. ${name}`);
    });
  }

  const body = bodyLines.join('\n');
  const toList = parseEmailList(toEmails);
  const ccList = parseEmailList(ccEmails);

  const queryParams = [];
  if (ccList.length > 0) {
    queryParams.push(`cc=${encodeURIComponent(ccList.join(','))}`);
  }
  queryParams.push(`subject=${encodeURIComponent(subject)}`);
  queryParams.push(`body=${encodeURIComponent(body)}`);

  const mailtoUrl = `mailto:${toList.join(',')}?${queryParams.join('&')}`;
  const gmail = buildGmailComposeUrl({ toList, ccList, subject, body });

  return {
    mailtoUrl,
    gmailUrl: gmail.gmailUrl,
    gmailBodyTruncated: gmail.truncated,
    subject,
    body,
    isUrgent,
    toList,
    ccList
  };
}
