/**
 * 台灣公文與一般網頁純本機解析引擎
 * 設計原則：100% 本機運作、不外傳資料，支援公文系統常見格式與雜訊過濾。
 */

/**
 * 將全形數字與常見全形符號轉為半形，保留中文全形標點以便閱讀
 * @param {string} str
 * @returns {string}
 */
export function normalizeFullWidth(str = '') {
  return String(str)
    .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[Ａ-Ｚａ-ｚ]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/：/g, '：')
    .replace(/\u3000/g, ' ')
    .replace(/\r\n?/g, '\n');
}

/**
 * 判斷來源網址是否屬於常見公務／內網系統（這類網址通常對外無法開啟，不應直接貼到校網）
 * @param {string} url
 * @returns {boolean}
 */
export function isInternalOrGovDocUrl(url = '') {
  if (!url) return false;
  try {
    const { hostname, pathname } = new URL(url);
    const host = hostname.toLowerCase();
    const path = pathname.toLowerCase();
    if (
      /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|127\.0\.0\.1$|localhost$)/.test(host) ||
      /(?:^|\.)(?:edoc|e-doc|od|doc|official|eip|intra|intranet|paperless|sign)(?:\.|-|$)/.test(
        host
      ) ||
      /\/(?:edoc|e-doc|paperless|officialdoc)\b/.test(path)
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * 從文字與 DOM 連結陣列中彙整出有效外部網址
 * @param {string} text
 * @param {Array<{text: string, href: string}>} domLinks
 * @returns {Array<{text: string, href: string}>}
 */
export function extractLinks(text = '', domLinks = []) {
  const seen = new Set();
  const result = [];

  const addLink = (href, label = '') => {
    if (!href) return;
    const cleaned = href.replace(/[）)」。，、；;》>\]\s]+$/, '').trim();
    if (!/^https?:\/\//i.test(cleaned)) return;
    if (seen.has(cleaned)) return;
    seen.add(cleaned);
    result.push({
      href: cleaned,
      text: (label || cleaned).trim()
    });
  };

  for (const item of domLinks || []) {
    if (item?.href && !isInternalOrGovDocUrl(item.href)) {
      addLink(item.href, item.text);
    }
  }

  const urlRegex = /https?:\/\/[^\s<>"'「」『』（）()【】\u4e00-\u9fff]+/gi;
  let match;
  while ((match = urlRegex.exec(text)) !== null) {
    addLink(match[0], '');
  }

  return result;
}

/**
 * 判斷一段文字是否屬於台灣公文格式
 * @param {string} text
 * @returns {boolean}
 */
export function isOfficialDocument(text = '') {
  const normalized = normalizeFullWidth(text);
  let score = 0;

  if (/(?:^|\n)\s*主\s*旨\s*[：:]/m.test(normalized)) score += 3;
  if (/(?:^|\n)\s*說\s*明\s*[：:]/m.test(normalized)) score += 2;
  if (/發\s*文\s*日\s*期\s*[：:]/m.test(normalized)) score += 2;
  if (/發\s*文\s*字\s*號\s*[：:]/m.test(normalized)) score += 2;
  if (/受\s*文\s*者\s*[：:]/m.test(normalized)) score += 1;
  if (/(?:^|\n)\s*附\s*件\s*[：:]/m.test(normalized)) score += 1;
  if (/(?:^|\n)\s*正\s*本\s*[：:]/m.test(normalized)) score += 1;
  if (/檔\s*號\s*[：:]|保\s*存\s*年\s*限\s*[：:]/m.test(normalized)) score += 1;
  if (/(?:府教|臺教|嘉縣|教務|學務|總務|人事).*?字第\s*\d+.*?號/.test(normalized)) score += 2;

  return score >= 3;
}

/**
 * 精簡公文主旨，移除開頭與結尾常見公文套語，讓公佈欄標題更易讀
 * @param {string} subject
 * @returns {string}
 */
export function simplifySubject(subject = '') {
  const original = String(subject || '').replace(/\s+/g, ' ').trim();
  if (!original) return '';

  let s = original;

  // 移除開頭常見公文套語（可能多層，如「函轉有關檢送...」）
  const prefixPatterns = [
    /^(?:茲|謹|敬|惠)?(?:函轉|轉知|檢送|檢陳|檢附|奉轉|代轉)\s*/,
    /^有關\s*/,
    /^為辦理\s*/,
    /^本(?:府|局|處|署|部|校|縣|市)(?:辦理|訂於|預定)?\s*(?=「|『)/
  ];

  for (let i = 0; i < 3; i++) {
    let changed = false;
    for (const pattern of prefixPatterns) {
      const next = s.replace(pattern, '');
      if (next !== s) {
        s = next.trim();
        changed = true;
      }
    }
    if (!changed) break;
  }

  // 移除結尾常見公文套語
  const suffixPatterns = [
    /[，,、；;。\s]*(?:敬)?請\s*(?:貴(?:校|單位|機關|府))?\s*(?:查照|鑒核|察照|惠予|轉知|協助|配合|踴躍|派員|依限|辦理|公告|宣導).*$/,
    /[，,、；;。\s]*(?:詳)?如說明(?:[一二三四五六七八九十\d、，,及與]+)?[，,。\s]*$/,
    /[，,、；;。\s]*請查照[。.\s]*$/,
    /[，,、；;。\s]*(?:乙|一)案[，,。\s]*$/
  ];

  for (let i = 0; i < 3; i++) {
    let changed = false;
    for (const pattern of suffixPatterns) {
      const next = s.replace(pattern, '');
      if (next !== s && next.trim().length >= 6) {
        s = next.trim();
        changed = true;
      }
    }
    if (!changed) break;
  }

  s = s.replace(/[，,、；;。\s]+$/, '').trim();
  return s.length >= 4 ? s : original;
}

/**
 * 解析台灣標準公文結構
 * @param {string} rawText
 * @param {{url?: string, title?: string, links?: Array<{text: string, href: string}>}} pageMeta
 */
export function parseOfficialDocument(rawText, pageMeta = {}) {
  const text = normalizeFullWidth(rawText).trim();
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  // 1. 發文機關
  let agency = '';
  const agencyExplicit = text.match(/(?:發\s*文\s*機\s*關|來\s*文\s*機\s*關)\s*[：:]\s*([^\n]+)/);
  if (agencyExplicit) {
    agency = agencyExplicit[1].trim();
  } else {
    // 尋找如「嘉義縣政府 函」「教育部國民及學前教育署 書函」
    const docHeaderLine = lines.slice(0, 12).find((line) =>
      /^[\u4e00-\u9fff()（）]{3,30}\s+(?:函|書函|開會通知單|公告|令|簽)$/.test(line)
    );
    if (docHeaderLine) {
      agency = docHeaderLine.replace(/\s+(?:函|書函|開會通知單|公告|令|簽)$/, '').trim();
    }
  }

  // 2. 發文日期與字號
  const docDateMatch = text.match(/發\s*文\s*日\s*期\s*[：:]\s*([^\n]+)/);
  const docDate = docDateMatch ? docDateMatch[1].trim() : '';

  const docNumberMatch = text.match(/發\s*文\s*字\s*號\s*[：:]\s*([^\n]+)/);
  const docNumber = docNumberMatch ? docNumberMatch[1].trim() : '';

  // 3. 受文者
  const recipientMatch = text.match(/受\s*文\s*者\s*[：:]\s*([^\n]+)/);
  const recipient = recipientMatch ? recipientMatch[1].trim() : '';

  // 4. 附件（標頭）
  const attachmentHeaderMatch = text.match(/(?:^|\n)\s*附\s*件\s*[：:]\s*([^\n]+)/m);
  const attachmentText = attachmentHeaderMatch ? attachmentHeaderMatch[1].trim() : '';

  // 5. 承辦人／聯絡資訊（預設於公佈欄隱藏以保護個資）
  const contactLines = [];
  const contactRegex =
    /^(?:承\s*辦\s*人|聯\s*絡\s*人|電\s*話|聯\s*絡\s*電\s*話|傳\s*真|電\s*子\s*信\s*箱|地\s*址|機關地址)\s*[：:].+$/;
  for (const line of lines) {
    if (contactRegex.test(line)) {
      contactLines.push(line);
    }
  }

  // 6. 擷取「主旨」區塊
  let subject = '';
  const subjectMatch = text.match(
    /(?:^|\n)\s*主\s*旨\s*[：:]\s*([\s\S]*?)(?=\n\s*(?:說\s*明|辦\s*法|正\s*本|副\s*本|附\s*件|抄\s*本|會\s*議\s*事\s*由)\s*[：:]|$)/
  );
  if (subjectMatch) {
    subject = subjectMatch[1]
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .join('');
  }

  // 7. 擷取「說明」或「辦法」區塊
  let bodyRaw = '';
  const bodyMatch = text.match(
    /(?:^|\n)\s*(?:說\s*明|辦\s*法)\s*[：:]\s*([\s\S]*?)(?=\n\s*(?:正\s*本|副\s*本|抄\s*本|交\s*換\s*戳\s*記|裝\s*訂\s*線)\s*[：:]?|$)/
  );
  if (bodyMatch) {
    bodyRaw = bodyMatch[1].trim();
  }

  // 拆成結構化條列（一、二、三...）
  const bodyItems = splitOfficialBodyItems(bodyRaw);

  // 8. 偵測附件清單（結合附件標頭與內文檔名）
  const attachments = extractAttachments(attachmentText, bodyRaw);

  // 9. 連結
  const links = extractLinks(`${subject}\n${bodyRaw}`, pageMeta.links || []);

  // 若沒抓到主旨，退而求其次用網頁標題或第一行
  const fallbackTitle = (pageMeta.title || lines[0] || '公文公告').trim();
  const finalSubject = subject || fallbackTitle;

  return {
    sourceType: 'official_doc',
    sourceUrl: pageMeta.url || '',
    isInternalSource: isInternalOrGovDocUrl(pageMeta.url || ''),
    pageTitle: pageMeta.title || '',
    agency,
    docDate,
    docNumber,
    recipient,
    subject: finalSubject,
    simplifiedTitle: simplifySubject(finalSubject),
    bodyItems,
    bodyText: bodyItems.join('\n'),
    attachments,
    contactLines,
    links,
    rawText: text
  };
}

/**
 * 將公文「說明」區拆成乾淨的條列陣列，並自動合併斷行
 * @param {string} bodyRaw
 * @returns {string[]}
 */
export function splitOfficialBodyItems(bodyRaw = '') {
  if (!bodyRaw) return [];

  const rawLines = bodyRaw
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !/^(?:檔\s*號|保\s*存\s*年\s*限|裝\s*訂\s*線|第\s*\d+\s*頁)/.test(l));

  const items = [];
  let current = '';

  const itemStartRegex = /^(?:[一二三四五六七八九十]+、|\([一二三四五六七八九十]+\)|（[一二三四五六七八九十]+）|\d+[.、)）])/;

  for (const line of rawLines) {
    if (itemStartRegex.test(line)) {
      if (current) items.push(current.trim());
      current = line;
    } else if (!current) {
      current = line;
    } else {
      // 如果前一行像完整句末且新行不是延續，可加空白；中文公文斷行通常直接銜接
      const needsSpace = /[A-Za-z0-9]$/.test(current) && /^[A-Za-z0-9]/.test(line);
      current += (needsSpace ? ' ' : '') + line;
    }
  }
  if (current) items.push(current.trim());

  return items;
}

/**
 * 抽取附件說明與常見檔案名稱
 * @param {string} attachmentHeader
 * @param {string} bodyText
 * @returns {string[]}
 */
export function extractAttachments(attachmentHeader = '', bodyText = '') {
  const list = [];
  const seen = new Set();

  const pushUnique = (val) => {
    const clean = val.trim().replace(/^[、，,;；\s]+|[、，,;；。\s]+$/g, '');
    if (!clean || /^如(?:主旨|說明|文|附件)$/.test(clean)) return;
    if (seen.has(clean)) return;
    seen.add(clean);
    list.push(clean);
  };

  if (attachmentHeader) {
    // 常見以頓號、分號或換行分隔附件
    const parts = attachmentHeader.split(/[、；;\n]+/);
    for (const part of parts) {
      pushUnique(part);
    }
  }

  // 內文提及的檔案名稱
  const fileRegex = /[\u4e00-\u9fffA-Za-z0-9_\-()（）]+\.(?:pdf|docx?|xlsx?|pptx?|odt|ods|odp|zip|rar|jpg|jpeg|png)/gi;
  let m;
  while ((m = fileRegex.exec(`${attachmentHeader}\n${bodyText}`)) !== null) {
    pushUnique(m[0]);
  }

  return list;
}

/**
 * 解析一般外部網頁內容（非公文格式）
 * @param {string} rawText
 * @param {{url?: string, title?: string, links?: Array<{text: string, href: string}>}} pageMeta
 */
export function parseWebPage(rawText, pageMeta = {}) {
  const text = normalizeFullWidth(rawText).trim();
  const paragraphs = text
    .split(/\n{2,}/)
    .map((block) =>
      block
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean)
        .join(' ')
    )
    .filter((p) => p.length >= 4);

  // 如果沒有雙換行，以單行拆段
  const bodyItems =
    paragraphs.length > 0
      ? paragraphs
      : text
          .split('\n')
          .map((l) => l.trim())
          .filter((l) => l.length >= 2);

  // 清除網頁標題常見的網站尾碼（如「標題 - 嘉義縣教育資訊網」）
  const rawTitle = (pageMeta.title || bodyItems[0] || '網頁公告').trim();
  const cleanedTitle = rawTitle.replace(/\s*[-–—|｜]\s*[^-–—|｜]{2,30}$/, '').trim() || rawTitle;

  const links = extractLinks(text, pageMeta.links || []);
  const attachments = extractAttachments('', text);

  return {
    sourceType: 'webpage',
    sourceUrl: pageMeta.url || '',
    isInternalSource: isInternalOrGovDocUrl(pageMeta.url || ''),
    pageTitle: rawTitle,
    agency: '',
    docDate: '',
    docNumber: '',
    recipient: '',
    subject: cleanedTitle,
    simplifiedTitle: cleanedTitle,
    bodyItems: bodyItems.slice(0, 30),
    bodyText: bodyItems.slice(0, 30).join('\n'),
    attachments,
    contactLines: [],
    links,
    rawText: text
  };
}

/**
 * 統一解析入口：自動偵測公文或一般網頁，亦可指定 forceMode
 * @param {string} rawText
 * @param {{url?: string, title?: string, links?: Array<{text: string, href: string}>}} pageMeta
 * @param {'auto' | 'official_doc' | 'webpage'} forceMode
 */
export function parseInput(rawText, pageMeta = {}, forceMode = 'auto') {
  const mode =
    forceMode === 'auto'
      ? isOfficialDocument(rawText)
        ? 'official_doc'
        : 'webpage'
      : forceMode;

  if (mode === 'official_doc') {
    return parseOfficialDocument(rawText, pageMeta);
  }
  return parseWebPage(rawText, pageMeta);
}
