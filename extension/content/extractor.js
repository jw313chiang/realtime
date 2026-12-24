import {
  dedupeAttachments,
  inferFilenameFromUrlOrLabel,
  isSystemChromeOrHelpAttachment
} from '../lib/attachments.js';

/**
 * 網頁／公文內容與附件擷取函式
 * 透過 chrome.scripting.executeScript(..., allFrames: true) 注入至目標分頁所有 frame 中執行。
 * 注意：此函式會被 Chrome 序列化注入頁面，本體必須完全自給自足，不可參考外部變數。
 */
export function extractFrameContent() {
  const selection = window.getSelection ? window.getSelection().toString().trim() : '';
  const url = window.location.href || '';
  const title = document.title || '';
  const isTopFrame = window === window.top;
  const isFrameVisible = window.innerWidth > 0 && window.innerHeight > 0;

  // 清除前一次掃描殘留的附件標記，避免在 SPA 同頁切換公文時點到舊元件
  document.querySelectorAll('[data-nsps-att-id]').forEach((node) => {
    node.removeAttribute('data-nsps-att-id');
  });

  const isElementVisible = (el) => {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (!style || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };

  const isInsideSiteChrome = (el) => {
    return Boolean(
      el.closest(
        'nav, header, footer, aside, [role="navigation"], [role="banner"], .navbar, .topbar, .sidebar, .side-menu, .left-menu, #menu, #nav, .footer'
      )
    );
  };

  const bodyText = document.body ? document.body.innerText || '' : '';
  const hasOfficialMarkers =
    /主\s*旨\s*[：:]/.test(bodyText) &&
    (/說\s*明\s*[：:]/.test(bodyText) || /發\s*文\s*字\s*號\s*[：:]/.test(bodyText));

  let mainText = '';
  let rootEl = document.body;

  if (!hasOfficialMarkers) {
    const candidates = [
      document.querySelector('article'),
      document.querySelector('main'),
      document.querySelector('[role="main"]'),
      document.querySelector(
        '.tadnews_content, #tadnews_content, .news_content, .article-content, .post-content, .entry-content'
      )
    ].filter(Boolean);

    const best = candidates.find((el) => (el.innerText || '').trim().length >= 80);
    if (best) {
      rootEl = best;
    }
  }

  if (rootEl) {
    if (hasOfficialMarkers) {
      mainText = (rootEl.innerText || '').trim();
    } else {
      const clone = rootEl.cloneNode(true);
      clone
        .querySelectorAll('script, style, noscript, nav, footer, aside, .sidebar, .menu, .breadcrumb')
        .forEach((n) => n.remove());
      mainText = (clone.innerText || clone.textContent || '').trim();
      if (mainText.length < 40) {
        mainText = bodyText.trim();
      }
    }
  }

  // 擷取頁面中有意義的超連結（僅限可見元素）
  const links = [];
  const seenHref = new Set();
  const anchorScope = rootEl || document;
  anchorScope.querySelectorAll('a[href]').forEach((a) => {
    if (!isElementVisible(a)) return;
    const href = a.href || '';
    if (!/^https?:\/\//i.test(href)) return;
    if (href === url || href.startsWith(`${url}#`)) return;
    if (seenHref.has(href)) return;
    const text = (a.innerText || a.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text || text.length < 2 || text.length > 120) return;
    seenHref.add(href);
    links.push({ text, href });
  });

  // 偵測可下載附件（僅限目前可見元素；涵蓋檔案網址、動態下載連結、onclick 與 SPA 事件元素）
  const fileExtRe =
    /\.(?:pdf|docx?|xlsx?|pptx?|odt|ods|odp|zip|rar|7z|jpe?g|png|gif|tiff?|csv|txt|rtf|mp4|mp3|di)(?:$|[?#])/i;
  const filenameInTextRe =
    /([^\s\\/:*?"<>|()（）[\]【】]{1,120}\.(?:pdf|docx?|xlsx?|pptx?|odt|ods|odp|zip|rar|7z|jpe?g|png|gif|tiff?|csv|txt|rtf|mp4|mp3|di))/i;
  const downloadHintRe =
    /(?:\/download\b|download\.(?:aspx|php|jsp|do)|getfile|getatt|downfile|downloadfile|attach(?:ment)?|file_sn=|op=tufdl|att_id=|fileid=|act=download)/i;
  const onclickDownloadRe = /(?:download|downfile|getfile|getatt|attach|openfile|docfile|__dopostback)/i;

  const isInsideAttachmentContainer = (el) => {
    let node = el.parentElement;
    let depth = 0;
    while (node && depth < 6) {
      const idClass = `${node.id || ''} ${typeof node.className === 'string' ? node.className : ''}`;
      if (/attach|attlist|upfile|file-list|filelist|doc-file|download-list/i.test(idClass)) {
        return true;
      }
      if (node.tagName === 'TR' || node.tagName === 'LI' || node.tagName === 'SECTION' || node.tagName === 'DIV') {
        const headingText = (node.innerText || '').slice(0, 80);
        if (/(?:^|\n)\s*附\s*件\s*[：:]|附件清單|附件下載|下載檔案|相關檔案/.test(headingText)) {
          return true;
        }
      }
      node = node.parentElement;
      depth++;
    }
    return false;
  };

  const attachments = [];
  const seenAttKeys = new Set();
  const taggedElements = new Set();
  let attCounter = 1;

  const registerAttachment = (el, { kind, href, rawLabel, downloadAttr, hasJsAction, inAttSec }) => {
    // 避免同一顆按鈕或父子元素重複收錄
    for (const existing of taggedElements) {
      if (existing.contains(el) || el.contains(existing)) return;
    }

    const dedupeKey =
      kind === 'url' && href
        ? `url:${href}`
        : `click:${rawLabel}|${el.getAttribute('onclick') || ''}|${el.getAttribute('href') || ''}|${attCounter}`;
    if (seenAttKeys.has(dedupeKey)) return;
    seenAttKeys.add(dedupeKey);

    const attId = `nsps-att-${attCounter++}`;
    el.setAttribute('data-nsps-att-id', attId);
    taggedElements.add(el);

    attachments.push({
      attId,
      kind,
      href: kind === 'url' ? href : '',
      rawLabel,
      downloadAttr,
      hasOnclick: hasJsAction,
      inAttachmentSection: inAttSec
    });
  };

  // 1. 掃描標準連結與按鈕（僅限可見元素，排除頁首／側邊欄共用導覽）
  const clickableEls = document.querySelectorAll(
    'a[href], a[onclick], button, input[type="button"], input[type="submit"], [onclick], [role="button"]'
  );

  clickableEls.forEach((el) => {
    if (!isElementVisible(el)) return;

    const inAttSec = isInsideAttachmentContainer(el);
    if (!inAttSec && isInsideSiteChrome(el)) return;

    const rawHrefAttr = (el.getAttribute('href') || '').trim();
    const resolvedHref =
      el.tagName === 'A' && rawHrefAttr && !/^javascript:/i.test(rawHrefAttr) && rawHrefAttr !== '#'
        ? el.href || ''
        : '';
    const onclickAttr = (el.getAttribute('onclick') || '').trim();
    const downloadAttr = (el.getAttribute('download') || '').trim();
    const text = (el.innerText || el.textContent || el.value || '').replace(/\s+/g, ' ').trim();
    const titleAttr = (el.getAttribute('title') || el.getAttribute('aria-label') || '').trim();

    const hasHttpHref = /^https?:\/\//i.test(resolvedHref);
    const hasJsAction = Boolean(onclickAttr) || /^javascript:/i.test(rawHrefAttr);

    if (!hasHttpHref && !hasJsAction && !downloadAttr) return;

    let matched = false;
    if (downloadAttr) matched = true;
    else if (hasHttpHref && fileExtRe.test(resolvedHref)) matched = true;
    else if (filenameInTextRe.test(text) || filenameInTextRe.test(titleAttr)) matched = true;
    else if (hasHttpHref && downloadHintRe.test(resolvedHref)) matched = true;
    else if (
      hasJsAction &&
      onclickDownloadRe.test(`${onclickAttr} ${rawHrefAttr}`) &&
      (inAttSec || /下載|附件|檔案|簡章|計畫|報名表|名冊/.test(`${text} ${titleAttr}`))
    ) {
      matched = true;
    } else if (
      inAttSec &&
      (hasHttpHref || hasJsAction) &&
      text.length >= 2 &&
      text.length <= 120 &&
      !/^(?:關閉|取消|返回|上一頁|下一頁|列印|登出|全部下載)$/.test(text)
    ) {
      matched = true;
    }

    if (!matched) return;

    // 關鍵修正：若元素帶有 onclick / javascript: 動作，強制以原按鈕點擊觸發（避免共用 href 被誤合併或下載錯檔）
    const kind = hasJsAction || !hasHttpHref ? 'click' : 'url';

    registerAttachment(el, {
      kind,
      href: hasHttpHref ? resolvedHref : '',
      rawLabel: text || titleAttr || '',
      downloadAttr,
      hasJsAction,
      inAttSec
    });
  });

  // 2. 掃描現代 SPA（Vue/React/Angular/jQuery）無 href/onclick 屬性但可點擊的檔名元素
  const spaEls = document.querySelectorAll('span, div, td, li');
  spaEls.forEach((el) => {
    if (el.children.length > 2) return;
    if (!isElementVisible(el)) return;
    if (isInsideSiteChrome(el)) return;

    const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
    if (!text || text.length > 140 || !filenameInTextRe.test(text)) return;

    const style = window.getComputedStyle(el);
    const inAttSec = isInsideAttachmentContainer(el);
    const looksClickable = style.cursor === 'pointer' || Boolean(el.closest('a, button, [role="button"]'));
    if (!looksClickable) return;

    const clickTarget = el.closest('a, button, [role="button"]') || el;
    registerAttachment(clickTarget, {
      kind: 'click',
      href: '',
      rawLabel: text,
      downloadAttr: '',
      hasJsAction: true,
      inAttSec
    });
  });

  const isPdfPage =
    document.contentType === 'application/pdf' ||
    /\.pdf(?:$|\?)/i.test(url) ||
    Boolean(document.querySelector('embed[type="application/pdf"], iframe[src*=".pdf"]'));

  return {
    isTopFrame,
    isFrameVisible,
    url,
    title,
    selection,
    text: mainText,
    hasOfficialMarkers,
    isPdfPage,
    links: links.slice(0, 30),
    attachments: attachments.slice(0, 40)
  };
}

/**
 * 在原公文／網頁框架中模擬點擊附件元素，觸發原生已認證下載（適用 onclick / SPA / POST 下載按鈕）
 * @param {string} attId
 */
export function clickAttachmentInFrame(attId) {
  const target = document.querySelector(`[data-nsps-att-id="${attId}"]`);
  if (!target) {
    return { ok: false, message: '找不到該附件按鈕（公文頁面可能已切換或重新整理）。' };
  }
  target.click();
  return { ok: true };
}

/**
 * 在原公文分頁內以已登入 Cookie 抓取附件二進位內容（用於嘗試自動帶入南新上傳欄位）
 * 檔案上限 15 MB，且自動阻擋被重導回 HTML 登入頁的回應。
 * @param {string} url
 * @param {string} fallbackName
 */
export async function fetchAttachmentInFrame(url, fallbackName = 'attachment') {
  const MAX_BYTES = 15 * 1024 * 1024;
  try {
    const resp = await fetch(url, { credentials: 'include' });
    if (!resp.ok) {
      return { ok: false, reason: `HTTP ${resp.status}` };
    }

    const contentType = (resp.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim();
    if (/^text\/html$/i.test(contentType) && !/\.html?$/i.test(fallbackName)) {
      return { ok: false, reason: '回應為網頁而非檔案（可能需要改用直接下載）' };
    }

    const buffer = await resp.arrayBuffer();
    if (buffer.byteLength === 0) {
      return { ok: false, reason: '檔案內容為空' };
    }
    if (buffer.byteLength > MAX_BYTES) {
      return { ok: false, reason: '檔案超過 15MB，建議改用批次下載後手動上傳' };
    }

    let finalName = fallbackName;
    const disp = resp.headers.get('content-disposition') || '';
    const utf8Match = disp.match(/filename\*\s*=\s*UTF-8''([^;\n]+)/i);
    const plainMatch = disp.match(/filename\s*=\s*"?([^";\n]+)"?/i);
    if (utf8Match?.[1]) {
      try {
        finalName = decodeURIComponent(utf8Match[1].trim());
      } catch {
        // Keep fallback
      }
    } else if (plainMatch?.[1] && !/^[?_\s]+$/.test(plainMatch[1])) {
      finalName = plainMatch[1].trim();
    }

    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    let binary = '';
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
    }
    const base64 = btoa(binary);

    return {
      ok: true,
      name: finalName,
      mimeType: contentType || 'application/octet-stream',
      size: buffer.byteLength,
      base64
    };
  } catch (err) {
    return { ok: false, reason: err?.message || '網路或權限限制' };
  }
}

/**
 * 過濾並彙整目前「可見且屬於當前公文」的附件清單，排除隱藏舊頁籤與全站說明手冊雜訊
 */
function collectRelevantAttachments(visibleFrames, bestFrame, tabId) {
  const mapFrameAttachments = (frame) => {
    const frameId = typeof frame.frameId === 'number' ? frame.frameId : 0;
    return (frame.attachments || [])
      .map((att) => {
        const name = inferFilenameFromUrlOrLabel(att.rawLabel, att.href, att.downloadAttr);
        return {
          id: `${frameId}:${att.attId}`,
          attId: att.attId,
          tabId,
          frameId,
          kind: att.kind || (att.href ? 'url' : 'click'),
          href: att.href || '',
          hasOnclick: Boolean(att.hasOnclick),
          inAttachmentSection: Boolean(att.inAttachmentSection),
          name,
          selected: true
        };
      })
      .filter((att) => att.inAttachmentSection || !isSystemChromeOrHelpAttachment(att.name, att.href));
  };

  // 1. 優先收集主公文框架的附件
  const bestAtts = bestFrame ? mapFrameAttachments(bestFrame) : [];

  // 2. 補充收集其他「可見且含明確附件區塊（或 URL 含 attach）」的子框架（避免抓到左側導覽選單框架）
  const extraAtts = [];
  for (const frame of visibleFrames) {
    if (frame === bestFrame) continue;
    const isLikelyMenuFrame = /(?:menu|nav|left|header|top|sidebar)/i.test(frame.url || '');
    if (isLikelyMenuFrame) continue;

    const frameAtts = mapFrameAttachments(frame);
    const hasExplicitAtts = frameAtts.some((a) => a.inAttachmentSection);
    const isLikelyAttachmentFrame = /(?:attach|\/att\b|attlist|附件)/i.test(
      `${frame.url || ''} ${frame.title || ''}`
    );
    if (hasExplicitAtts || isLikelyAttachmentFrame || bestAtts.length === 0) {
      extraAtts.push(...frameAtts);
    }
  }

  return dedupeAttachments([...bestAtts, ...extraAtts]);
}

/**
 * 合併多個 frame 的擷取結果：
 * 先排除隱藏的 iframe（避免 SPA 舊公文頁籤干擾），再依優先順序選取文字與附件。
 * @param {Array<object>} frameResults
 * @param {number | null} [tabId]
 */
export function selectBestFrameResult(frameResults = [], tabId = null) {
  const allValid = frameResults.filter(Boolean);
  if (allValid.length === 0) return null;

  // 過濾掉寬高為 0 的隱藏 iframe（若測試資料未帶 isFrameVisible 則視為可見）
  const visibleFrames = allValid.filter((f) => f.isFrameVisible !== false);
  const valid = visibleFrames.length > 0 ? visibleFrames : allValid;

  const topFrame = valid.find((f) => f.isTopFrame) || valid[0];

  // 1. 若任一可見 frame 有使用者選取文字，優先採用
  const withSelection = valid.find((f) => f.selection && f.selection.length >= 4);
  if (withSelection) {
    return {
      text: withSelection.selection,
      title: topFrame.title || withSelection.title,
      url: topFrame.url || withSelection.url,
      links: withSelection.links,
      attachments: collectRelevantAttachments(valid, withSelection, tabId),
      usedSelection: true,
      isPdfPage: withSelection.isPdfPage,
      frameCount: valid.length
    };
  }

  // 2. 若有含公文標記的可見 frame（常見於公文系統右側或彈出頁 iframe）
  const officialFrames = valid
    .filter((f) => f.hasOfficialMarkers)
    .sort((a, b) => (b.text?.length || 0) - (a.text?.length || 0));
  if (officialFrames.length > 0) {
    const best = officialFrames[0];
    return {
      text: best.text,
      title: topFrame.title || best.title,
      url: topFrame.url || best.url,
      links: best.links,
      attachments: collectRelevantAttachments(valid, best, tabId),
      usedSelection: false,
      isPdfPage: best.isPdfPage,
      frameCount: valid.length
    };
  }

  // 3. 否則選字數最多的可見 frame
  const sorted = [...valid].sort((a, b) => (b.text?.length || 0) - (a.text?.length || 0));
  const best = sorted[0];
  return {
    text: best.text || '',
    title: topFrame.title || best.title,
    url: topFrame.url || best.url,
    links: best.links || [],
    attachments: collectRelevantAttachments(valid, best, tabId),
    usedSelection: false,
    isPdfPage: valid.some((f) => f.isPdfPage),
    frameCount: valid.length
  };
}
