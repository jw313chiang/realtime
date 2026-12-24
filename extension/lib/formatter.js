/**
 * 南新國小 XOOPS tadnews 公佈欄格式化引擎
 * 產生乾淨安全的 HTML（供 CKEditor / 富文本複製）與純文字，並建議處室與分類標籤。
 */

/**
 * HTML 特殊字元跳脫
 * @param {string} str
 * @returns {string}
 */
export function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 將文字中的 http(s) 網址轉為安全的 <a> 標籤
 * @param {string} text
 * @returns {string}
 */
export function linkifyHtml(text = '') {
  const escaped = escapeHtml(text);
  return escaped.replace(
    /(https?:\/\/[^\s<>"'「」『』（）()【】\u4e00-\u9fff]+)/gi,
    '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>'
  );
}

/**
 * 根據內容關鍵字，建議南新國小公佈欄的標籤與處室
 * 南新國小常見標籤：公告、活動、研習、轉知、榮譽
 * 南新國小處室：教務處、學務處、總務處、輔導室、會計室、人事室、幼兒園
 * @param {object} parsed
 * @returns {{tag: string, office: string}}
 */
export function suggestMetadata(parsed = {}) {
  const haystack = `${parsed.subject || ''} ${parsed.bodyText || ''} ${parsed.agency || ''}`;

  let tag = '公告';
  if (/得獎|獲獎|榮譽|成績公告|入選名單|冠軍|第一名/.test(haystack)) {
    tag = '榮譽';
  } else if (/研習|增能|工作坊|講座|共備|教師進修|培訓/.test(haystack)) {
    tag = '研習';
  } else if (/營隊|冬令營|夏令營|比賽|競賽|體驗|音樂會|展覽|活動|親子/.test(haystack)) {
    tag = '活動';
  } else if (/轉知|函轉|宣導/.test(haystack)) {
    tag = '轉知';
  }

  let office = '教務處';
  if (/幼兒園|附幼|幼童|學齡前/.test(haystack)) {
    office = '幼兒園';
  } else if (/人事|退撫|公保|健保|差勤|代理教師|甄選|考核|教評會|遺屬金|退休/.test(haystack)) {
    office = '人事室';
  } else if (/特教|資優|輔導|諮商|學習扶助|性平|性別平等|家暴|SEL|教養|生涯/.test(haystack)) {
    office = '輔導室';
  } else if (/招標|採購|報廢|太陽光電|保全|消防|遊戲場|修繕|耐震|總務|財產/.test(haystack)) {
    office = '總務處';
  } else if (/會計|預算|決算|憑證|支出|財務報表|收支結算/.test(haystack)) {
    office = '會計室';
  } else if (/健康|午餐|反毒|霸凌|反詐騙|交通安全|體育|運動|衛生|冬令營|夏令營|展覽|音樂會|學務|訓育/.test(haystack)) {
    office = '學務處';
  } else if (/語文|英語|母語|閱讀|書香|評量|課綱|科技|PaGamO|教務|編班|教科書|研習/.test(haystack)) {
    office = '教務處';
  }

  return { tag, office };
}

/**
 * 格式化單一事件為易讀摘要字串
 * @param {object} ev
 * @returns {string}
 */
function formatEventSummary(ev) {
  const datePart =
    ev.endDate && ev.endDate !== ev.startDate
      ? `${ev.startDate} ～ ${ev.endDate}`
      : ev.startDate;
  const timePart = ev.allDay
    ? ''
    : ev.endTime
      ? ` ${ev.startTime}-${ev.endTime}`
      : ev.startTime
        ? ` ${ev.startTime}`
        : '';
  const locPart = ev.location ? `（地點：${ev.location}）` : '';
  return `${ev.label ? `${ev.label}：` : ''}${datePart}${timePart}${locPart}`;
}

/**
 * 產出南新國小公佈欄標題、HTML 與純文字內容
 * @param {object} parsed - parseInput() 的回傳物件
 * @param {Array<object>} events - 偵測到的事件清單
 * @param {object} options
 * @returns {{title: string, html: string, plainText: string, suggestedTag: string, suggestedOffice: string}}
 */
export function formatBulletin(parsed, events = [], options = {}) {
  const opts = {
    template: 'standard', // 'standard' | 'concise' | 'full'
    simplifyTitle: true,
    includeAgency: true,
    includeDocNumber: false,
    includeDatesSummary: true,
    includeAttachments: true,
    includeSourceUrl: !parsed.isInternalSource,
    includeContact: false,
    ...options
  };

  const { tag: suggestedTag, office: suggestedOffice } = suggestMetadata(parsed);
  const title = (
    opts.simplifyTitle && parsed.simplifiedTitle ? parsed.simplifiedTitle : parsed.subject || ''
  ).trim();

  const htmlParts = [];
  const textParts = [];

  // 1. 來源機關／文號（依選項）
  const metaBits = [];
  if (opts.includeAgency && parsed.agency) {
    metaBits.push(`發文機關：${parsed.agency}`);
  }
  if (opts.includeDocNumber && parsed.docNumber) {
    metaBits.push(`發文字號：${parsed.docNumber}`);
  }
  if (opts.includeDocNumber && parsed.docDate) {
    metaBits.push(`發文日期：${parsed.docDate}`);
  }

  if (metaBits.length > 0 && opts.template !== 'concise') {
    htmlParts.push(`<p><strong>${escapeHtml(metaBits.join(' ｜ '))}</strong></p>`);
    textParts.push(metaBits.join(' ｜ '));
  }

  // 2. 主旨（standard/full 顯示；若與標題重複則 concise 略過）
  if (parsed.subject && (opts.template === 'full' || (opts.template === 'standard' && parsed.sourceType === 'official_doc'))) {
    htmlParts.push(`<p><strong>主旨：</strong>${linkifyHtml(parsed.subject)}</p>`);
    textParts.push(`主旨：${parsed.subject}`);
  }

  // 3. 重要時間摘要（僅列有勾選或非發文日的事件）
  const highlightEvents = (events || []).filter((e) => e.selected && !e.isDocIssueDate);
  if (opts.includeDatesSummary && highlightEvents.length > 0) {
    const itemsHtml = highlightEvents
      .map((ev) => `<li>${escapeHtml(formatEventSummary(ev))}</li>`)
      .join('');
    htmlParts.push(`<p><strong>重要時間提醒：</strong></p><ul>${itemsHtml}</ul>`);
    textParts.push(
      '重要時間提醒：\n' + highlightEvents.map((ev) => `• ${formatEventSummary(ev)}`).join('\n')
    );
  }

  // 4. 說明／內文
  const items = parsed.bodyItems || [];
  if (items.length > 0) {
    const selectedItems = opts.template === 'concise' ? items.slice(0, 5) : items;
    if (parsed.sourceType === 'official_doc') {
      htmlParts.push('<p><strong>說明：</strong></p>');
      textParts.push('說明：');
    }

    const alreadyNumbered = selectedItems.every((line) =>
      /^(?:[一二三四五六七八九十]+、|\([一二三四五六七八九十]+\)|（[一二三四五六七八九十]+）|\d+[.、)）])/.test(
        line
      )
    );

    if (alreadyNumbered) {
      htmlParts.push(
        selectedItems.map((line) => `<p>${linkifyHtml(line)}</p>`).join('\n')
      );
      textParts.push(selectedItems.join('\n'));
    } else {
      htmlParts.push(
        `<ul>${selectedItems.map((line) => `<li>${linkifyHtml(line)}</li>`).join('')}</ul>`
      );
      textParts.push(selectedItems.map((line) => `• ${line}`).join('\n'));
    }
  }

  // 5. 附件提醒
  if (opts.includeAttachments && parsed.attachments?.length > 0) {
    const attText = parsed.attachments.join('、');
    htmlParts.push(`<p><strong>相關附件：</strong>${escapeHtml(attText)}（詳見下方附件下載）</p>`);
    textParts.push(`相關附件：${attText}（詳見下方附件下載）`);
  }

  // 6. 相關連結與來源網址
  const extraLinks = [...(parsed.links || [])];
  if (opts.includeSourceUrl && parsed.sourceUrl && !parsed.isInternalSource) {
    if (!extraLinks.some((l) => l.href === parsed.sourceUrl)) {
      extraLinks.unshift({ text: parsed.pageTitle || parsed.sourceUrl, href: parsed.sourceUrl });
    }
  }
  if (extraLinks.length > 0) {
    const linksHtml = extraLinks
      .slice(0, 8)
      .map(
        (l) =>
          `<li><a href="${escapeHtml(l.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(
            l.text || l.href
          )}</a></li>`
      )
      .join('');
    htmlParts.push(`<p><strong>相關連結：</strong></p><ul>${linksHtml}</ul>`);
    textParts.push(
      '相關連結：\n' +
        extraLinks
          .slice(0, 8)
          .map((l) => (l.text && l.text !== l.href ? `• ${l.text}：${l.href}` : `• ${l.href}`))
          .join('\n')
    );
  }

  // 7. 承辦聯絡資訊（預設隱藏，使用者勾選才納入）
  if (opts.includeContact && parsed.contactLines?.length > 0) {
    htmlParts.push(
      `<p><strong>聯絡資訊：</strong><br>${parsed.contactLines.map(escapeHtml).join('<br>')}</p>`
    );
    textParts.push(`聯絡資訊：\n${parsed.contactLines.join('\n')}`);
  }

  return {
    title,
    html: htmlParts.join('\n'),
    plainText: textParts.join('\n\n'),
    suggestedTag,
    suggestedOffice
  };
}
