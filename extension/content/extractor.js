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

  // 支援遍歷 Shadow DOM，避免新式元件框架把附件包在 shadowRoot 內
  const queryAllDeep = (selector, root = document) => {
    const out = [];
    const visit = (node) => {
      if (!node || !node.querySelectorAll) return;
      node.querySelectorAll(selector).forEach((el) => out.push(el));
      node.querySelectorAll('*').forEach((el) => {
        if (el.shadowRoot) visit(el.shadowRoot);
      });
    };
    visit(root);
    return out;
  };

  // 清除前一次掃描殘留的附件標記，避免在 SPA 同頁切換公文時點到舊元件
  queryAllDeep('[data-nsps-att-id]').forEach((node) => {
    node.removeAttribute('data-nsps-att-id');
  });

  const isElementVisible = (el) => {
    if (!el || !el.isConnected) return false;
    const style = window.getComputedStyle(el);
    if (!style || style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 || rect.height > 0 || el.getClientRects().length > 0;
  };

  const isInsideSiteChrome = (el) => {
    return Boolean(
      el.closest(
        'nav, header, footer, aside, [role="navigation"], [role="banner"], .navbar, .topbar, .sidebar, .side-menu, .left-menu, #menu, #nav, .footer'
      )
    );
  };

  const bodyText = document.body ? document.body.innerText || '' : '';

  // 專屬偵測：嘉義縣 /DocEditorHome 簽／稿／便簽／非電子文（紙本來文）編輯區結構化擷取，
  // 徹底排除左側資料夾選單、右側文稿總管與系統日曆等雜訊，避免抓不到或抓錯資料。
  const extractEdmsStructuredDocText = () => {
    const readVisibleField = (id) => {
      const el = document.getElementById(id);
      if (!el || !isElementVisible(el)) return '';
      return (el.innerText || el.value || '').replace(/\r/g, '').trim();
    };
    const subjectVal = readVisibleField('主旨');
    const descVal = readVisibleField('說明');
    const memoVal = readVisibleField('擬辦');
    const unsegVal = readVisibleField('不分段有項次');
    const attVal = readVisibleField('附件');
    const recipientVal = readVisibleField('受文者');
    const docDateVal = readVisibleField('發文日期');
    const docWordVal = readVisibleField('發文字號');

    if (!subjectVal && !descVal && !memoVal && !unsegVal) return '';

    const navText = document.getElementById('ctl00_mainNavigation')?.innerText || '';
    const navDocNo = navText.match(/文\s*號\s*[：:]?\s*(\d{6,14})/)?.[1] || '';

    const parts = [];
    if (recipientVal) parts.push(`受文者：${recipientVal}`);
    if (docDateVal) parts.push(`發文日期：${docDateVal}`);
    if (docWordVal) {
      parts.push(`發文字號：${docWordVal}`);
    } else if (navDocNo) {
      parts.push(`發文字號：${navDocNo}`);
    }
    if (attVal) parts.push(`附件：${attVal}`);
    if (subjectVal) parts.push(`主旨：${subjectVal}`);
    if (descVal) parts.push(`說明：\n${descVal}`);
    if (memoVal) parts.push(`擬辦：\n${memoVal}`);
    if (unsegVal && unsegVal !== memoVal) parts.push(unsegVal);
    return parts.join('\n').trim();
  };

  const structuredEdmsText = extractEdmsStructuredDocText();
  const hasOfficialMarkers =
    Boolean(structuredEdmsText) ||
    (/主\s*旨\s*[：:]/.test(bodyText) &&
      (/說\s*明\s*[：:]/.test(bodyText) || /發\s*文\s*字\s*號\s*[：:]/.test(bodyText)));

  let mainText = structuredEdmsText || '';
  let rootEl = document.body;

  const isEdmsEditorTop = /\/DocEditorHome(?:$|[/?#])/i.test(url);

  if (!mainText && !hasOfficialMarkers && isEdmsEditorTop) {
    // 非電子文（紙本來文）或預覽模式尚未開啟編輯區時：只取中間公文內容區，
    // 嚴格排除左側資料夾清單（含其他公文日期）、右側簽核／文稿總管、頂部選單與日曆雜訊。
    // 若頁面正停在「開新檔案（Editor_File_New.aspx）」且無實質公文特徵，回傳空字串觸發不能擷取提示。
    const hasVisibleNewFilePopup = Array.from(document.querySelectorAll('iframe[src*="Editor_File_New.aspx"]')).some(
      (f) => isElementVisible(f)
    );
    const edmsMainPane =
      document.getElementById('ctl00_MainContent_RadPane_Middle') ||
      document.getElementById('ctl00_MainContent_RadPane_EDOC') ||
      document.getElementById('ctl00_MainContent_RadPane_EditorMain') ||
      document.getElementById('Panel_editor');
    if (edmsMainPane && !hasVisibleNewFilePopup) {
      const clone = edmsMainPane.cloneNode(true);
      clone
        .querySelectorAll(
          'script, style, noscript, nav, footer, aside, .RadCalendar, .RadMenu, .RadToolBar, [id*="RadSlidingZone"], [id*="RadPane_Left"], [id*="rsp_Folder"], [id*="RadWindow"], [id*="DocNewControl"]'
        )
        .forEach((n) => n.remove());
      const paneText = (clone.innerText || clone.textContent || '').trim();
      const strippedChrome = paneText
        .replace(/簽稿\(本文\)|簽稿會核單|批核紀錄|清稿|目前簽稿|所有簽稿|文稿總管|簽核紀錄|檔案|簽稿|發文/g, '')
        .replace(/\s+/g, '');
      const hasDocFeature = /主\s*旨|說\s*明|來\s*文|發\s*文|受\s*文\s*者|擬\s*辦|查\s*照|函/.test(paneText);
      if (strippedChrome.length >= 12 && hasDocFeature) {
        mainText = paneText;
      }
    }
  }

  if (!mainText && !hasOfficialMarkers && !isEdmsEditorTop) {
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

  if (!mainText && rootEl && !isEdmsEditorTop) {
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

  // 偵測可下載附件（涵蓋檔案網址、動態下載連結、onclick、無 href/onclick 的前端事件按鈕、表格同列下載圖示）
  const fileExtRe =
    /\.(?:pdf|docx?|xlsx?|pptx?|odt|ods|odp|zip|rar|7z|jpe?g|png|gif|tiff?|csv|txt|rtf|mp4|mp3|di)(?:$|[?#])/i;
  const filenameInTextRe =
    /([^\s\\/:*?"<>|()（）[\]【】]{1,120}\.(?:pdf|docx?|xlsx?|pptx?|odt|ods|odp|zip|rar|7z|jpe?g|png|gif|tiff?|csv|txt|rtf|mp4|mp3|di))/i;
  const downloadHintRe =
    /(?:\/download\b|download\.(?:aspx|php|jsp|do)|getfile|getatt|downfile|downloadfile|attach(?:ment)?|file_sn=|op=tufdl|att_id=|fileid=|act=download|viewfile|openatt)/i;
  const onclickDownloadRe =
    /(?:download|downfile|getfile|getatt|attach|openfile|openatt|viewatt|showatt|viewfile|showfile|docfile|dlfile|filedown|__dopostback)/i;
  const nonAttachmentBtnRe =
    /^(?:關閉|取消|返回|上一頁|下一頁|列印|登出|登入|查詢|搜尋|確定|確認|儲存|送出|新增|刪除|編輯|修改|簽核|陳核|決行|退文|轉寄|收文|發文|全部下載|打包下載|整批下載|下載全部|操作手冊)$/;

  const isInsideAttachmentContainer = (el) => {
    let node = el.parentElement;
    let depth = 0;
    while (node && depth < 7) {
      const idClass = `${node.id || ''} ${typeof node.className === 'string' ? node.className : ''}`;
      if (
        /attach|attlist|upfile|file-list|filelist|doc-file|download-list|append|enclosure|_att\b|att_|radgrid.*att|radlistbox.*att/i.test(
          idClass
        )
      ) {
        return true;
      }
      if (node.tagName === 'TR' || node.tagName === 'LI' || node.tagName === 'SECTION' || node.tagName === 'DIV' || node.tagName === 'TABLE') {
        const headingText = (node.innerText || '').slice(0, 120);
        if (/(?:^|\n|\s)(?:參考)?附\s*件\s*[：:\n]|附件清單|附件下載|附件檔案|下載檔案|相關檔案/.test(headingText)) {
          return true;
        }
      }
      node = node.parentElement;
      depth++;
    }
    return false;
  };

  // 若按鈕本身只有「下載」或圖示，嘗試從同一列（tr / li / .row）抓出對應檔名
  const findRowFilename = (el) => {
    const row = el.closest('tr, li, .row, [class*="item"], [class*="file"], [class*="attach"]');
    if (!row) return '';
    const rowText = (row.innerText || '').replace(/\s+/g, ' ').trim();
    if (rowText.length > 400) return '';
    const m = rowText.match(filenameInTextRe);
    return m ? m[1] : '';
  };

  const attachments = [];
  const seenAttKeys = new Set();
  const taggedElements = new Set();
  let attCounter = 1;

  const registerAttachment = (
    el,
    { kind, href, rawLabel, downloadAttr, hasJsAction, inAttSec, selected = true }
  ) => {
    // 排除公文系統內建的「操作手冊／使用手冊」連結
    if (/操作手冊|使用手冊|說明手冊/.test(`${rawLabel || ''} ${href || ''}`)) return;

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
      inAttachmentSection: inAttSec,
      selected
    });
  };

  // 0. 專屬偵測：Future 文書處理系統右側「文稿總管」Telerik RadTreeView 附件節點（如 附件1、參考附件、本文pdf）
  const docManageTrees = queryAllDeep(
    '[id*="RadTreeView_Manage"], [id*="ucDoc_Manage"] .RadTreeView, .RadTreeView'
  );
  docManageTrees.forEach((tree) => {
    tree.querySelectorAll('.rtIn').forEach((rtIn) => {
      const textEl = rtIn.querySelector('.rtText') || rtIn;
      const imgEl = rtIn.querySelector('img.rtImg');
      const label = (textEl.innerText || textEl.textContent || '').replace(/\s+/g, ' ').trim();
      const imgSrc = imgEl?.getAttribute('src') || '';
      if (!label) return;

      // 略過樹狀父層分類節點（公文文號、來文、簽核紀錄等）
      if (/^(?:公文文號|來文[：:]|簽核紀錄|文稿總管|主辦公文|單位批核)/.test(label)) return;

      const isAttByIcon = /AttFile|RefAtt|Attach/i.test(imgSrc);
      const isAttByText = /^(?:參考)?附\s*件\s*\d*/.test(label) || filenameInTextRe.test(label);
      const isDocPdf = /^本文\s*pdf$/i.test(label) || /Doc_Pdf|MainDoc/i.test(imgSrc);

      if (!isAttByIcon && !isAttByText && !isDocPdf) return;

      registerAttachment(textEl, {
        kind: 'click',
        href: '',
        rawLabel: label,
        downloadAttr: '',
        hasJsAction: true,
        inAttSec: true,
        // 附件與參考附件預設勾選；「本文pdf」一併列出但預設不勾選，需要時可手動勾或單點下載
        selected: !isDocPdf
      });
    });
  });

  // 0.5 專屬偵測：非「開新檔案範本視窗（Editor_File_New.aspx）」之 Telerik 下載圖示（.rbDownload）
  const isNewFileTemplatePopup = /Editor_File_New\.aspx/i.test(url);
  if (!isNewFileTemplatePopup) {
    const rbDownloadIcons = queryAllDeep('.rbDownload, .rbPrimaryIcon.rbDownload');
    rbDownloadIcons.forEach((iconEl, idx) => {
      if (!isElementVisible(iconEl)) return;
      const clickTarget =
        iconEl.closest('button, a, .RadButton, [role="button"], input[type="button"], input[type="submit"]') ||
        iconEl;
      const row = clickTarget.closest('tr, li, .rgRow, .rgAltRow, .rlvI, .rlvA, .row, [class*="item"]');
      let label = findRowFilename(clickTarget);
      if (!label && row) {
        const cellTexts = Array.from(row.querySelectorAll('td, span, div, a, label'))
          .filter((c) => c.children.length === 0 && !c.contains(clickTarget))
          .map((c) => (c.innerText || c.textContent || '').replace(/\s+/g, ' ').trim())
          .filter((t) => t && t.length >= 2 && t.length <= 120 && !/^(?:下載|刪除|預覽|編輯|序號|\d+)$/.test(t));
        label = cellTexts.find((t) => filenameInTextRe.test(t)) || cellTexts[0] || '';
      }
      registerAttachment(clickTarget, {
        kind: 'click',
        href: '',
        rawLabel: label || `公文附件_${idx + 1}`,
        downloadAttr: '',
        hasJsAction: true,
        inAttSec: true,
        selected: true
      });
    });
  }

  // 1. 掃描所有互動按鈕與連結（含無 href / 無 inline onclick 的 Vue/React/Angular/jQuery 按鈕）
  const clickableEls = queryAllDeep(
    'a, button, input[type="button"], input[type="submit"], input[type="image"], [onclick], [role="button"], img[onclick]'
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
    const titleAttr = (el.getAttribute('title') || el.getAttribute('aria-label') || el.getAttribute('alt') || '').trim();
    const classStr = typeof el.className === 'string' ? el.className : '';
    const innerHtmlHint = `${classStr} ${el.innerHTML?.slice(0, 160) || ''}`;

    const hasHttpHref = /^https?:\/\//i.test(resolvedHref);
    const hasJsAction = Boolean(onclickAttr) || /^javascript:/i.test(rawHrefAttr) || rawHrefAttr === '#';
    const isNativeButton =
      el.tagName === 'BUTTON' ||
      el.tagName === 'A' ||
      el.tagName === 'INPUT' ||
      el.getAttribute('role') === 'button';

    if (!hasHttpHref && !hasJsAction && !downloadAttr && !isNativeButton) return;

    const rowFilename = findRowFilename(el);
    const isDownloadIconOrText =
      /^下載$|下載附件|下載檔案|download/i.test(`${text} ${titleAttr}`) ||
      /(?:rbDownload|fa-download|icon-download|bi-download|mdi-download|btn-download|download\.png|download\.gif|download\.svg)/i.test(
        innerHtmlHint
      );

    let matched = false;
    let labelToUse = text || titleAttr || '';

    if (downloadAttr) {
      matched = true;
    } else if (hasHttpHref && fileExtRe.test(resolvedHref)) {
      matched = true;
    } else if (filenameInTextRe.test(text) || filenameInTextRe.test(titleAttr)) {
      matched = true;
    } else if (hasHttpHref && downloadHintRe.test(resolvedHref)) {
      matched = true;
    } else if (isDownloadIconOrText && rowFilename) {
      // 表格同列有檔名（如 <td>實施計畫.pdf</td><td><button>下載</button></td>）
      matched = true;
      labelToUse = rowFilename;
    } else if (
      hasJsAction &&
      onclickDownloadRe.test(`${onclickAttr} ${rawHrefAttr}`) &&
      (inAttSec || rowFilename || /下載|附件|檔案|簡章|計畫|報名表|名冊/.test(`${text} ${titleAttr}`))
    ) {
      matched = true;
      if (!filenameInTextRe.test(labelToUse) && rowFilename) labelToUse = rowFilename;
    } else if (
      inAttSec &&
      isNativeButton &&
      ((labelToUse.length >= 2 && labelToUse.length <= 120 && !nonAttachmentBtnRe.test(labelToUse)) || rowFilename)
    ) {
      matched = true;
      if (!filenameInTextRe.test(labelToUse) && rowFilename) labelToUse = rowFilename;
    }

    if (!matched) return;
    if (!labelToUse && rowFilename) labelToUse = rowFilename;

    const kind = hasHttpHref && !hasJsAction ? 'url' : 'click';

    registerAttachment(el, {
      kind,
      href: hasHttpHref ? resolvedHref : '',
      rawLabel: labelToUse || '公文附件',
      downloadAttr,
      hasJsAction: kind === 'click',
      inAttSec: inAttSec || Boolean(rowFilename)
    });
  });

  // 2. 掃描現代 SPA（Vue/React/Angular/jQuery）任何包含明確檔名的元素
  const spaEls = queryAllDeep('span, div, td, li, p, label');
  spaEls.forEach((el) => {
    if (el.children.length > 2) return;
    if (!isElementVisible(el)) return;
    if (isInsideSiteChrome(el)) return;

    const text = (el.innerText || '').replace(/\s+/g, ' ').trim();
    if (!text || text.length > 140 || !filenameInTextRe.test(text)) return;

    const style = window.getComputedStyle(el);
    const inAttSec = isInsideAttachmentContainer(el);
    const ancestorClickable = el.closest('a, button, [role="button"], [onclick], [ondblclick]');
    const looksClickable =
      style.cursor === 'pointer' || Boolean(ancestorClickable) || el.hasAttribute('tabindex');

    let clickTarget = ancestorClickable || (looksClickable ? el : null);

    // 若檔名本身是純文字儲存格（如 <td>實施計畫.pdf</td>），改找同一列的可點擊下載按鈕或連結
    if (!clickTarget && inAttSec) {
      const row = el.closest('tr, li, .row, [class*="item"], [class*="file"], [class*="attach"]');
      if (row) {
        const rowClickable = Array.from(
          row.querySelectorAll(
            'a, button, input[type="button"], input[type="submit"], input[type="image"], [onclick], [ondblclick], [role="button"], img'
          )
        ).find((cand) => {
          if (!isElementVisible(cand)) return false;
          if (cand.tagName === 'IMG') {
            return (
              Boolean(cand.getAttribute('onclick')) ||
              window.getComputedStyle(cand).cursor === 'pointer' ||
              /download|down|file|pdf|doc/i.test(`${cand.src || ''} ${cand.alt || ''} ${cand.title || ''}`)
            );
          }
          const ct = (cand.innerText || cand.value || '').trim();
          return !nonAttachmentBtnRe.test(ct);
        });
        if (rowClickable) {
          clickTarget = rowClickable;
        }
      }
    }

    if (!clickTarget) return;

    const rawHref = (clickTarget.getAttribute?.('href') || '').trim();
    const resolvedHref =
      clickTarget.tagName === 'A' && rawHref && !/^javascript:/i.test(rawHref) && rawHref !== '#'
        ? clickTarget.href || ''
        : '';
    const hasHttpHref = /^https?:\/\//i.test(resolvedHref);
    const hasJsAction =
      Boolean(clickTarget.getAttribute?.('onclick')) ||
      Boolean(clickTarget.getAttribute?.('ondblclick')) ||
      /^javascript:/i.test(rawHref) ||
      rawHref === '#';

    registerAttachment(clickTarget, {
      kind: hasHttpHref && !hasJsAction ? 'url' : 'click',
      href: hasHttpHref ? resolvedHref : '',
      rawLabel: text,
      downloadAttr: (clickTarget.getAttribute?.('download') || '').trim(),
      hasJsAction: !hasHttpHref || hasJsAction,
      inAttSec
    });
  });

  const isPdfPage =
    document.contentType === 'application/pdf' ||
    /\.pdf(?:$|\?)/i.test(url) ||
    Boolean(document.querySelector('embed[type="application/pdf"], iframe[src*=".pdf"]'));

  const navDocText = [
    document.getElementById('ctl00_mainNavigation')?.innerText || document.getElementById('ctl00_mainNavigation')?.textContent || '',
    document.getElementById('ctl00_MainContent_ucDoc_Manage_RadTreeView_Manage')?.textContent || ''
  ].join(' ');
  const navDocNo =
    navDocText.match(/(?:公文)?文\s*號\s*[：:]?\s*(\d{6,14})/)?.[1] || '';

  return {
    isTopFrame,
    isFrameVisible,
    url,
    title,
    navDocNo,
    selection,
    text: mainText,
    hasOfficialMarkers,
    isPdfPage,
    links: links.slice(0, 30),
    attachments: attachments.slice(0, 40)
  };
}

/**
 * 產生去敏後的附件區 DOM 結構快照（僅保留 HTML 標籤、class、屬性名稱與簡短標籤文字，絕不含公文內文個資），
 * 供承辦人一鍵複製回報以精準微調特殊公文系統的附件偵測規則。
 */
export function inspectAttachmentStructureInFrame() {
  const isVisible = window.innerWidth > 0 && window.innerHeight > 0;
  const snippets = [];
  const seen = new Set();

  const isElVisible = (el) => {
    const st = window.getComputedStyle(el);
    if (!st || st.display === 'none' || st.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 || r.height > 0;
  };

  const serializeShallow = (el) => {
    const tag = el.tagName.toLowerCase();
    const attrs = [`vis=${isElVisible(el)}`];
    for (const name of ['data-nsps-att-id', 'id', 'class', 'name', 'type', 'role', 'download', 'title', 'aria-label', 'alt']) {
      const v = el.getAttribute(name);
      if (v) attrs.push(`${name}="${v.slice(0, 60)}"`);
    }
    const href = el.getAttribute('href');
    if (href) {
      const maskedHref = href.replace(/=[^&]+/g, '=***').slice(0, 90);
      attrs.push(`href="${maskedHref}"`);
    }
    const src = el.getAttribute('src');
    if (src && (tag === 'img' || tag === 'iframe')) {
      attrs.push(`src="${src.split('?')[0].slice(-60)}"`);
    }
    const onclick = el.getAttribute('onclick');
    if (onclick) {
      const maskedOnclick = onclick.replace(/'[^']*'/g, "'***'").replace(/"[^"]*"/g, '"***"').slice(0, 90);
      attrs.push(`onclick="${maskedOnclick}"`);
    }
    const ondblclick = el.getAttribute('ondblclick');
    if (ondblclick) {
      const maskedDbl = ondblclick.replace(/'[^']*'/g, "'***'").replace(/"[^"]*"/g, '"***"').slice(0, 90);
      attrs.push(`ondblclick="${maskedDbl}"`);
    }
    const style = window.getComputedStyle(el);
    if (style?.cursor === 'pointer') attrs.push('cursor=pointer');
    const text = (el.innerText || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 50);
    return `<${tag} ${attrs.join(' ')}>${text}</${tag}>`;
  };

  const pushEl = (el, prefix = '') => {
    if (!el || snippets.length >= 80) return;
    const line = `${prefix}${serializeShallow(el)}`;
    if (!seen.has(line)) {
      seen.add(line);
      snippets.push(line);
    }
  };

  // 1. 列出所有可見 iframe
  document.querySelectorAll('iframe').forEach((f) => {
    if (isElVisible(f)) pushEl(f, 'IFRAME: ');
  });

  // 2. 掃描整個頁面目前「真正可見（vis=true）」的互動元素與附件檔名（略過隱藏的 DocNewControl 範本區）
  const root = document.body;
  if (root) {
    root
      .querySelectorAll(
        'a, button, input[type="button"], input[type="submit"], input[type="image"], img, [onclick], [ondblclick], [role="button"], li, span, td, div'
      )
      .forEach((el) => {
        if (snippets.length >= 80) return;
        if (!isElVisible(el)) return;
        if (el.id && /DocNewControl/i.test(el.id)) return;
        if (el.closest?.('[id*="DocNewControl"]')) return;

        const tag = el.tagName;
        const isContainerTag = tag === 'DIV' || tag === 'TD' || tag === 'LI' || tag === 'SPAN';
        if (isContainerTag && el.children.length > 3) return;

        const text = (el.innerText || el.value || '').replace(/\s+/g, ' ').trim();
        if (text.length > 100) return;

        const idCls = `${el.id || ''} ${typeof el.className === 'string' ? el.className : ''}`;
        const attrMeta = `${idCls} ${el.getAttribute('href') || ''} ${el.getAttribute('onclick') || ''} ${el.getAttribute('ondblclick') || ''} ${el.getAttribute('title') || ''} ${el.getAttribute('alt') || ''} ${el.getAttribute('src') || ''}`;
        const isPointer = window.getComputedStyle(el)?.cursor === 'pointer';

        const hitByText =
          /\.(?:pdf|docx?|xlsx?|pptx?|odt|ods|zip|rar|7z|jpg|jpeg|png|di)\b/i.test(text) ||
          /附\s*件|下載|檔案|另存/.test(text);
        const hitByAttr =
          el.hasAttribute('data-nsps-att-id') ||
          /attach|attfile|attlist|upfile|download|getfile|docfile|downfile/i.test(attrMeta);

        if (hitByText || (hitByAttr && (isPointer || !isContainerTag))) {
          pushEl(el, `${isPointer ? 'PTR' : 'VIS'}: `);
          if (hitByText && el.parentElement && el.parentElement.children.length <= 6 && el.parentElement.tagName !== 'BODY') {
            pushEl(el.parentElement, '  PARENT: ');
          }
        }
      });
  }

  return {
    isVisible,
    host: window.location.host || '',
    path: window.location.pathname || '',
    snippets
  };
}

/**
 * 在原公文／網頁主環境（MAIN world）觸發附件下載點擊
 * 同時相容原生 click()、javascript: href、ASP.NET __doPostBack、Vue/React/jQuery 與 ondblclick。
 * @param {string} attId
 */
export function clickAttachmentInFrame(attId) {
  const findDeep = (root = document) => {
    const direct = root.querySelector(`[data-nsps-att-id="${attId}"]`);
    if (direct) return direct;
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) {
        const found = findDeep(el.shadowRoot);
        if (found) return found;
      }
    }
    return null;
  };

  const target = findDeep();
  if (!target) {
    return { ok: false, message: '找不到該附件按鈕（公文頁面可能已切換或重新整理）。' };
  }

  try {
    target.scrollIntoView?.({ block: 'nearest' });
    const mouseOpts = { bubbles: true, cancelable: true, view: window, button: 0 };
    target.dispatchEvent(new MouseEvent('mouseover', mouseOpts));
    target.dispatchEvent(new MouseEvent('mousedown', mouseOpts));
    target.dispatchEvent(new MouseEvent('mouseup', mouseOpts));

    if (typeof target.click === 'function') {
      target.click();
    } else {
      target.dispatchEvent(new MouseEvent('click', mouseOpts));
    }

    if (target.getAttribute?.('ondblclick')) {
      target.dispatchEvent(new MouseEvent('dblclick', mouseOpts));
    }

    return {
      ok: true,
      tag: target.tagName.toLowerCase(),
      hasHref: Boolean(target.getAttribute?.('href')),
      hasOnclick: Boolean(target.getAttribute?.('onclick'))
    };
  } catch (err) {
    return { ok: false, message: err?.message || '點擊觸發失敗' };
  }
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
          selected: att.selected !== false
        };
      })
      .filter((att) => att.inAttachmentSection || !isSystemChromeOrHelpAttachment(att.name, att.href));
  };

  const bestAtts = bestFrame ? mapFrameAttachments(bestFrame) : [];

  const extraAtts = [];
  for (const frame of visibleFrames) {
    if (frame === bestFrame) continue;
    // 排除左側選單框架與「開新檔案空白範本彈窗（Editor_File_New.aspx）」
    const isLikelyMenuFrame = /(?:menu|nav|left|header|top|sidebar|Editor_File_New\.aspx)/i.test(frame.url || '');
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

  const visibleFrames = allValid.filter(
    (f) => f.isFrameVisible !== false && !/Editor_File_New\.aspx/i.test(f.url || '')
  );
  const valid = visibleFrames.length > 0 ? visibleFrames : allValid;

  const topFrame = valid.find((f) => f.isTopFrame) || valid[0];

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
