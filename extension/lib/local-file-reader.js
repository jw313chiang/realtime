/**
 * 純本機瀏覽器／Node 通用檔案文字解析與公文橋接模組（零外部依賴、不上傳伺服器）
 * 支援：
 *  - .txt、.md、.html/.htm（另存網頁）
 *  - .docx（Word 文件，透過標準 DecompressionStream 解壓）
 *  - .odt（OpenDocument 公文附件，透過標準 DecompressionStream 解壓 content.xml）
 *  - .di / .xml（台灣電子公文交換檔 Big5 / UTF-8 XML 結構）
 *  - .pdf（本文pdf／一般文字型 PDF，支援 FlateDecode 串流解壓與 UTF-16BE / Big5 / ASCII 文字萃取）
 *  - Future 文書處理系統／一般網頁「免安裝頁內小幫手／書籤／主控台橋接腳本」產生器
 */

/**
 * 從 ZIP Uint8Array 中找到指定檔案（如 word/document.xml 或 content.xml）並解壓為 Uint8Array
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

function decodeXmlEntities(s = '') {
  return String(s)
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * 自動偵測 UTF-8 或 Big5（台灣公文 .di / 舊網頁常見編碼）解碼二進位文字
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function decodeTextBytesSmart(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (u8.length >= 2 && u8[0] === 0xfe && u8[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(u8.subarray(2));
  }
  if (u8.length >= 2 && u8[0] === 0xff && u8[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(u8.subarray(2));
  }

  const utf8Sample = new TextDecoder('utf-8', { fatal: false }).decode(u8);
  const declaresBig5 = /encoding\s*=\s*["']?(?:big5|ms950|cp950)/i.test(utf8Sample.slice(0, 400));
  const hasReplacement = (utf8Sample.match(/\uFFFD/g) || []).length >= 2;

  if (declaresBig5 || hasReplacement) {
    try {
      return new TextDecoder('big5').decode(u8);
    } catch {
      // 若環境無 big5 decoder 則退回 utf-8
    }
  }
  return utf8Sample;
}

/**
 * 將 Word document.xml 字串擷取為乾淨段落文字（相容瀏覽器與 Node.js）
 * @param {string} xmlString
 * @returns {string}
 */
export function extractTextFromDocxXml(xmlString = '') {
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
 * 將 OpenDocument (.odt) content.xml 萃取為乾淨段落文字（台灣公務機關標準附件格式）
 * @param {string} xmlString
 * @returns {string}
 */
export function extractTextFromOdtXml(xmlString = '') {
  const normalized = String(xmlString)
    .replace(/<text:line-break\b[^>]*\/>/gi, '\n')
    .replace(/<text:tab\b[^>]*\/>/gi, ' ')
    .replace(/<text:s\b[^>]*\/>/gi, ' ');

  const blocks = [];
  const blockRegex = /<text:(?:p|h)\b[^>]*>([\s\S]*?)<\/text:(?:p|h)>/gi;
  let bm;
  while ((bm = blockRegex.exec(normalized)) !== null) {
    const inner = decodeXmlEntities(bm[1].replace(/<[^>]+>/g, ''))
      .replace(/[ \t]+/g, ' ')
      .trim();
    if (inner) blocks.push(inner);
  }
  if (blocks.length > 0) return blocks.join('\n');
  return decodeXmlEntities(normalized.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/**
 * 從 .odt 二進位資料純本機萃取純文字
 * @param {ArrayBuffer | Uint8Array} input
 * @returns {Promise<string>}
 */
export async function extractTextFromOdtBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const xmlBytes = await extractEntryFromZip(bytes, 'content.xml');
  if (!xmlBytes) {
    throw new Error('找不到 ODT 內文（content.xml），請確認檔案為標準 .odt 格式');
  }
  const xmlText = new TextDecoder('utf-8').decode(xmlBytes);
  return extractTextFromOdtXml(xmlText);
}

/**
 * 解析台灣電子公文交換檔（.di / 公文 XML，支援 UTF-8 與 Big5）為標準公文格式文字
 * @param {string} xmlString
 * @returns {string}
 */
export function extractTextFromDiXml(xmlString = '') {
  const src = String(xmlString);
  const pickTag = (tagPattern) => {
    const re = new RegExp(`<(${tagPattern})(?:\\s[^>]*)?>([\\s\\S]*?)<\\/\\1>`, 'i');
    const m = src.match(re);
    if (!m) return '';
    return decodeXmlEntities(m[2].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
  };

  const agency = pickTag('全銜|機關全銜|發文機關');
  const docType = pickTag('文別') || '函';
  const receiver = pickTag('受文者');
  const issueDate = pickTag('中華民國年月日|發文日期');
  const docNo = pickTag('字號|發文字號');
  const attachments = pickTag('附件說明|附件');
  const subject = pickTag('主旨|案由');

  // 段落 / 條列說明（優先從 <說明> 或 <辦法> 區塊內抽取，避免重複抓到主旨或附件的 <文字>）
  const bodyBlockMatch = src.match(/<(說明|辦法)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/i);
  const bodyScope = bodyBlockMatch ? bodyBlockMatch[2] : '';
  const paragraphs = [];
  if (bodyScope) {
    const itemRe = /<(條列|段落|項次內容|文字)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/gi;
    let pm;
    while ((pm = itemRe.exec(bodyScope)) !== null) {
      // 若為外層 <條列> 內含 <文字>，直接去標籤即可拿到整條說明
      const clean = decodeXmlEntities(
        pm[2].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, '')
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (clean && !paragraphs.includes(clean)) paragraphs.push(clean);
    }
    if (paragraphs.length === 0) {
      const plainBody = decodeXmlEntities(bodyScope.replace(/<[^>]+>/g, '\n'))
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      paragraphs.push(...plainBody);
    }
  }

  if (subject || paragraphs.length > 0) {
    const out = [];
    if (agency) out.push(`${agency} ${docType}`.trim());
    if (receiver) out.push(`受文者：${receiver}`);
    if (issueDate) out.push(`發文日期：${issueDate}`);
    if (docNo) out.push(`發文字號：${docNo}`);
    if (attachments) out.push(`附件：${attachments}`);
    if (subject) out.push(`\n主旨：${subject}`);
    if (paragraphs.length > 0) {
      out.push('\n說明：');
      out.push(...paragraphs);
    }
    return out.join('\n').trim();
  }

  // 一般 XML fallback
  return decodeXmlEntities(
    src
      .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
      .replace(/<\/[a-zA-Z0-9_:\u4e00-\u9fff-]+>/g, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * 解析 PDF 字串 token（支援括號字串 `(...)` 含八進位跳脫與 UTF-16BE BOM、以及十六進位 `<FEFF...>` / ToUnicode CMap）
 */
function decodePdfLiteralBytes(rawStr) {
  const bytes = [];
  for (let i = 0; i < rawStr.length; i++) {
    const ch = rawStr[i];
    if (ch !== '\\') {
      bytes.push(rawStr.charCodeAt(i) & 0xff);
      continue;
    }
    const next = rawStr[++i];
    if (next === undefined) break;
    if (next === 'n') bytes.push(10);
    else if (next === 'r') bytes.push(13);
    else if (next === 't') bytes.push(9);
    else if (next === 'b') bytes.push(8);
    else if (next === 'f') bytes.push(12);
    else if (next === '(' || next === ')' || next === '\\') bytes.push(next.charCodeAt(0));
    else if (next >= '0' && next <= '7') {
      let oct = next;
      if (rawStr[i + 1] >= '0' && rawStr[i + 1] <= '7') oct += rawStr[++i];
      if (rawStr[i + 1] >= '0' && rawStr[i + 1] <= '7') oct += rawStr[++i];
      bytes.push(parseInt(oct, 8) & 0xff);
    } else if (next !== '\n' && next !== '\r') {
      bytes.push(next.charCodeAt(0) & 0xff);
    }
  }
  return new Uint8Array(bytes);
}

function decodeHexToBytes(hexStr) {
  const clean = hexStr.replace(/\s+/g, '');
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const out = new Uint8Array(padded.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(padded.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function parseToUnicodeCMap(streamStr, cmap) {
  // beginbfchar ... endbfchar: <0001> <4E2D>
  const bfCharRe = /beginbfchar([\s\S]*?)endbfchar/g;
  let m;
  while ((m = bfCharRe.exec(streamStr)) !== null) {
    const pairRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    let pm;
    while ((pm = pairRe.exec(m[1])) !== null) {
      const code = parseInt(pm[1], 16);
      const targetBytes = decodeHexToBytes(pm[2]);
      const targetStr = new TextDecoder('utf-16be').decode(targetBytes);
      if (targetStr) cmap.set(code, { len: pm[1].length / 2, str: targetStr });
    }
  }

  // beginbfrange ... endbfrange: <0001> <0005> <4E00>
  const bfRangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = bfRangeRe.exec(streamStr)) !== null) {
    const rangeRe = /<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g;
    let rm;
    while ((rm = rangeRe.exec(m[1])) !== null) {
      const start = parseInt(rm[1], 16);
      const end = parseInt(rm[2], 16);
      const baseBytes = decodeHexToBytes(rm[3]);
      if (baseBytes.length < 2 || end - start > 2048) continue;
      const baseCp = (baseBytes[0] << 8) | baseBytes[1];
      const byteLen = rm[1].length / 2;
      for (let c = start; c <= end; c++) {
        cmap.set(c, { len: byteLen, str: String.fromCharCode(baseCp + (c - start)) });
      }
    }
  }
}

function decodePdfBytesToken(u8, cmap) {
  if (u8.length >= 2 && u8[0] === 0xfe && u8[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(u8.subarray(2));
  }
  if (cmap && cmap.size > 0) {
    // 優先嘗試 2-byte glyph ID 對應（CJK CIDFont 標準格式）
    if (u8.length >= 2 && u8.length % 2 === 0) {
      let mapped = '';
      let hits = 0;
      for (let i = 0; i < u8.length; i += 2) {
        const gid = (u8[i] << 8) | u8[i + 1];
        const hit = cmap.get(gid);
        if (hit) {
          mapped += hit.str;
          hits++;
        }
      }
      if (hits > 0 && hits >= u8.length / 4) return mapped;
    }
    // 1-byte fallback
    let mapped1 = '';
    let hits1 = 0;
    for (let i = 0; i < u8.length; i++) {
      const hit = cmap.get(u8[i]);
      if (hit) {
        mapped1 += hit.str;
        hits1++;
      }
    }
    if (hits1 > 0 && hits1 >= u8.length / 2) return mapped1;
  }
  return decodeTextBytesSmart(u8);
}

async function inflatePdfStream(rawSlice) {
  if (typeof DecompressionStream !== 'function') return null;
  for (const fmt of ['deflate', 'deflate-raw']) {
    try {
      const stream = new Blob([rawSlice]).stream().pipeThrough(new DecompressionStream(fmt));
      const buf = await new Response(stream).arrayBuffer();
      return new Uint8Array(buf);
    } catch {
      // 嘗試下一種 deflate 封裝
    }
  }
  return null;
}

/**
 * 純本機從文字型 PDF（例如公文系統下載的「本文pdf」或實施計畫 PDF）萃取文字（零外部 CDN）
 * 若為純影像掃描檔無法抽出文字，會回傳明確提示引導。
 * @param {ArrayBuffer | Uint8Array} input
 * @returns {Promise<string>}
 */
export async function extractTextFromPdfBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const latin1 = new TextDecoder('latin1').decode(bytes);
  if (!latin1.startsWith('%PDF-')) {
    throw new Error('此檔案不是有效的 PDF 格式');
  }

  // 1. 找出所有 PDF stream 並解壓 FlateDecode
  const decodedStreams = [];
  const streamHeaderRe = /<<([\s\S]*?)>>\s*stream(?:\r\n|\n)/g;
  let sm;
  while ((sm = streamHeaderRe.exec(latin1)) !== null) {
    const dict = sm[1];
    const dataStart = sm.index + sm[0].length;
    const endIdx = latin1.indexOf('endstream', dataStart);
    if (endIdx === -1) break;
    let dataEnd = endIdx;
    if (latin1[dataEnd - 1] === '\n') dataEnd--;
    if (latin1[dataEnd - 1] === '\r') dataEnd--;
    const slice = bytes.subarray(dataStart, dataEnd);

    if (/\/FlateDecode\b/.test(dict)) {
      const inflated = await inflatePdfStream(slice);
      if (inflated) {
        decodedStreams.push(new TextDecoder('latin1').decode(inflated));
      }
    } else if (!/\/(?:DCTDecode|JPXDecode|JBIG2Decode|CCITTFaxDecode)\b/.test(dict)) {
      decodedStreams.push(new TextDecoder('latin1').decode(slice));
    }
  }

  // 2. 先收集所有 ToUnicode CMap 字型對照表
  const cmap = new Map();
  for (const s of decodedStreams) {
    if (s.includes('beginbfchar') || s.includes('beginbfrange')) {
      parseToUnicodeCMap(s, cmap);
    }
  }

  // 3. 解析 BT ... ET 文字區塊內的 Tj / TJ / ' / " 運算子
  const lines = [];
  for (const s of decodedStreams) {
    if (!s.includes('BT') || s.includes('beginbfchar') || s.includes('beginbfrange')) continue;
    const btRe = /\bBT\b([\s\S]*?)\bET\b/g;
    let bm;
    while ((bm = btRe.exec(s)) !== null) {
      const block = bm[1];
      let currentLine = '';
      const tokenRe =
        /\[((?:[^[\]]|\([^)]*\))*)\]\s*TJ|\(((?:\\.|[^\\()])*)\)\s*(?:Tj|')|<([0-9a-fA-F\s]+)>\s*Tj|\b(T\*|TD|Td)\b/g;
      let tm;
      while ((tm = tokenRe.exec(block)) !== null) {
        if (tm[1] !== undefined) {
          const arrInner = tm[1];
          const subRe = /\(((?:\\.|[^\\()])*)\)|<([0-9a-fA-F\s]+)>/g;
          let sub;
          while ((sub = subRe.exec(arrInner)) !== null) {
            const rawBytes =
              sub[1] !== undefined ? decodePdfLiteralBytes(sub[1]) : decodeHexToBytes(sub[2]);
            currentLine += decodePdfBytesToken(rawBytes, cmap);
          }
        } else if (tm[2] !== undefined) {
          currentLine += decodePdfBytesToken(decodePdfLiteralBytes(tm[2]), cmap);
        } else if (tm[3] !== undefined) {
          currentLine += decodePdfBytesToken(decodeHexToBytes(tm[3]), cmap);
        } else if (tm[4] !== undefined && currentLine.trim()) {
          lines.push(currentLine.trim());
          currentLine = '';
        }
      }
      if (currentLine.trim()) lines.push(currentLine.trim());
    }
  }

  const out = lines
    .join('\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  if (out.length < 8) {
    throw new Error(
      '此 PDF 可能為純影像掃描檔或特殊字型編碼，無法直接抽出文字；請在 PDF 檢視器選取文字複製貼上。'
    );
  }
  return out;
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

/**
 * 產生「公文系統（Future 文書處理／多層 iframe）免安裝頁內擷取與附件下載小幫手」單行腳本
 * - 可做成瀏覽器書籤（`javascript:...`）
 * - 或在沒有工具列的公文彈出視窗按 `F12`（Console）貼上執行
 *
 * 執行後會在公文視窗右上角顯示迷你面板：
 *  1. 自動穿透同網域所有 `iframe`（例如 `#MainContent_EDOC_Area` `Editor_LIB_Viewer_di.aspx`）抓出完整公文內文
 *  2. 自動偵測右側「文稿總管」`RadTreeView_Manage` 的 `附件1`、`參考附件`、`本文pdf` 與頁面下載連結
 *  3. 提供「📋 一鍵複製公文全文」（若為 `https://` 部署版更可「🚀 一鍵送回免安裝小幫手」自動跳轉解析）
 *  4. 提供「📥 批次點擊下載公文附件」，直接在公文視窗內觸發原生點擊下載！
 *
 * @param {string} [targetAppUrl=''] 若免安裝版部署於 http(s) 網址，傳入網址即可直接帶回；若為 file:// 本機離線開啟則留空改走剪貼簿
 * @returns {string}
 */
export function buildEdocBridgeScript(targetAppUrl = '') {
  const safeUrl = /^https?:\/\//i.test(targetAppUrl) ? targetAppUrl.split('#')[0] : '';
  // 保持純原生 ES6、單行無註解，以便同時放入 javascript: 書籤與 F12 Console
  return `(function(){` +
    `var old=document.getElementById('nsps-edoc-bridge');if(old)old.remove();` +
    `var docs=[document];` +
    `function collectFrames(win){try{var fs=win.document.querySelectorAll('iframe,frame');for(var i=0;i<fs.length;i++){try{if(fs[i].contentWindow&&fs[i].contentWindow.document){docs.push(fs[i].contentWindow.document);collectFrames(fs[i].contentWindow);}}catch(e){}}}catch(e){}}` +
    `collectFrames(window);` +
    `var bestText='';` +
    `var sel=window.getSelection?window.getSelection().toString().trim():'';` +
    `for(var d=0;d<docs.length;d++){` +
      `try{var ds=docs[d].getSelection?docs[d].getSelection().toString().trim():'';if(ds.length>sel.length)sel=ds;}catch(e){}` +
      `var bt=(docs[d].body&&(docs[d].body.innerText||docs[d].body.textContent)||'').trim();` +
      `if(/主\\s*旨\\s*[：:]/.test(bt)&&(/說\\s*明\\s*[：:]/.test(bt)||/發\\s*文\\s*字\\s*號/.test(bt))){if(bt.length>bestText.length)bestText=bt;}` +
    `}` +
    `if(sel.length>=20)bestText=sel;` +
    `if(!bestText){for(var j=0;j<docs.length;j++){var t2=(docs[j].body&&docs[j].body.innerText||'').trim();if(t2.length>bestText.length)bestText=t2;}}` +
    `var atts=[];var seen=[];` +
    `for(var k=0;k<docs.length;k++){` +
      `var doc=docs[k];` +
      `var rts=doc.querySelectorAll('[id*="RadTreeView_Manage"] .rtIn,[id*="ucDoc_Manage"] .RadTreeView .rtIn,.RadTreeView .rtIn');` +
      `for(var r=0;r<rts.length;r++){` +
        `var el=rts[r].querySelector('.rtText')||rts[r];` +
        `var img=rts[r].querySelector('img.rtImg');` +
        `var lb=(el.innerText||el.textContent||'').replace(/\\s+/g,' ').trim();` +
        `var src=img?img.getAttribute('src')||'':'';` +
        `if(!lb||/^(?:公文文號|來文[：:]|簽核紀錄|文稿總管|主辦公文|單位批核)/.test(lb))continue;` +
        `var isPdf=/^本文\\s*pdf$/i.test(lb)||/Doc_Pdf|MainDoc/i.test(src);` +
        `var isAtt=/AttFile|RefAtt|Attach/i.test(src)||/^(?:參考)?附\\s*件\\s*\\d*/.test(lb)||/\\.(?:pdf|docx?|xlsx?|pptx?|odt|ods|zip|rar|di)$/i.test(lb);` +
        `if((isAtt||isPdf)&&seen.indexOf(lb)<0){seen.push(lb);atts.push({label:lb,node:el,checked:!isPdf});}` +
      `}` +
      `var as=doc.querySelectorAll('a[href],a[download]');` +
      `for(var a=0;a<as.length;a++){` +
        `var h=as[a].href||'';var al=(as[a].innerText||as[a].getAttribute('download')||'').replace(/\\s+/g,' ').trim();` +
        `if(!al||/操作手冊|說明手冊|跨平台元件|憑證元件/.test(al+h))continue;` +
        `if(/\\.(?:pdf|docx?|xlsx?|pptx?|odt|ods|zip|rar|7z|csv|di)(?:$|[?#])/i.test(h)||as[a].hasAttribute('download')){` +
          `if(seen.indexOf(al)<0){seen.push(al);atts.push({label:al,node:as[a],checked:true});}` +
        `}` +
      `}` +
    `}` +
    `var box=document.createElement('div');box.id='nsps-edoc-bridge';` +
    `box.style.cssText='position:fixed;top:12px;right:12px;z-index:2147483647;width:330px;max-width:92vw;background:#fff;color:#0f172a;border:2px solid #1d5fd1;border-radius:12px;box-shadow:0 12px 32px rgba(15,23,42,.28);font-family:sans-serif;font-size:13px;line-height:1.5;overflow:hidden;';` +
    `var appUrl=${JSON.stringify(safeUrl)};` +
    `var html='<div style="background:#1d5fd1;color:#fff;padding:8px 12px;font-weight:700;display:flex;justify-content:space-between;align-items:center;"><span>📢 南新公文免安裝擷取器</span><button id="nsps-b-close" style="background:none;border:none;color:#fff;font-size:15px;cursor:pointer;">✕</button></div>';` +
    `html+='<div style="padding:10px 12px;">';` +
    `html+='<div style="font-size:12px;color:#0f8a5f;font-weight:700;margin-bottom:8px;">✓ 已穿透 '+docs.length+' 個框架（擷取 '+bestText.length+' 字，偵測 '+atts.length+' 個檔案）</div>';` +
    `html+='<button id="nsps-b-copy" style="width:100%;padding:8px 10px;border:none;border-radius:8px;background:#0f8a5f;color:#fff;font-weight:700;cursor:pointer;margin-bottom:6px;">'+(appUrl?'🚀 複製並直接送回南新小幫手':'📋 一鍵複製公文內文（再回小幫手貼上）')+'</button>';` +
    `if(atts.length>0){` +
      `html+='<div style="border-top:1px solid #dce5f0;margin-top:6px;padding-top:6px;"><div style="font-weight:700;font-size:12px;margin-bottom:4px;">📎 公文附件（點選直接下載）：</div><div id="nsps-b-list" style="max-height:150px;overflow:auto;"></div>';` +
      `html+='<button id="nsps-b-dlall" style="width:100%;margin-top:6px;padding:7px 10px;border:none;border-radius:8px;background:#1d5fd1;color:#fff;font-weight:700;cursor:pointer;">📥 批次下載已勾選附件</button></div>';` +
    `}else{html+='<div style="font-size:11.5px;color:#64748b;margin-top:4px;">未偵測到文稿總管附件（若右側文稿總管未展開，請先點開再執行一次）。</div>';}` +
    `html+='</div>';box.innerHTML=html;document.body.appendChild(box);` +
    `document.getElementById('nsps-b-close').onclick=function(){box.remove();};` +
    `function fireClick(n){try{n.scrollIntoView({block:'nearest'});['mouseover','mousedown','mouseup'].forEach(function(t){n.dispatchEvent(new MouseEvent(t,{bubbles:true,cancelable:true,view:n.ownerDocument.defaultView}));});if(typeof n.click==='function')n.click();}catch(e){}}` +
    `var listEl=document.getElementById('nsps-b-list');` +
    `if(listEl){atts.forEach(function(a,idx){` +
      `var row=document.createElement('div');row.style.cssText='display:flex;align-items:center;justify-content:space-between;padding:3px 0;gap:6px;font-size:12px;';` +
      `row.innerHTML='<label style="display:flex;align-items:center;gap:5px;cursor:pointer;"><input type="checkbox" data-i="'+idx+'" '+(a.checked?'checked':'')+'/><span>'+a.label.replace(/</g,'&lt;')+'</span></label><button data-dl="'+idx+'" style="border:1px solid #cbd5e1;background:#f8fafc;border-radius:5px;padding:2px 7px;font-size:11px;cursor:pointer;">下載</button>';` +
      `listEl.appendChild(row);` +
    `});` +
    `listEl.querySelectorAll('input[type=checkbox]').forEach(function(c){c.onchange=function(){atts[Number(c.getAttribute('data-i'))].checked=c.checked;};});` +
    `listEl.querySelectorAll('button[data-dl]').forEach(function(b){b.onclick=function(){var item=atts[Number(b.getAttribute('data-dl'))];fireClick(item.node);b.textContent='✓ 已觸發';};});` +
    `document.getElementById('nsps-b-dlall').onclick=function(){var selAtt=atts.filter(function(x){return x.checked;});selAtt.forEach(function(item,i){setTimeout(function(){fireClick(item.node);},i*850);});this.textContent='✓ 已依序觸發 '+selAtt.length+' 個檔案下載';};}` +
    `document.getElementById('nsps-b-copy').onclick=function(){` +
      `var btn=this;` +
      `function done(){btn.textContent='✓ 已複製公文全文！請切回小幫手貼上';if(appUrl){var p=JSON.stringify({t:bestText.slice(0,12000),u:location.href,h:document.title});var b64=btoa(unescape(encodeURIComponent(p)));window.open(appUrl+'#nsps='+encodeURIComponent(b64),'_blank');}}` +
      `if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(bestText).then(done).catch(function(){fallbackCopy();done();});}else{fallbackCopy();done();}` +
      `function fallbackCopy(){var ta=document.createElement('textarea');ta.value=bestText;ta.style.position='fixed';ta.style.opacity='0';document.body.appendChild(ta);ta.select();document.execCommand('copy');ta.remove();}` +
    `};` +
  `})();`;
}
