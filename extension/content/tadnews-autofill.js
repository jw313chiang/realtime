/**
 * 南新國小 XOOPS tadnews 發文表單自動填入腳本
 * 透過 chrome.scripting.executeScript({ world: 'MAIN', func: fillTadnewsForm, args: [payload] })
 * 執行於頁面主環境以存取 CKEditor / TinyMCE 實例與上傳欄位。
 * 安全保證：僅填入欄位與帶入附件，絕不自動送出表單。
 */
export function fillTadnewsForm(payload) {
  const { title = '', html = '', plainText = '', suggestedTag = '', files = [] } = payload || {};

  const result = {
    ok: false,
    filledTitle: false,
    filledContent: false,
    matchedTag: '',
    editorType: '',
    attachedCount: 0,
    attachNote: '',
    message: ''
  };

  const triggerEvents = (el) => {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };

  // 1. 填入標題欄位（tadnews 標準名稱為 news_title）
  const titleSelectors = [
    'input[name="news_title"]',
    '#news_title',
    'input[id*="news_title"]',
    'input[name="title"]',
    'input[placeholder*="標題"]'
  ];
  let titleInput = null;
  for (const sel of titleSelectors) {
    const el = document.querySelector(sel);
    if (el && el.offsetParent !== null) {
      titleInput = el;
      break;
    }
  }

  if (titleInput && title) {
    titleInput.focus();
    titleInput.value = title;
    triggerEvents(titleInput);
    result.filledTitle = true;
  }

  // 2. 嘗試自動選取前綴標籤（tadnews 標準為 prefix_tag）
  if (suggestedTag) {
    const tagSelect =
      document.querySelector('select[name="prefix_tag"]') ||
      document.querySelector('#prefix_tag') ||
      document.querySelector('select[id*="prefix"]');
    if (tagSelect) {
      const matchedOpt = Array.from(tagSelect.options).find(
        (opt) =>
          opt.text.trim() === suggestedTag ||
          opt.text.includes(suggestedTag) ||
          opt.value === suggestedTag
      );
      if (matchedOpt) {
        tagSelect.value = matchedOpt.value;
        triggerEvents(tagSelect);
        result.matchedTag = matchedOpt.text.trim();
      }
    }
  }

  // 3. 填入內文編輯器（優先 CKEditor 4 → CKEditor 5 → TinyMCE → CKEditor iframe → textarea）
  if (window.CKEDITOR && window.CKEDITOR.instances) {
    const instances = window.CKEDITOR.instances;
    const keys = Object.keys(instances);
    if (keys.length > 0) {
      const targetKey = keys.find((k) => /news_content|content/i.test(k)) || keys[0];
      const editor = instances[targetKey];
      if (editor && typeof editor.setData === 'function') {
        editor.setData(html || plainText);
        if (typeof editor.updateElement === 'function') {
          editor.updateElement();
        }
        result.filledContent = true;
        result.editorType = `CKEditor 4 (${targetKey})`;
      }
    }
  }

  if (!result.filledContent) {
    const ck5 = document.querySelector('.ck-editor__editable');
    if (ck5 && ck5.ckeditorInstance && typeof ck5.ckeditorInstance.setData === 'function') {
      ck5.ckeditorInstance.setData(html || plainText);
      result.filledContent = true;
      result.editorType = 'CKEditor 5';
    }
  }

  if (!result.filledContent && window.tinymce && window.tinymce.activeEditor) {
    window.tinymce.activeEditor.setContent(html || plainText);
    result.filledContent = true;
    result.editorType = 'TinyMCE';
  }

  if (!result.filledContent) {
    const editorIframe =
      document.querySelector('iframe.cke_wysiwyg_frame') ||
      document.querySelector('iframe[title*="Rich Text"], iframe[title*="編輯器"]');
    if (editorIframe) {
      try {
        const doc = editorIframe.contentDocument || editorIframe.contentWindow?.document;
        if (doc && doc.body) {
          doc.body.innerHTML = html || plainText;
          result.filledContent = true;
          result.editorType = 'WYSIWYG iframe';
        }
      } catch {
        // Cross-origin iframe ignored
      }
    }
  }

  if (!result.filledContent) {
    const textarea =
      document.querySelector('textarea[name="news_content"]') ||
      document.querySelector('#news_content') ||
      document.querySelector('textarea[name="content"]') ||
      document.querySelector('textarea');
    if (textarea) {
      textarea.value = html || plainText;
      triggerEvents(textarea);
      result.filledContent = true;
      result.editorType = 'textarea';
    }
  }

  // 4. 若有傳入抓取成功的附件檔案，透過 DataTransfer 嘗試自動帶入 tadnews 上傳欄（upfile[] / input[type="file"]）
  if (Array.isArray(files) && files.length > 0 && typeof DataTransfer === 'function') {
    const fileInputs = Array.from(
      document.querySelectorAll('input[type="file"][name*="upfile"], input[type="file"]')
    ).filter((input) => !input.disabled);

    if (fileInputs.length > 0) {
      try {
        const builtFiles = files.map((f) => {
          const bin = atob(f.base64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) {
            bytes[i] = bin.charCodeAt(i);
          }
          return new File([bytes], f.name || 'attachment', {
            type: f.mimeType || 'application/octet-stream'
          });
        });

        const multiInput = fileInputs.find((inp) => inp.multiple || /\[\]$/.test(inp.name || ''));
        if (multiInput) {
          const dt = new DataTransfer();
          builtFiles.forEach((file) => dt.items.add(file));
          multiInput.files = dt.files;
          triggerEvents(multiInput);
          result.attachedCount = builtFiles.length;
        } else {
          // 單檔上傳欄：依序填入可用的 input[type="file"]
          let count = 0;
          for (let i = 0; i < Math.min(fileInputs.length, builtFiles.length); i++) {
            const dt = new DataTransfer();
            dt.items.add(builtFiles[i]);
            fileInputs[i].files = dt.files;
            triggerEvents(fileInputs[i]);
            count++;
          }
          result.attachedCount = count;
          if (count < builtFiles.length) {
            result.attachNote = `此頁僅找到 ${count} 個單檔上傳欄，其餘請用批次下載後手動補傳`;
          }
        }
      } catch (err) {
        result.attachNote = `自動帶入上傳欄失敗（${err?.message || '瀏覽器限制'}），請改用批次下載後手動上傳`;
      }
    } else {
      result.attachNote = '此頁找不到檔案上傳欄位，請改用批次下載後手動上傳';
    }
  }

  result.ok = result.filledTitle || result.filledContent || result.attachedCount > 0;
  if (result.ok) {
    const parts = [];
    if (result.filledTitle) parts.push('標題');
    if (result.filledContent) parts.push(`內文（${result.editorType}）`);
    if (result.matchedTag) parts.push(`標籤「${result.matchedTag}」`);
    if (result.attachedCount > 0) parts.push(`${result.attachedCount} 個附件`);
    result.message = `已填入${parts.join('、')}！請檢查處室分類與附件後手動送出。${
      result.attachNote ? `（${result.attachNote}）` : ''
    }`;
  } else {
    result.message =
      '目前頁面找不到公佈欄發文表單。請先登入南新國小網站並開啟「發布文章 → 處室公告訊息」，或改用「一鍵複製」手動貼上。';
  }

  return result;
}
