/**
 * 最高決策者與各級單位批示（統整意見＋簽核紀錄）純本機快取與解析模組（零連網、零外部 CDN）
 *
 * 用途：
 *   1. 在嘉義縣公文檢視／編輯頁（edmscloud.cyhg.gov.tw/DocEditorHome）唯讀擷取：
 *      - 文號
 *      - 最高決策者批示（統整意見／決行意見，或簽核紀錄最末關決行批示）
 *      - 各級（單位）批示意見清單
 *   2. 存入瀏覽器本機 chrome.storage.local（自動過期清理，最多 200 筆）。
 *   3. 在嘉義縣決行公文清單頁（odiscloud.cyhg.gov.tw/USER/USER_LIST_WORK_Commit.aspx）
 *      與「批次歸檔核對」視窗的「結案方式／決行」欄顯示各級單位與最高決策者批示，
 *      並支援「只勾如擬」嚴格整句比對。
 */

export const STORAGE_KEY_DECISION_OPINIONS = 'nspsDecisionOpinionCache';
const MAX_CACHE_ENTRIES = 200;
const MAX_CACHE_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * 正規化公文文號（僅保留 6～14 碼數字識別）
 */
export function normalizeDocNo(raw) {
  const s = String(raw || '').trim();
  const m = s.match(/(\d{6,14})/);
  return m ? m[1] : '';
}

/**
 * 正規化批示文字（精簡空白並限制長度）
 */
export function normalizeOpinionText(raw) {
  let s = String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  // 剝除開頭重複出現的「統整意見：」「決行意見：」「簽核意見：」「批示：」「意見：」標籤前綴
  s = s.replace(/^(?:(?:統整意見|決行意見|最高決行意見|簽核意見|核章意見|批示|意見)\s*[：:]\s*)+/g, '').trim();
  s = s.replace(/^[：:]+\s*/, '').trim();
  if (!s || /^[-—_./:：]+$/.test(s)) return '';
  if (s.length > 60) s = `${s.slice(0, 60)}…`;
  return s;
}

const LABEL_NOISE_RE = /^(?:統整意見|決行意見|最高決行意見|簽核意見|批示|意見|簽核紀錄|批核紀錄|文稿總管|核章意見|決行|存查|待辦|已決行|尚未|無|未填)[：:\s]*$/;
// 嘉義縣統整意見區的「簽辦人標題行」，例如：2.嘉義縣太保市南新國民小學會計室會計主任 OOO：115/12/23 17:02
const SIGNER_HEADER_LINE_RE = /^\d+\.\s*[^\r\n]{2,60}[：:]\s*\d{2,3}\/\d{1,2}\/\d{1,2}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?$/;

/**
 * 判斷是否為純簽辦人標題行（含編號＋機關職稱姓名＋日期時間），不應當成批示意見內容顯示
 */
export function isSignerHeaderLine(text) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return false;
  return SIGNER_HEADER_LINE_RE.test(s);
}

/**
 * 正規化各級簽辦身分與批示清單（嚴格排除「統整意見：」與純簽辦人標題行雜訊並去重）
 * @param {Array<{ unit?: string, opinion?: string }>} rawList
 * @returns {Array<{ unit: string, opinion: string }>}
 */
export function normalizeUnitOpinions(rawList) {
  if (!Array.isArray(rawList)) return [];
  const out = [];
  const seen = new Set();
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    let unit = String(item.unit || '')
      .replace(/[\r\n\t]+/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/[：:]+\s*$/, '')
      .trim()
      .slice(0, 20);
    const normUnitOp = normalizeOpinionText(item.opinion);
    if (!normUnitOp || LABEL_NOISE_RE.test(normUnitOp) || isSignerHeaderLine(normUnitOp)) continue;
    // 允許保留明確署名（各級簽辦身分）以及「統整意見」備援條目
    if (!unit || (unit !== '統整意見' && LABEL_NOISE_RE.test(unit))) continue;
    const key = `${unit}|${normUnitOp.replace(/\s+/g, '')}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ unit, opinion: normUnitOp });
    if (out.length >= 10) break;
  }
  return out;
}

/**
 * 判斷最高決策者批示是否嚴格整句為「如擬」（沿用批次歸檔安全規則：子字串不算）
 */
export function isExactRuNiOpinion(opinion) {
  const normalized = String(opinion || '')
    .replace(/[\s。．.、，,！!？?「」『』（）()]+/g, '')
    .trim();
  return normalized === '如擬';
}

/**
 * 判斷整筆批示快取是否「全部純為如擬」（若任一級簽辦單位另有非如擬的實質意見，例如會計主任指示，則回傳 false）
 */
export function isPureRuNiRecord(rec) {
  if (!rec || typeof rec !== 'object') return false;
  const units = Array.isArray(rec.unitOpinions) ? rec.unitOpinions : [];
  if (units.some((u) => u && u.opinion && !isExactRuNiOpinion(u.opinion))) {
    return false;
  }
  return isExactRuNiOpinion(rec.opinion || rec.highestOpinion || units[0]?.opinion || '');
}

const ROLE_GROUP_SRC =
  '(?:副?校長|會計主任|人事主任|教務主任|學務主任|總務主任|輔導主任|主計主任|[\\u4e00-\\u9fff]{1,4}主任|[\\u4e00-\\u9fff]{1,4}組長|幹事|護理師|教務處|學務處|總務處|輔導室|人事室|會計室|校長室|幼兒園)';
const ROLE_EXTRACT_RE = new RegExp(ROLE_GROUP_SRC);
const STOP_TAIL_RE = /\s+(?:文稿總管|簽核紀錄|批核紀錄|單位批核|主辦公文|決行公文|受會公文|草稿|時間\s*[：:])/;
const ACTION_ONLY_RE = /^(?:送出|陳核|決行|存查|會辦|核章|簽核|分文|收文|承辦|批核|退回|傳送|擬辦|已決行|同意送出|歸檔)$/;

/**
 * 解析嘉義縣統整意見區常見的編號簽辦人格式：
 * 例：
 *   2.嘉義縣太保市南新國民小學會計室會計主任 OOO：115/12/23 17:02
 *   請依來文指：業務費項目反針孔偵測器4000元勿納入採購
 *   3.嘉義縣太保市南新國民小學校長室校長 OOO：115/12/23 17:46
 *   如擬
 * 自動只擷取職稱（剝除機關名、姓名與時間），並將緊接在後的批示文字配對為該職稱的意見。
 * @param {string} text
 * @returns {Array<{ unit: string, opinion: string }>}
 */
export function extractNumberedSignerOpinions(text = '') {
  const src = String(text || '');
  const headerRe =
    /(?:^|[\r\n])\s*\d+\.\s*([^\r\n]{2,60}?)[：:]\s*\d{2,3}\/\d{1,2}\/\d{1,2}(?:\s+\d{1,2}:\d{2}(?::\d{2})?)?[ \t]*(?:[\r\n]+|$)/g;
  const matches = [];
  let m;
  while ((m = headerRe.exec(src)) !== null) {
    matches.push({
      start: m.index,
      end: m.index + m[0].length,
      headerMeta: m[1] || ''
    });
    if (matches.length >= 16) break;
  }
  if (matches.length === 0) return [];

  const out = [];
  for (let i = 0; i < matches.length; i++) {
    const cur = matches[i];
    const nextStart = i + 1 < matches.length ? matches[i + 1].start : src.length;
    // 取最後一個符合的職稱（例如「南新國民小學會計室會計主任 OOO」會優先取「會計主任」而非前面的「會計室」）
    const roleMatches = Array.from(cur.headerMeta.matchAll(new RegExp(ROLE_GROUP_SRC, 'g')));
    const role = roleMatches.length > 0 ? roleMatches[roleMatches.length - 1][0] : '';
    if (!role) continue;

    const tailSlice = src.slice(cur.end, nextStart);
    const bodyLines = tailSlice
      .split(/[\r\n]+/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean)
      .filter((l) => !/^(?:統整意見|決行意見|簽核紀錄|文稿總管)\s*[：:]?$/.test(l));

    let op = '';
    for (const line of bodyLines) {
      if (/^(?:文稿總管|單位批核|主辦公文|受會公文|決行公文|簽核紀錄)/.test(line)) break;
      const cleaned = normalizeOpinionText(line).split(STOP_TAIL_RE)[0].trim();
      if (!cleaned || LABEL_NOISE_RE.test(cleaned) || ACTION_ONLY_RE.test(cleaned) || isSignerHeaderLine(cleaned)) {
        continue;
      }
      op = cleaned;
      break;
    }

    if (op) {
      out.push({ unit: role, opinion: op });
    }
  }
  return normalizeUnitOpinions(out);
}

/**
 * 依嘉義縣公文右側「簽核紀錄」（RadSlidingZone_Right）常見的「時間: 115/12/23 ...」區塊
 * 分段萃取每一關的簽辦身分（僅保留職稱／單位，剝除姓名）與批示意見。
 * @param {string} text
 * @returns {Array<{ unit: string, opinion: string }>}
 */
export function extractSignRecordsByTimeBlocks(text = '') {
  const src = String(text || '');
  if (!/時間\s*[：:]/.test(src)) return [];
  const blocks = src.split(/(?=時間\s*[：:])/).slice(1);
  const out = [];
  for (const rawBlock of blocks) {
    const block = rawBlock.split(/(?:文稿總管|單位批核|主辦公文|受會公文|決行公文)/)[0] || '';
    if (!block.trim()) continue;

    const roleMatch = block.match(ROLE_EXTRACT_RE);
    if (!roleMatch) continue;
    const role = roleMatch[0];

    // 優先抓「意見：／批示：」後面的文字
    let op = '';
    const labeledOp = block.match(/(?:批示|簽核意見|核章意見|意見)\s*[：:]\s*([^\r\n]{1,80})/);
    if (labeledOp) {
      op = normalizeOpinionText(labeledOp[1]).split(STOP_TAIL_RE)[0].trim();
    } else {
      // 否則移除時間行、職稱與緊接的人名（2~4字）後，挑出剩餘的實質批示行
      const lines = block
        .split(/[\r\n]+/)
        .map((l) => l.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .filter((l) => !/^時間\s*[：:]/.test(l))
        .filter((l) => !/^\d{2,4}[/-]\d{1,2}[/-]\d{1,2}/.test(l));
      for (const line of lines) {
        let candidate = line;
        if (candidate.includes(role)) {
          // 剝除「職稱＋2~4字人名＋時間」前綴
          candidate = candidate
            .replace(new RegExp(`${role}\\s*[\\u4e00-\\u9fff]{2,4}?\\s*(?:\\d{2,4}[/-]\\d{1,2}(?:[/-]\\d{1,2})?(?:\\s+\\d{1,2}:\\d{2}(?::\\d{2})?)?)?`), '')
            .trim();
        }
        candidate = normalizeOpinionText(candidate).split(STOP_TAIL_RE)[0].trim();
        if (!candidate || LABEL_NOISE_RE.test(candidate) || ACTION_ONLY_RE.test(candidate)) continue;
        if (/^\d{2,4}[/-]\d{1,2}/.test(candidate) || /^\d{1,2}:\d{2}/.test(candidate)) continue;
        op = candidate;
        break;
      }
    }

    if (op && !LABEL_NOISE_RE.test(op) && !ACTION_ONLY_RE.test(op)) {
      out.push({ unit: role, opinion: op });
    }
    if (out.length >= 12) break;
  }
  return normalizeUnitOpinions(out);
}

/**
 * 從純文字中抽出文號、最高決策者批示（統整意見／決行意見）與各級單位批示
 * @param {string} navText 導覽列文字（通常含「文號1150006198」）
 * @param {string} bodyText 頁面純文字（可含隱藏簽核紀錄區 textContent）
 */
export function extractDocNoAndOpinionFromText(navText = '', bodyText = '') {
  const nav = String(navText || '');
  const body = String(bodyText || '');

  const docNoMatch =
    nav.match(/文\s*號\s*[：:]?\s*(\d{6,14})/) ||
    body.match(/文\s*號\s*[：:]?\s*(\d{6,14})/);
  const docNo = docNoMatch ? docNoMatch[1] : '';

  // 收集頁面中所有「統整意見：／決行意見：」（排除純簽辦人標題行，避免將「2.嘉義縣...會計主任 OOO：115/12/23 17:02」當成意見）
  const consolidatedOpinions = [];
  const consolidatedRe = /(?:統整意見|決行意見|最高決行意見)\s*[：:]\s*([^\r\n]{1,120})/g;
  let cm;
  while ((cm = consolidatedRe.exec(body)) !== null) {
    const cleaned = normalizeOpinionText(cm[1]).split(STOP_TAIL_RE)[0].trim();
    if (
      cleaned &&
      !LABEL_NOISE_RE.test(cleaned) &&
      !isSignerHeaderLine(cleaned) &&
      !consolidatedOpinions.includes(cleaned)
    ) {
      consolidatedOpinions.push(cleaned);
    }
    if (consolidatedOpinions.length >= 6) break;
  }
  // 最後一筆統整意見通常為最終決行批示（若僅一筆則取該筆）
  let opinion = consolidatedOpinions.length > 0 ? consolidatedOpinions[consolidatedOpinions.length - 1] : '';

  // 1. 優先解析嘉義縣編號簽辦人格式（2.機關單位職稱 姓名：日期時間 \n 批示內容）與「時間:」簽核紀錄分段
  const unitOpinions = [
    ...extractNumberedSignerOpinions(body),
    ...extractSignRecordsByTimeBlocks(body)
  ];

  // 2. 再補抓「冒號格式（會計主任：…／校長：如擬）」
  const roleColonPattern = new RegExp(
    `(${ROLE_GROUP_SRC})\\s*(?:[^\\r\\n：:0-9]{0,12})?(?:批示|意見|簽核意見|決行)?\\s*(?<!\\d)[：:]\\s*([^\\r\\n]{1,80})`,
    'g'
  );
  let m;
  while ((m = roleColonPattern.exec(body)) !== null) {
    const u = String(m[1] || '').trim();
    const op = normalizeOpinionText(m[2] || '').split(STOP_TAIL_RE)[0].trim();
    if (!op || LABEL_NOISE_RE.test(op)) continue;
    if (/^\d{2,4}[/-]\d{1,2}/.test(op)) continue;
    unitOpinions.push({ unit: u, opinion: op });
    if (unitOpinions.length >= 16) break;
  }

  // 3. 補抓無冒號的簽核紀錄列（例如：校長室 校長 115/12/23 17:46 如擬、或 校長 如擬）
  const roleInlinePattern = new RegExp(
    `(${ROLE_GROUP_SRC})(?:[ \\t]+[^\\r\\n]{0,24}?)?[ \\t]+((?:如擬|照辦|同意|准予|敬悉|請依[^\\r\\n]{1,60}|擬[^\\r\\n]{1,60}|請[^\\r\\n]{1,60}|核[^\\r\\n]{1,40}|存查[^\\r\\n]{0,30}))`,
    'g'
  );
  while ((m = roleInlinePattern.exec(body)) !== null) {
    const u = String(m[1] || '').trim();
    const op = normalizeOpinionText(m[2] || '').split(STOP_TAIL_RE)[0].trim();
    if (!op || LABEL_NOISE_RE.test(op)) continue;
    unitOpinions.push({ unit: u, opinion: op });
    if (unitOpinions.length >= 20) break;
  }

  const normalizedUnits = normalizeUnitOpinions(unitOpinions);
  // 若有抓到校長批示，將校長排在最前，並優先作為最高決策者批示
  const principalIdx = normalizedUnits.findIndex((u) => /校長/.test(u.unit));
  if (principalIdx > 0) {
    const [p] = normalizedUnits.splice(principalIdx, 1);
    normalizedUnits.unshift(p);
  }
  if (!opinion && normalizedUnits.length > 0) {
    opinion = normalizedUnits[0].opinion;
  } else if (principalIdx >= 0 && normalizedUnits[0]?.opinion) {
    opinion = normalizedUnits[0].opinion;
  }

  return {
    docNo,
    opinion,
    highestOpinion: opinion,
    consolidatedOpinions,
    unitOpinions: normalizedUnits
  };
}

/**
 * 正規化公文主旨（忠實保留原主旨文字，僅移除「主旨：」標籤與多餘換行空白，不擅自刪改開頭關鍵詞）
 */
export function normalizeSubjectBrief(raw, maxLen = 120) {
  let s = String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  s = s.replace(/^主旨\s*[：:]\s*/, '').trim();
  if (!s || /^[-—_./:：]+$/.test(s)) return '';
  const limit = Number.isFinite(maxLen) && maxLen >= 12 ? maxLen : 120;
  if (s.length > limit) s = `${s.slice(0, limit)}…`;
  return s;
}

/**
 * 正規化並清理本機快取（自動淘汰超過 30 天或超出上限的舊資料）
 */
export function normalizeOpinionCache(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object') return {};
  const entries = [];
  for (const [key, val] of Object.entries(raw)) {
    const docNo = normalizeDocNo(key);
    const opinion = normalizeOpinionText(
      typeof val === 'string' ? val : val?.highestOpinion || val?.opinion
    );
    const unitOpinions = normalizeUnitOpinions(typeof val === 'object' ? val?.unitOpinions : []);
    const subject = normalizeSubjectBrief(typeof val === 'object' ? val?.subject : '');
    const updatedAt = Number(val?.updatedAt) || now;
    if (!docNo || (!opinion && unitOpinions.length === 0)) continue;
    if (now - updatedAt > MAX_CACHE_AGE_MS) continue;
    const effectiveOpinion = opinion || unitOpinions[unitOpinions.length - 1]?.opinion || '';
    entries.push([
      docNo,
      {
        opinion: effectiveOpinion,
        highestOpinion: effectiveOpinion,
        unitOpinions,
        subject,
        updatedAt
      }
    ]);
  }
  entries.sort((a, b) => b[1].updatedAt - a[1].updatedAt);
  return Object.fromEntries(entries.slice(0, MAX_CACHE_ENTRIES));
}

/**
 * 寫入單筆「文號 → 最高決策者與各級單位批示（含主旨重點）」至快取物件（回傳新物件）
 */
export function upsertOpinionCache(cache, docNo, opinion, now = Date.now(), unitOpinions = [], subject = '') {
  const normDocNo = normalizeDocNo(docNo);
  const normUnits = normalizeUnitOpinions(unitOpinions);
  const normOp =
    normalizeOpinionText(opinion) ||
    (normUnits.length > 0 ? normUnits[normUnits.length - 1].opinion : '');
  const base = normalizeOpinionCache(cache, now);
  if (!normDocNo || (!normOp && normUnits.length === 0)) return { changed: false, cache: base };

  const prev = base[normDocNo];
  const normSubject = normalizeSubjectBrief(subject) || prev?.subject || '';
  const prevUnitsJson = JSON.stringify(prev?.unitOpinions || []);
  const nextUnitsJson = JSON.stringify(normUnits);
  if (
    prev &&
    prev.opinion === normOp &&
    prevUnitsJson === nextUnitsJson &&
    (prev.subject || '') === normSubject
  ) {
    return { changed: false, cache: base };
  }

  const next = normalizeOpinionCache(
    {
      ...base,
      [normDocNo]: {
        opinion: normOp,
        highestOpinion: normOp,
        unitOpinions: normUnits,
        subject: normSubject,
        updatedAt: now
      }
    },
    now
  );
  return { changed: true, cache: next };
}

/**
 * 依清單頁掃描到的「文號 → 主旨」對照表，為既有的本機批示快取補齊主旨重點（不新增無批示文號）
 */
export function enrichOpinionCacheSubjects(cache, subjectByDocNo = {}, now = Date.now()) {
  const base = normalizeOpinionCache(cache, now);
  if (!subjectByDocNo || typeof subjectByDocNo !== 'object') return { changed: false, cache: base };
  let changed = false;
  const next = { ...base };
  for (const [rawDocNo, rawSubject] of Object.entries(subjectByDocNo)) {
    const docNo = normalizeDocNo(rawDocNo);
    if (!docNo || !next[docNo]) continue;
    const normSub = normalizeSubjectBrief(rawSubject);
    if (!normSub || next[docNo].subject === normSub) continue;
    next[docNo] = { ...next[docNo], subject: normSub };
    changed = true;
  }
  return { changed, cache: changed ? normalizeOpinionCache(next, now) : base };
}
