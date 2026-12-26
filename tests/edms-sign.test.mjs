import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const MANIFEST_PATH = path.join(rootDir, 'extension/manifest.json');
const MAIN_SCRIPT_PATH = path.join(rootDir, 'extension/content/edms-sign-main.js');
const PANEL_SCRIPT_PATH = path.join(rootDir, 'extension/content/edms-sign-panel.js');

const FORBIDDEN_CDN_RE =
  /(?:cdn\.tailwindcss|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare|fonts\.googleapis|fonts\.gstatic|esm\.sh|gstatic\.com\/antigravity|https?:\/\/(?!edmscloud\.cyhg\.gov\.tw))/i;

test('manifest 靜態合規：content_scripts 網域嚴格限定、雙世界配置正確且未加入 debugger 權限', () => {
  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));

  assert.ok(Array.isArray(manifest.permissions), 'manifest 應有 permissions');
  assert.equal(manifest.permissions.includes('debugger'), false, '不可加入 debugger 權限');
  assert.equal(manifest.permissions.includes('cookies'), false, '不可加入 cookies 權限');

  assert.ok(Array.isArray(manifest.host_permissions), 'manifest 應有 host_permissions');
  assert.ok(
    manifest.host_permissions.includes('https://edmscloud.cyhg.gov.tw/*'),
    'host_permissions 應加入 https://edmscloud.cyhg.gov.tw/*'
  );
  // 除了既有的 <all_urls> 與嘉義縣 EDMS/ODIS 網域外，不可擴大加入其他網域
  const allowedHosts = new Set([
    '<all_urls>',
    'https://edmscloud.cyhg.gov.tw/*',
    'https://odiscloud.cyhg.gov.tw/*'
  ]);
  const extraHosts = manifest.host_permissions.filter((h) => !allowedHosts.has(h));
  assert.deepEqual(extraHosts, [], 'host_permissions 不可擴大加入其他網域');

  assert.ok(Array.isArray(manifest.content_scripts), 'manifest 應宣告 content_scripts');
  const edmsEntries = manifest.content_scripts.filter((cs) =>
    cs.js?.some((f) => f.includes('edms-sign-'))
  );
  assert.equal(edmsEntries.length, 2, '應有 MAIN 與 ISOLATED 兩組 EDMS 簽辦 content_scripts');

  for (const cs of edmsEntries) {
    assert.deepEqual(
      cs.matches,
      ['https://edmscloud.cyhg.gov.tw/DocEditorHome*'],
      'EDMS content_scripts matches 應嚴格限定為嘉義縣公文編輯器 /DocEditorHome*'
    );
    assert.ok(Array.isArray(cs.js) && cs.js.length === 1);
    const absScript = path.join(rootDir, 'extension', cs.js[0]);
    assert.equal(fs.existsSync(absScript), true, `注入腳本檔案應存在：${cs.js[0]}`);
  }

  const mainEntry = edmsEntries.find((c) => c.world === 'MAIN');
  const panelEntry = edmsEntries.find((c) => c.world === 'ISOLATED' || !c.world);
  assert.ok(mainEntry, '應有 MAIN world 腳本');
  assert.ok(panelEntry, '應有 ISOLATED world 面板腳本');
  assert.equal(mainEntry.js[0], 'content/edms-sign-main.js');
  assert.equal(panelEntry.js[0], 'content/edms-sign-panel.js');

  if (Array.isArray(manifest.web_accessible_resources)) {
    const signWar = manifest.web_accessible_resources.find((w) =>
      w.resources?.includes('lib/sign-templates.js')
    );
    assert.ok(signWar, '應開放 lib/sign-templates.js 給編輯器頁面');
    assert.deepEqual(
      signWar.matches,
      ['https://edmscloud.cyhg.gov.tw/*'],
      'sign-templates web_accessible_resources matches 應嚴格限定為 edmscloud.cyhg.gov.tw'
    );
  }
});

test('注入腳本靜態合規：保留 MIT 署名、零 CDN、不連網、絕無自動送出／點擊／憑證存取呼叫', () => {
  const scripts = [
    ['edms-sign-main.js', fs.readFileSync(MAIN_SCRIPT_PATH, 'utf8')],
    ['edms-sign-panel.js', fs.readFileSync(PANEL_SCRIPT_PATH, 'utf8')]
  ];

  for (const [name, src] of scripts) {
    // 授權與署名
    assert.match(src, /cagoooo\/tw-school-gongwen-autofill/, `${name} 應保留原作者署名`);
    assert.match(src, /MIT License/i, `${name} 應保留 MIT 授權聲明`);

    // 零外部 CDN 與不連網
    assert.doesNotMatch(src, FORBIDDEN_CDN_RE, `${name} 不得引用任何外部 CDN 或外部網址`);
    assert.doesNotMatch(src, /\bfetch\s*\(/, `${name} 不得呼叫 fetch 連網`);
    assert.doesNotMatch(src, /\bXMLHttpRequest\b/, `${name} 不得使用 XMLHttpRequest`);
    assert.doesNotMatch(src, /\bsendBeacon\s*\(/, `${name} 不得呼叫 sendBeacon`);
    assert.doesNotMatch(src, /\bWebSocket\b/, `${name} 不得建立 WebSocket`);

    // 禁止任何自動送出、儲存、簽章、點擊按鈕或存取 Cookie
    assert.doesNotMatch(src, /\.submit\s*\(/, `${name} 不得呼叫 form.submit()`);
    assert.doesNotMatch(src, /\.requestSubmit\s*\(/, `${name} 不得呼叫 requestSubmit()`);
    assert.doesNotMatch(src, /\b__doPostBack\s*\(/, `${name} 不得呼叫 ASP.NET __doPostBack`);
    assert.doesNotMatch(src, /\.click\s*\(/, `${name} 不得自動呼叫 .click()（防止誤觸儲存／傳送／簽章）`);
    assert.doesNotMatch(src, /\bdocument\.cookie\b/, `${name} 不得讀取 document.cookie`);
  }

  // 面板應具備簽辦範本按鈕、欄位診斷按鈕、「未找到：」、會辦單位勾選與個人檔號對照表
  const panelSrc = scripts[1][1];
  assert.ok(panelSrc.includes('nsps-edms-sign-fab') && panelSrc.includes('簽辦範本'), '面板應包含「簽辦範本」浮動按鈕');
  assert.ok(panelSrc.includes('btn-diagnose') && panelSrc.includes('欄位診斷'), '面板應包含「欄位診斷」按鈕');
  assert.ok(panelSrc.includes('未找到：'), '面板應包含「未找到：」欄位缺失提示');
  assert.ok(panelSrc.includes('會辦單位快速勾選'), '面板應包含會辦單位快速勾選區塊');
  assert.ok(panelSrc.includes('個人檔號對照表'), '面板應包含個人檔號對照表設定區塊');
  assert.ok(panelSrc.includes('覆蓋原內容') && panelSrc.includes('附加於後方'), '面板應包含既有內容覆蓋／附加／取消確認按鈕');
  assert.ok(panelSrc.includes('tpl-preview-text'), '面板應包含會辦代入後擬辦預覽區塊');
});

/**
 * 在 Node VM 沙箱載入 edms-sign-main.js 並回傳模擬發送 postMessage 的呼叫器
 */
function loadMainScriptInSandbox({
  telerikMap = {},
  domElements = [],
  childIframes = [],
  hostname = 'edmscloud.cyhg.gov.tw',
  pathname = '/DocEditorHome'
} = {}) {
  const listeners = [];
  const replies = [];

  const mockDoc = {
    body: { innerText: '主旨：115學年度數位閱讀研習計畫\n承辦人：王小明' },
    createElement(tag) {
      return { tagName: String(tag).toUpperCase(), nodeType: 1, childNodes: [] };
    },
    createTextNode(val) {
      return { nodeType: 3, nodeValue: String(val) };
    },
    getElementById(id) {
      return domElements.find((e) => e.id === id) || null;
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const parts = sel.split(',').map((s) => s.trim());
      const out = [];
      if (parts.includes('iframe') || parts.includes('frame')) {
        out.push(...childIframes);
      }
      for (const el of domElements) {
        const hit = parts.some((p) => {
          if (p === 'iframe' || p === 'frame') return false;
          if (p === 'textarea') return el.tagName === 'TEXTAREA';
          if (p === 'select') return el.tagName === 'SELECT';
          if (p === 'input') return el.tagName === 'INPUT';
          if (p === 'input[type="radio"]') return el.tagName === 'INPUT' && el.type === 'radio';
          if (p === '[contenteditable="true"]') return el.contentEditable === 'true';
          if (p.startsWith('[id][class*=')) return Boolean(el.id && el.className);
          return false;
        });
        if (hit) out.push(el);
      }
      return out;
    }
  };

  class FakeEvent {
    constructor(type, opts) {
      this.type = type;
      this.bubbles = Boolean(opts?.bubbles);
    }
  }

  const sandboxWindow = {
    location: { origin: `https://${hostname}`, hostname, pathname },
    document: mockDoc,
    Event: FakeEvent,
    KeyboardEvent: FakeEvent,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    $find: (id) => telerikMap[id] || null,
    Sys: {
      Application: {
        getComponents: () => Object.values(telerikMap)
      }
    },
    addEventListener(type, fn) {
      if (type === 'message') listeners.push(fn);
    },
    postMessage(data) {
      if (data?.direction === 'TO_PANEL') {
        replies.push(data);
      }
    }
  };
  sandboxWindow.window = sandboxWindow;
  mockDoc.defaultView = sandboxWindow;

  for (const el of domElements) {
    el.ownerDocument = mockDoc;
    el.isConnected = true;
    if (!el.getBoundingClientRect) el.getBoundingClientRect = () => ({ width: 200, height: 80 });
    if (!el.getAttribute) el.getAttribute = (attr) => el.attrs?.[attr] || null;
    if (!el.closest) el.closest = () => null;
    if (!el.dispatchEvent) el.dispatchEvent = () => true;
  }

  const code = fs.readFileSync(MAIN_SCRIPT_PATH, 'utf8');
  const context = vm.createContext({
    window: sandboxWindow,
    document: mockDoc,
    CSS: { escape: (s) => s },
    console
  });
  vm.runInContext(code, context);

  function send(action, payload = {}) {
    replies.length = 0;
    const reqId = `test-${Date.now()}-${Math.random()}`;
    const ev = {
      source: sandboxWindow,
      origin: 'https://edmscloud.cyhg.gov.tw',
      data: {
        channel: 'NSPS_EDMS_SIGN_BRIDGE',
        direction: 'TO_MAIN',
        requestId: reqId,
        action,
        payload
      }
    };
    for (const fn of listeners) fn(ev);
    return replies[0];
  }

  return { send, listeners, window: sandboxWindow };
}

test('edms-sign-main 雙重網域／路徑守門：非 edmscloud /DocEditorHome 直接 return 不註冊監聽', () => {
  const wrongHost = loadMainScriptInSandbox({
    hostname: 'odiscloud.cyhg.gov.tw',
    pathname: '/DocEditorHome'
  });
  assert.equal(wrongHost.listeners.length, 0, '在 odiscloud 網域絕不可掛載 edms-sign-main');
  assert.equal(wrongHost.window.__NSPS_EDMS_SIGN_MAIN_LOADED__, undefined);

  const wrongPath = loadMainScriptInSandbox({
    hostname: 'edmscloud.cyhg.gov.tw',
    pathname: '/HOME/Home_Splitter.aspx'
  });
  assert.equal(wrongPath.listeners.length, 0, '非 /DocEditorHome 路徑絕不可掛載 edms-sign-main');
});

test('edms-sign-main 模擬填入：Telerik 元件填入便簽與決行層級，檔號留空略過、有值才填', () => {
  let memoVal = '';
  let selectedDecision = '';
  let filingVal = '';

  const memoEl = {
    tagName: 'TEXTAREA',
    id: 'ctl00_MainContent_txtMemo',
    name: 'txtMemo',
    className: 'riTextBox',
    attrs: { 'aria-label': '便簽擬辦' }
  };
  const filingEl = {
    tagName: 'INPUT',
    type: 'text',
    id: 'ctl00_MainContent_txtFileNo',
    name: 'txtFileNo',
    className: 'riTextBox',
    value: '',
    attrs: { placeholder: '檔號' }
  };
  const comboEl = {
    tagName: 'DIV',
    id: 'ctl00_MainContent_rcbDecisionLevel',
    className: 'RadComboBox',
    attrs: { 'aria-label': '決行層級' }
  };

  const telerikMap = {
    ctl00_MainContent_txtMemo: {
      get_id: () => 'ctl00_MainContent_txtMemo',
      get_element: () => memoEl,
      get_value: () => memoVal,
      set_value: (v) => {
        memoVal = v;
      }
    },
    ctl00_MainContent_rcbDecisionLevel: {
      get_id: () => 'ctl00_MainContent_rcbDecisionLevel',
      get_element: () => comboEl,
      findItemByText: () => null,
      get_items: () => ({
        get_count: () => 2,
        getItem: (i) =>
          i === 0
            ? { get_text: () => '一層決行', select: () => (selectedDecision = '一層決行') }
            : { get_text: () => '二層決行', select: () => (selectedDecision = '二層決行') }
      }),
      commitChanges: () => {}
    },
    ctl00_MainContent_txtFileNo: {
      get_id: () => 'ctl00_MainContent_txtFileNo',
      get_element: () => filingEl,
      get_value: () => filingVal,
      set_value: (v) => {
        filingVal = v;
      }
    }
  };

  const { send } = loadMainScriptInSandbox({
    telerikMap,
    domElements: [memoEl, filingEl, comboEl]
  });

  // 1. 檔號分類留空時應略過
  const res1 = send('FILL_TEMPLATE', {
    content: '一、擬請准予存查。',
    decisionLevel: '二層決行（主任）',
    filingCode: ''
  });
  assert.equal(res1.ok, true);
  assert.equal(memoVal, '一、擬請准予存查。');
  assert.equal(selectedDecision, '二層決行');
  assert.equal(filingVal, '', '範本未設檔號時不應填入檔號欄');
  assert.deepEqual([...res1.missing], []);
  assert.ok(res1.skipped.some((s) => s.field === '檔號分類'));

  // 2. 範本有設定檔號分類時才填入
  const res2 = send('FILL_TEMPLATE', {
    content: '一、陳請 鈞長核示。',
    decisionLevel: '一層決行（校長）',
    filingCode: '030201'
  });
  assert.equal(res2.ok, true);
  assert.equal(selectedDecision, '一層決行');
  assert.equal(filingVal, '030201');
  assert.equal(res2.filled.length, 3);
});

test('edms-sign-main 防呆與去敏診斷：找不到欄位回報 missing 不中斷，診斷輸出不含文號姓名密碼', () => {
  const sensitiveInputs = [
    {
      tagName: 'INPUT',
      type: 'password',
      id: 'txtCertPin',
      name: 'txtCertPin',
      value: '123456',
      attrs: { 'aria-label': '憑證PIN碼' }
    },
    {
      tagName: 'INPUT',
      type: 'text',
      id: 'txtInfo',
      name: 'txtInfo',
      value: '絕密值不該出現',
      attrs: {
        'aria-label': '府教國字第1150012345號 承辦人：王小明 test@cyc.edu.tw'
      }
    }
  ];

  const { send } = loadMainScriptInSandbox({
    telerikMap: {},
    domElements: sensitiveInputs
  });

  // 找不到欄位時不應拋錯，並回報 missing
  const fillRes = send('FILL_TEMPLATE', {
    content: '擬辦內容測試',
    decisionLevel: '一層決行（校長）',
    filingCode: '0101'
  });
  assert.equal(fillRes.ok, true);
  assert.deepEqual([...fillRes.missing], ['便簽擬辦內容', '決行層級', '檔號分類']);

  // 診斷輸出嚴格去敏
  const diagRes = send('DIAGNOSE');
  assert.equal(diagRes.ok, true);
  const diagText = JSON.stringify(diagRes.diagnostics);
  assert.equal(diagRes.diagnostics.sanitized, true);
  assert.doesNotMatch(diagText, /txtCertPin/, '診斷清單不得包含 password 欄位');
  assert.doesNotMatch(diagText, /絕密值不該出現/, '診斷清單不得輸出任何欄位 value');
  assert.doesNotMatch(diagText, /1150012345/, '診斷清單不得包含公文文號數字');
  assert.doesNotMatch(diagText, /王小明/, '診斷清單不得包含承辦人姓名');
  assert.doesNotMatch(diagText, /test@cyc\.edu\.tw/, '診斷清單不得包含 Email');
});

test('edms-sign-main 對齊頂層 #擬辦 與 #主旨：保留格式節點、已有內容先確認覆蓋／附加、觸發三事件且絕不寫入 FKEditor iframe', () => {
  const firedEvents = [];

  // 模擬頂層 div#擬辦（內含既有格式節點 span 與原有文字節點）
  const origTextNode = { nodeType: 3, nodeValue: '原有擬辦文字', nextSibling: null };
  const formatSpan = {
    tagName: 'SPAN',
    nodeType: 1,
    className: 'Content_F16pt_T2_Span',
    childNodes: [origTextNode],
    appendChild(node) {
      node.parentNode = this;
      this.childNodes.push(node);
      return node;
    },
    insertBefore(node, ref) {
      node.parentNode = this;
      const idx = this.childNodes.indexOf(ref);
      if (idx >= 0) this.childNodes.splice(idx, 0, node);
      else this.childNodes.push(node);
      return node;
    }
  };
  origTextNode.parentNode = formatSpan;

  const memoDiv = {
    tagName: 'DIV',
    nodeType: 1,
    id: '擬辦',
    className: 'Content_F16pt_T2',
    childNodes: [formatSpan],
    get textContent() {
      return formatSpan.childNodes
        .filter((n) => n.nodeType === 3)
        .map((n) => n.nodeValue)
        .join('\n');
    },
    dispatchEvent(ev) {
      firedEvents.push(ev.type);
      return true;
    }
  };

  const subjectDiv = {
    tagName: 'DIV',
    nodeType: 1,
    id: '主旨',
    className: 'Content_F16pt_T2',
    textContent: '115學年度校慶活動計畫'
  };

  // FKEditor iframe 是唯讀檢視器，絕不可被寫入
  const fkIframeBody = { innerHTML: '唯讀公文本文', isContentEditable: true, dispatchEvent: () => true };
  const fkDoc = {
    designMode: 'on',
    body: fkIframeBody,
    querySelectorAll: () => [],
    querySelector: () => null,
    getElementById: () => null
  };
  const fkWin = { location: { pathname: '/FKEditor/Editor_LIB_Viewer_di.aspx' }, document: fkDoc };
  fkDoc.defaultView = fkWin;

  const retentionSelect = {
    tagName: 'SELECT',
    id: 'ctl00_MainContent_ddlRetention',
    name: 'ddlRetention',
    value: '',
    options: [
      { value: '3', textContent: '3年' },
      { value: '5', textContent: '5年' }
    ],
    attrs: { 'aria-label': '保存年限' }
  };

  const { send } = loadMainScriptInSandbox({
    domElements: [memoDiv, subjectDiv, retentionSelect],
    childIframes: [
      { id: 'MainContent_EDOC_Area', getAttribute: () => '/FKEditor/Editor_LIB_Viewer_di.aspx', contentWindow: fkWin }
    ]
  });

  // 0. 讀取主旨優先取頂層 #主旨
  const ctxRes = send('GET_CONTEXT');
  assert.equal(ctxRes.subject, '115學年度校慶活動計畫');

  // 1. #擬辦 已有內容且 writeMode='ask'：必須先回報 needsConfirm，不修改原文字
  const askRes = send('FILL_TEMPLATE', {
    content: '一、敬會教務處、會計室卓參。\n二、會畢請賜還本處室彙辦。',
    retentionYears: '5年',
    writeMode: 'ask'
  });
  assert.equal(askRes.ok, true);
  assert.equal(askRes.needsConfirm, true);
  assert.equal(askRes.targetId, '擬辦');
  assert.equal(origTextNode.nodeValue, '原有擬辦文字', '未確認前不可覆蓋原文字');

  // 2. 使用者選「覆蓋」：保留 formatSpan 格式節點，替換文字並觸發 input/change/keyup
  firedEvents.length = 0;
  const overwriteRes = send('FILL_TEMPLATE', {
    content: '一、敬會教務處、會計室卓參。\n二、會畢請賜還本處室彙辦。',
    retentionYears: '5年',
    writeMode: 'overwrite'
  });
  assert.equal(overwriteRes.ok, true);
  assert.equal(overwriteRes.needsConfirm, false);
  assert.equal(memoDiv.childNodes[0], formatSpan, '應保留原有格式節點 span');
  assert.match(memoDiv.textContent, /敬會教務處、會計室卓參/);
  assert.match(memoDiv.textContent, /會畢請賜還本處室彙辦/);
  assert.deepEqual(firedEvents, ['input', 'change', 'keyup'], '寫入後應觸發 input/change/keyup');
  assert.equal(retentionSelect.value, '5', '保存年限應正確選取 5年');
  assert.equal(fkIframeBody.innerHTML, '唯讀公文本文', '絕不可寫入 FKEditor 唯讀 iframe');

  // 3. 使用者選「附加」：保留既有文字並在後方新增文字節點
  firedEvents.length = 0;
  const appendRes = send('FILL_TEMPLATE', {
    content: '三、陳請 鈞長核示。',
    writeMode: 'append'
  });
  assert.equal(appendRes.ok, true);
  assert.match(memoDiv.textContent, /敬會教務處、會計室卓參/);
  assert.match(memoDiv.textContent, /陳請 鈞長核示/);
  assert.deepEqual(firedEvents, ['input', 'change', 'keyup']);
});
