/**
 * 網頁／公文內容擷取函式
 * 此函式會透過 chrome.scripting.executeScript(..., allFrames: true) 注入至目標分頁的所有 frame 中執行。
 * 注意：函式本體必須自給自足，不可依賴外部模組變數。
 */
export function extractFrameContent() {
  const selection = window.getSelection ? window.getSelection().toString().trim() : '';
  const url = window.location.href || '';
  const title = document.title || '';
  const isTopFrame = window === window.top;

  // 取得較乾淨的內文：若是公文系統（通常由表格與文字組成）優先保留完整表格文字；一般網頁優先擷取主要文章容器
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
      document.querySelector('.tadnews_content, #tadnews_content, .news_content, .article-content, .post-content, .entry-content')
    ].filter(Boolean);

    const best = candidates.find((el) => (el.innerText || '').trim().length >= 80);
    if (best) {
      rootEl = best;
    }
  }

  if (rootEl) {
    if (hasOfficialMarkers) {
      // 公文頁面直接取 innerText，避免過度刪除表格內欄位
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

  // 擷取頁面中有意義的超連結（排除錨點、javascript 與導覽列雜訊）
  const links = [];
  const seenHref = new Set();
  const anchorScope = rootEl || document;
  anchorScope.querySelectorAll('a[href]').forEach((a) => {
    const href = a.href || '';
    if (!/^https?:\/\//i.test(href)) return;
    if (href === url || href.startsWith(`${url}#`)) return;
    if (seenHref.has(href)) return;
    const text = (a.innerText || a.textContent || '').replace(/\s+/g, ' ').trim();
    if (!text || text.length < 2 || text.length > 120) return;
    seenHref.add(href);
    links.push({ text, href });
  });

  // 偵測是否為內嵌 PDF 檢視器
  const isPdfPage =
    document.contentType === 'application/pdf' ||
    /\.pdf(?:$|\?)/i.test(url) ||
    Boolean(document.querySelector('embed[type="application/pdf"], iframe[src*=".pdf"]'));

  return {
    isTopFrame,
    url,
    title,
    selection,
    text: mainText,
    hasOfficialMarkers,
    isPdfPage,
    links: links.slice(0, 30)
  };
}

/**
 * 合併多個 frame 的擷取結果：
 * 優先順序：使用者反白選取文字 > 含公文特徵的 frame > 內容最長的有效 frame
 * @param {Array<object>} frameResults
 */
export function selectBestFrameResult(frameResults = []) {
  const valid = frameResults.filter(Boolean);
  if (valid.length === 0) return null;

  const topFrame = valid.find((f) => f.isTopFrame) || valid[0];

  // 1. 若任一 frame 有使用者選取文字，優先採用
  const withSelection = valid.find((f) => f.selection && f.selection.length >= 4);
  if (withSelection) {
    return {
      text: withSelection.selection,
      title: topFrame.title || withSelection.title,
      url: topFrame.url || withSelection.url,
      links: withSelection.links,
      usedSelection: true,
      isPdfPage: withSelection.isPdfPage,
      frameCount: valid.length
    };
  }

  // 2. 若有含公文標記的 frame（常見於公文系統右側 iframe）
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
      usedSelection: false,
      isPdfPage: best.isPdfPage,
      frameCount: valid.length
    };
  }

  // 3. 否則選字數最多的 frame
  const sorted = [...valid].sort((a, b) => (b.text?.length || 0) - (a.text?.length || 0));
  const best = sorted[0];
  return {
    text: best.text || '',
    title: topFrame.title || best.title,
    url: topFrame.url || best.url,
    links: best.links || [],
    usedSelection: false,
    isPdfPage: valid.some((f) => f.isPdfPage),
    frameCount: valid.length
  };
}
