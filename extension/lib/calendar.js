import { normalizeFullWidth } from './parsers.js';

/**
 * 補零至兩位數
 */
function pad2(n) {
  return String(n).padStart(2, '0');
}

/**
 * 檢查是否為有效西元年月日
 */
function isValidDate(year, month, day) {
  if (year < 2000 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1 || day > 31) return false;
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/**
 * 格式化 YYYY-MM-DD
 */
export function formatIsoDate(year, month, day) {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/**
 * 取得隔天日期（Google Calendar 與 ICS 全天事件 DTEND 採 exclusive 規則）
 */
export function addDaysIso(isoDate, days = 1) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return formatIsoDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/**
 * 將民國年或西元年轉換為西元年
 */
function resolveYear(rawYear) {
  const n = Number(rawYear);
  if (!Number.isFinite(n)) return null;
  if (n >= 100 && n <= 200) return n + 1911; // 民國 100~200 年
  if (n >= 2000 && n <= 2100) return n;
  return null;
}

/**
 * 從時間字串解析開始與結束時間（24 小時制 HH:MM）
 * 支援：上午9時30分至12時、下午2點至4點30分、09:00-16:00、上午10點、14時30分
 * @param {string} snippet
 * @returns {{startTime: string, endTime: string, allDay: boolean}}
 */
export function parseTimeRange(snippet = '') {
  const s = normalizeFullWidth(snippet);

  const normalizeHour = (hourStr, period) => {
    let h = Number(hourStr);
    if (!Number.isFinite(h) || h < 0 || h > 24) return null;
    if (period === '下午' || period === '晚上' || period === '晚間') {
      if (h >= 1 && h <= 11) h += 12;
    } else if (period === '中午' && h < 12) {
      h += 12;
    } else if ((period === '上午' || period === '早上') && h === 12) {
      h = 0;
    }
    return h;
  };

  // 1. 24小時或附上下午區間：09:00-16:30 / 14:00~17:00 / 上午9:00至下午4:00
  const colonRange = s.match(
    /(上午|下午|中午|早上|晚上|晚間)?\s*(\d{1,2})\s*[:：]\s*(\d{2})\s*(?:至|到|~|～|-|－|—)\s*(上午|下午|中午|早上|晚上|晚間)?\s*(\d{1,2})\s*[:：]\s*(\d{2})/
  );
  if (colonRange) {
    const [, p1, h1s, m1s, p2, h2s, m2s] = colonRange;
    const h1 = normalizeHour(h1s, p1);
    const h2 = normalizeHour(h2s, p2 || (Number(h2s) < Number(h1s) && !p1 ? '下午' : p1));
    if (h1 !== null && h2 !== null) {
      return {
        startTime: `${pad2(h1)}:${pad2(Number(m1s))}`,
        endTime: `${pad2(h2)}:${pad2(Number(m2s))}`,
        allDay: false
      };
    }
  }

  // 2. 中文時分區間：上午9時30分至12時、下午2點至4點30分、9時至16時
  const zhRange = s.match(
    /(上午|下午|中午|早上|晚上|晚間)?\s*(\d{1,2})\s*[時點](?:\s*(\d{1,2})\s*分?)?\s*(?:起)?\s*(?:至|到|~|～|-|－)\s*(上午|下午|中午|早上|晚上|晚間)?\s*(\d{1,2})\s*[時點](?:\s*(\d{1,2})\s*分?)?/
  );
  if (zhRange) {
    const [, p1, h1s, m1s, p2, h2s, m2s] = zhRange;
    const h1 = normalizeHour(h1s, p1);
    let h2 = normalizeHour(h2s, p2 || p1);
    if (h1 !== null && h2 !== null) {
      // 例如「上午9時至2時」合理推估下午
      if (h2 < h1 && !p2 && h2 <= 11) h2 += 12;
      return {
        startTime: `${pad2(h1)}:${pad2(Number(m1s || 0))}`,
        endTime: `${pad2(h2)}:${pad2(Number(m2s || 0))}`,
        allDay: false
      };
    }
  }

  // 3. 單一時間（冒號格式）
  const colonSingle = s.match(/(上午|下午|中午|早上|晚上|晚間)?\s*(\d{1,2})\s*[:：]\s*(\d{2})/);
  if (colonSingle) {
    const [, p1, h1s, m1s] = colonSingle;
    const h1 = normalizeHour(h1s, p1);
    if (h1 !== null) {
      const endH = Math.min(h1 + 1, 23);
      return {
        startTime: `${pad2(h1)}:${pad2(Number(m1s))}`,
        endTime: `${pad2(endH)}:${pad2(Number(m1s))}`,
        allDay: false
      };
    }
  }

  // 4. 單一時間（中文時/點）
  const zhSingle = s.match(/(上午|下午|中午|早上|晚上|晚間)?\s*(\d{1,2})\s*[時點](?:\s*(\d{1,2})\s*分?)?/);
  if (zhSingle) {
    const [, p1, h1s, m1s] = zhSingle;
    // 避免把「第1點」「說明1點」誤判為時間：若無上下午且前方是「第」則略過
    const idx = zhSingle.index ?? 0;
    const before = s.slice(Math.max(0, idx - 2), idx);
    if (!p1 && /第|項|共/.test(before)) {
      return { startTime: '', endTime: '', allDay: true };
    }
    const h1 = normalizeHour(h1s, p1);
    if (h1 !== null) {
      const endH = Math.min(h1 + 1, 23);
      return {
        startTime: `${pad2(h1)}:${pad2(Number(m1s || 0))}`,
        endTime: `${pad2(endH)}:${pad2(Number(m1s || 0))}`,
        allDay: false
      };
    }
  }

  return { startTime: '', endTime: '', allDay: true };
}

/**
 * 從句子上下文猜測事件類型標籤
 */
function inferEventLabel(context = '') {
  const rules = [
    [/報名截止|截止報名|報名期限|報名至/, '報名截止'],
    [/收件截止|截稿|送件截止|交件截止/, '收件截止'],
    [/填報截止|填報期限|回報截止|繳交期限|截止/, '截止日期'],
    [/報名期間|報名日期|報名時間|開放報名|線上報名/, '報名期間'],
    [/研習時間|研習日期|研習|工作坊|增能|講座/, '研習活動'],
    [/會議時間|開會時間|說明會|座談會|籌備會/, '會議'],
    [/抽籤/, '抽籤'],
    [/施測|考試|測驗|評量|檢定/, '測驗／施測'],
    [/比賽|競賽|複賽|決賽|初賽/, '比賽日期'],
    [/活動時間|活動日期|營隊|冬令營|夏令營|演出|音樂會|展覽/, '活動日期'],
    [/公告日|放榜|成績公告|錄取公告/, '成績／名單公告'],
    [/延長申請期限|申請期限|申請期間/, '申請期限'],
    [/發文日期/, '發文日期']
  ];

  for (const [regex, label] of rules) {
    if (regex.test(context)) return label;
  }
  return '重要日期';
}

/**
 * 從同一句或鄰近句擷取地點
 */
function extractLocation(sentence = '', nextLine = '') {
  const s = normalizeFullWidth(sentence);

  const explicit = s.match(/(?:地點|活動地點|研習地點|會議地點|上課地點)\s*[：:]\s*([^\n。；;，,（(]{2,45})/);
  if (explicit) return explicit[1].trim();

  // 掃描句中所有「於 / 假」，跳過後方緊接日期時間者，並盡量取完整地點（如「學校第一棟四樓視聽教室」）
  const atRegex =
    /(?:假|於)\s*([^\d\s於假，,。；;\n][\u4e00-\u9fffA-Za-z0-9\-－()（）]{1,36}(?:視聽教室|活動中心|會議室|演藝廳|音樂廳|圖書館|辦公室|視聽室|教室|禮堂|中心|館|廣場|操場|川堂|園區|大樓|分校|國小|國中|高中|大學|學校|線上|Google\s*Meet|Teams))/gi;
  let bestAt = '';
  let m;
  while ((m = atRegex.exec(s)) !== null) {
    const candidate = m[1].trim();
    if (!/^\d|月\d+日|上午|下午/.test(candidate) && candidate.length > bestAt.length) {
      bestAt = candidate;
    }
  }
  if (bestAt) return bestAt;

  // 若同行無地點，檢查緊鄰下一行是否為「(二)研習地點：...」
  if (nextLine) {
    const nextNorm = normalizeFullWidth(nextLine);
    const nextLoc = nextNorm.match(
      /(?:^|[)）])\s*(?:活動|研習|會議|上課|比賽)?地點\s*[：:]\s*([^\n。；;，,（(]{2,45})/
    );
    if (nextLoc) return nextLoc[1].trim();
  }

  if (/線上(?:辦理|進行|研習|會議|參與)|Google\s*Meet|Microsoft\s*Teams|Webex/i.test(s)) {
    return '線上';
  }

  return '';
}

/**
 * 從公文或網頁文字中自動偵測所有行事曆候選事件
 * @param {object} parsed - parseInput() 的回傳物件
 * @param {Date} [referenceDate] - 推算無年份月日的基準日期（預設為今天）
 * @returns {Array<object>}
 */
export function extractCalendarEvents(parsed, referenceDate = new Date()) {
  const fullText = normalizeFullWidth(parsed?.rawText || '');
  if (!fullText) return [];

  // 取得基準年份：優先使用公文發文日期的年份，其次使用 referenceDate
  let baseYear = referenceDate.getFullYear();
  if (parsed?.docDate) {
    const docY = normalizeFullWidth(parsed.docDate).match(/(?:民國\s*)?(\d{3,4})\s*年/);
    if (docY) {
      const resolved = resolveYear(docY[1]);
      if (resolved) baseYear = resolved;
    }
  }

  const baseTitle = (parsed?.simplifiedTitle || parsed?.subject || '校園重要事項').slice(0, 60);
  const events = [];
  const seenKeys = new Set();

  // 以行／句切分方便擷取上下文與地點
  const lines = fullText
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];
    const nextLine = lines[lineIdx + 1] || '';
    // 判斷是否為發文日期行
    const isDocIssueLine = /^發\s*文\s*日\s*期\s*[：:]/.test(line);

    // 拆成小句避免不同日期互相干擾地點與時間
    const sentences = line.split(/(?<=[。；;])/).map((s) => s.trim()).filter(Boolean);

    for (const sentence of sentences) {
      const foundInSentence = [];

      // Pattern A: 明確年份的日期（含可選結束日期）
      // 例如：民國115年5月7日至6月30日、115年12月28日(一)、2026/12/28、115.01.15
      const explicitDateRegex =
        /(?:(?:中華)?民國\s*)?(\d{3,4})\s*(?:年|[\/.\-])\s*(\d{1,2})\s*(?:月|[\/.\-])\s*(\d{1,2})\s*日?(?:\s*[（(][星期週禮拜]?[一二三四五六日天][）)])?(?:\s*(?:起)?\s*(?:至|到|~|～|-|－)\s*(?:(?:(?:中華)?民國\s*)?(\d{3,4})\s*(?:年|[\/.\-])\s*)?(\d{1,2})\s*(?:月|[\/.\-])\s*(\d{1,2})\s*日?(?:\s*[（(][星期週禮拜]?[一二三四五六日天][）)])?(?:\s*止)?)?/g;

      let m;
      while ((m = explicitDateRegex.exec(sentence)) !== null) {
        const y1 = resolveYear(m[1]);
        const mo1 = Number(m[2]);
        const d1 = Number(m[3]);
        if (!y1 || !isValidDate(y1, mo1, d1)) continue;

        let endIso = formatIsoDate(y1, mo1, d1);
        if (m[5] && m[6]) {
          const y2 = m[4] ? resolveYear(m[4]) : y1;
          const mo2 = Number(m[5]);
          const d2 = Number(m[6]);
          if (y2 && isValidDate(y2, mo2, d2)) {
            const candidateEnd = formatIsoDate(y2, mo2, d2);
            if (candidateEnd >= formatIsoDate(y1, mo1, d1)) {
              endIso = candidateEnd;
            }
          }
        }

        foundInSentence.push({
          startDate: formatIsoDate(y1, mo1, d1),
          endDate: endIso,
          matchIndex: m.index,
          matchEnd: m.index + m[0].length,
          rawMatch: m[0]
        });
      }

      // Pattern B: 無年份的「X月Y日」（如「7月23日上午10點」、「05月07日至06月30日」）
      if (foundInSentence.length === 0) {
        const mdRegex =
          /(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:\s*[（(][星期週禮拜]?[一二三四五六日天][）)])?(?:\s*(?:起)?\s*(?:至|到|~|～|-|－)\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日(?:\s*[（(][星期週禮拜]?[一二三四五六日天][）)])?(?:\s*止)?)?/g;
        while ((m = mdRegex.exec(sentence)) !== null) {
          const mo1 = Number(m[1]);
          const d1 = Number(m[2]);
          if (!isValidDate(baseYear, mo1, d1)) continue;

          const startIso = formatIsoDate(baseYear, mo1, d1);
          let endIso = startIso;
          if (m[3] && m[4]) {
            const mo2 = Number(m[3]);
            const d2 = Number(m[4]);
            const y2 = mo2 < mo1 ? baseYear + 1 : baseYear;
            if (isValidDate(y2, mo2, d2)) {
              endIso = formatIsoDate(y2, mo2, d2);
            }
          }

          foundInSentence.push({
            startDate: startIso,
            endDate: endIso,
            matchIndex: m.index,
            matchEnd: m.index + m[0].length,
            rawMatch: m[0]
          });
        }
      }

      for (const item of foundInSentence) {
        // 避免抓到發文字號裡的數字片段
        const surrounding = sentence.slice(
          Math.max(0, item.matchIndex - 20),
          Math.min(sentence.length, item.matchEnd + 45)
        );
        if (/字第\s*\d+/.test(surrounding) && !/年\s*\d{1,2}\s*月/.test(item.rawMatch)) {
          continue;
        }

        const afterMatch = sentence.slice(item.matchEnd, item.matchEnd + 36);
        const timeInfo = parseTimeRange(afterMatch);
        const label = isDocIssueLine ? '發文日期' : inferEventLabel(sentence);
        const location = isDocIssueLine ? '' : extractLocation(sentence, nextLine);

        const dedupeKey = `${item.startDate}|${item.endDate}|${timeInfo.startTime}|${timeInfo.endTime}`;
        if (seenKeys.has(dedupeKey)) continue;
        seenKeys.add(dedupeKey);

        const eventTitle =
          label && label !== '重要日期' && !baseTitle.includes(label)
            ? `【${label}】${baseTitle}`
            : baseTitle;

        const descriptionParts = [
          parsed?.agency ? `發文機關：${parsed.agency}` : '',
          parsed?.docNumber ? `發文字號：${parsed.docNumber}` : '',
          `原文摘錄：${sentence}`,
          parsed?.sourceUrl && !parsed?.isInternalSource ? `來源連結：${parsed.sourceUrl}` : ''
        ].filter(Boolean);

        events.push({
          id: `ev-${events.length + 1}`,
          selected: !isDocIssueLine,
          isDocIssueDate: isDocIssueLine,
          label,
          title: eventTitle,
          startDate: item.startDate,
          endDate: item.endDate,
          allDay: timeInfo.allDay,
          startTime: timeInfo.startTime,
          endTime: timeInfo.endTime,
          location,
          description: descriptionParts.join('\n'),
          context: sentence
        });
      }
    }
  }

  return events;
}

/**
 * 產生 Google 日曆「新增活動」預填網址
 * @param {object} ev
 * @returns {string}
 */
export function buildGoogleCalendarUrl(ev) {
  const startDigits = ev.startDate.replace(/-/g, '');
  let datesParam;

  if (ev.allDay || !ev.startTime) {
    const exclusiveEnd = addDaysIso(ev.endDate || ev.startDate, 1).replace(/-/g, '');
    datesParam = `${startDigits}/${exclusiveEnd}`;
  } else {
    const startTimeDigits = `${ev.startTime.replace(':', '')}00`;
    const endDateDigits = (ev.endDate || ev.startDate).replace(/-/g, '');
    const endTimeDigits = `${(ev.endTime || ev.startTime).replace(':', '')}00`;
    datesParam = `${startDigits}T${startTimeDigits}/${endDateDigits}T${endTimeDigits}`;
  }

  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: ev.title || '校園行事',
    dates: datesParam,
    ctz: 'Asia/Taipei',
    details: ev.description || '',
    location: ev.location || ''
  });

  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/**
 * 跳脫 RFC 5545 文字欄位
 */
function escapeIcsText(str = '') {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/\r\n?/g, '\n')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * 產生標準 RFC 5545 .ics 檔案內容（含 Asia/Taipei 時區，相容 Google / Apple / Outlook）
 * @param {Array<object>} events
 * @returns {string}
 */
export function buildIcsContent(events = []) {
  const now = new Date();
  const dtStamp =
    `${now.getUTCFullYear()}${pad2(now.getUTCMonth() + 1)}${pad2(now.getUTCDate())}` +
    `T${pad2(now.getUTCHours())}${pad2(now.getUTCMinutes())}${pad2(now.getUTCSeconds())}Z`;

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//NSPS Bulletin Calendar Assistant//ZH-TW',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-TIMEZONE:Asia/Taipei',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Taipei',
    'BEGIN:STANDARD',
    'TZOFFSETFROM:+0800',
    'TZOFFSETTO:+0800',
    'TZNAME:CST',
    'DTSTART:19700101T000000',
    'END:STANDARD',
    'END:VTIMEZONE'
  ];

  events.forEach((ev, idx) => {
    const startDigits = ev.startDate.replace(/-/g, '');
    const uid = `nsps-${startDigits}-${idx + 1}-${Date.now()}@nsps.cyc.edu.tw`;

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${uid}`);
    lines.push(`DTSTAMP:${dtStamp}`);

    if (ev.allDay || !ev.startTime) {
      const exclusiveEnd = addDaysIso(ev.endDate || ev.startDate, 1).replace(/-/g, '');
      lines.push(`DTSTART;VALUE=DATE:${startDigits}`);
      lines.push(`DTEND;VALUE=DATE:${exclusiveEnd}`);
    } else {
      const startTimeDigits = `${ev.startTime.replace(':', '')}00`;
      const endDateDigits = (ev.endDate || ev.startDate).replace(/-/g, '');
      const endTimeDigits = `${(ev.endTime || ev.startTime).replace(':', '')}00`;
      lines.push(`DTSTART;TZID=Asia/Taipei:${startDigits}T${startTimeDigits}`);
      lines.push(`DTEND;TZID=Asia/Taipei:${endDateDigits}T${endTimeDigits}`);
    }

    lines.push(`SUMMARY:${escapeIcsText(ev.title || '校園行事')}`);
    if (ev.location) {
      lines.push(`LOCATION:${escapeIcsText(ev.location)}`);
    }
    if (ev.description) {
      lines.push(`DESCRIPTION:${escapeIcsText(ev.description)}`);
    }
    lines.push('END:VEVENT');
  });

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
