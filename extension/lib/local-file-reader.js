/**
 * 純本機瀏覽器／Node 通用檔案文字解析模組（零外部依賴、不上傳伺服器）
 * 支援：.txt、.md、.html/.htm（另存網頁）、.docx（Word 文件，透過標準 DecompressionStream 解壓）
 */

/**
 * 從 ZIP Uint8Array 中找到指定檔案（如 word/document.xml）並解壓為 Uint8Array
 * @param {Uint8Array} bytes
 * @param {string} targetPath
 * @returns {Promise<Uint8Array | null>}
 */
export async function extractEntryFromZip(bytes, targetPath) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // 尋找 End of Central Directory (EOCD) signature: 0x06054b50
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) return null;

  const cdEntries = view.getUint16(eocdOffset + 10, true);
  let cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');

  for (let i = 0; i < cdEntries; i++) {
    if (cdOffset + 46 > bytes.length) break;
    if (view.getUint32(cdOffset, true) !== 0x02014b50) break;

    const compression = view.getUint16(cdOffset + 10, true);
    const compressedSize = view.getUint32(cdOffset + 20, true);
    const nameLen = view.getUint16(cdOffset + 28, true);
    const extraLen = view.getUint16(cdOffset + 30, true);
    const commentLen = view.getUint16(cdOffset + 32, true);
    const localHeaderOffset = view.getUint32(cdOffset + 42, true);

    const name = decoder.decode(bytes.subarray(cdOffset + 46, cdOffset + 46 + nameLen));
    cdOffset += 46 + nameLen + extraLen + commentLen;

    if (name !== targetPath) continue;

    // 讀取 Local File Header 取得資料實際起始點
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) return null;
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    if (compression === 0) {
      return rawSlice;
    }
    if (compression === 8) {
      if (typeof DecompressionStream !== 'function') {
        throw new Error('目前瀏覽器版本不支援內建解壓縮，請改用複製貼上文字');
      }
      const stream = new Blob([rawSlice]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      const buf = await new Response(stream).arrayBuffer();
      return new Uint8Array(buf);
    }
    throw new Error(`不支援的壓縮格式 (${compression})`);
  }

  return null;
}

/**
 * 將 Word document.xml 字串擷取為乾淨段落文字（相容瀏覽器與 Node.js）
 * @param {string} xmlString
 * @returns {string}
 */
export function extractTextFromDocxXml(xmlString = '') {
  const decodeXmlEntities = (s) =>
    s
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');

  // 逐段 <w:p> 抽取 <w:t> 與換行 <w:br/> / <w:tab/>
  const paragraphs = [];
  const pRegex = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let pm;
  while ((pm = pRegex.exec(xmlString)) !== null) {
    const pInner = pm[1];
    const tokenRegex = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:br\b[^>]*\/>|<w:tab\b[^>]*\/>/g;
    let line = '';
    let tm;
    while ((tm = tokenRegex.exec(pInner)) !== null) {
      if (tm[1] !== undefined) {
        line += decodeXmlEntities(tm[1]);
      } else if (tm[0].startsWith('<w:br')) {
        line += '\n';
      } else if (tm[0].startsWith('<w:tab')) {
        line += ' ';
      }
    }
    const cleaned = line.trim();
    if (cleaned) paragraphs.push(cleaned);
  }
  return paragraphs.join('\n');
}

/**
 * 從 .docx 二進位資料純本機萃取純文字
 * @param {ArrayBuffer | Uint8Array} input
 * @returns {Promise<string>}
 */
export async function extractTextFromDocxBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const xmlBytes = await extractEntryFromZip(bytes, 'word/document.xml');
  if (!xmlBytes) {
    throw new Error('找不到 Word 內文（word/document.xml），請確認檔案為標準 .docx 格式');
  }
  const xmlText = new TextDecoder('utf-8').decode(xmlBytes);
  return extractTextFromDocxXml(xmlText);
}

/**
 * 從另存的 .html / .htm 網頁文字抽出標題、主要文字與外部連結
 * @param {string} htmlString
 * @returns {{title: string, text: string, links: Array<{text: string, href: string}>}}
 */
export function extractTextFromHtmlString(htmlString = '') {
  if (typeof DOMParser === 'function') {
    const doc = new DOMParser().parseFromString(htmlString, 'text/html');
    const title = (doc.title || '').trim();
    doc
      .querySelectorAll('script, style, noscript, nav, footer, aside')
      .forEach((n) => n.remove());
    const links = [];
    const seen = new Set();
    doc.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute('href') || '';
      if (!/^https?:\/\//i.test(href) || seen.has(href)) return;
      seen.add(href);
      const t = (a.textContent || '').replace(/\s+/g, ' ').trim();
      if (t) links.push({ text: t, href });
    });
    const text = (doc.body?.innerText || doc.body?.textContent || '')
      .replace(/\r\n?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return { title, text, links: links.slice(0, 20) };
  }

  // Node.js fallback（無 DOMParser 時）
  const titleMatch = htmlString.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
  const stripped = htmlString
    .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/(?:p|div|tr|li|br|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title, text: stripped, links: [] };
}
