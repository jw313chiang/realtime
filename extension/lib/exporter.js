/**
 * 擷取內文一鍵匯出成檔工具（.txt 純文字檔 / .doc Word 標楷體排版檔）
 * 100% 本機離線產生、零外部依賴。
 */

import { escapeHtml } from './formatter.js';

/**
 * 產生跨平台安全檔名（自動過濾 Windows/macOS 禁用字元並加上日期前綴）
 * @param {string} title
 * @param {string} ext 不含點的副檔名，如 'txt' | 'doc'
 * @param {Date} [now]
 * @returns {string}
 */
export function buildSafeExportFilename(title = '', ext = 'txt', now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const cleanTitle = String(title || '')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, ' ')
    .replace(/\s+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 36);
  const safeExt = String(ext || 'txt').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'txt';
  return `${y}${m}${d}_${cleanTitle || '擷取內容'}.${safeExt}`;
}

/**
 * 產生含 UTF-8 BOM 的純文字檔內容（確保 Windows 記事本開啟絕不亂碼）
 * @param {{ title?: string, plainText?: string }} payload
 * @returns {string}
 */
export function buildPlainTextExport({ title = '', plainText = '' } = {}) {
  const cleanTitle = String(title || '').trim();
  const cleanBody = String(plainText || '').replace(/\r\n/g, '\n').trim();
  const parts = [];
  if (cleanTitle) {
    parts.push(cleanTitle);
    parts.push('='.repeat(Math.min(40, Math.max(12, cleanTitle.length * 2))));
  }
  if (cleanBody) {
    parts.push(cleanBody);
  }
  return `\uFEFF${parts.join('\r\n\r\n')}\r\n`;
}

/**
 * 產生可直接以 Microsoft Word / LibreOffice Writer 開啟的標楷體排版 .doc 檔案
 * @param {{ title?: string, html?: string, plainText?: string }} payload
 * @returns {string}
 */
export function buildWordDocExport({ title = '', html = '', plainText = '' } = {}) {
  const cleanTitle = String(title || '').trim();
  const bodyHtml =
    String(html || '').trim() ||
    String(plainText || '')
      .split(/\n{2,}/)
      .filter((p) => p.trim())
      .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
      .join('\n');

  return `\uFEFF<!DOCTYPE html>
<html xmlns:o="urn:schemas-microsoft-com:office:office"
      xmlns:w="urn:schemas-microsoft-com:office:word"
      xmlns="http://www.w3.org/TR/REC-html40"
      lang="zh-TW">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(cleanTitle || '校務快轉匯出文件')}</title>
  <style>
    @page { size: A4; margin: 2.2cm; }
    body {
      font-family: "DFKai-SB", "BiauKai", "標楷體", "Noto Serif TC", serif;
      font-size: 14pt;
      line-height: 1.7;
      color: #111111;
    }
    h1 {
      font-size: 18pt;
      line-height: 1.4;
      margin: 0 0 14pt;
      padding-bottom: 6pt;
      border-bottom: 1.5pt solid #333333;
    }
    p { margin: 0 0 9pt; }
    ul, ol { margin: 4pt 0 10pt 22pt; }
    li { margin-bottom: 4pt; }
  </style>
</head>
<body>
  ${cleanTitle ? `<h1>${escapeHtml(cleanTitle)}</h1>` : ''}
  ${bodyHtml}
</body>
</html>`;
}
