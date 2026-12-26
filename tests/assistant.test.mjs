import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isOfficialDocument,
  simplifySubject,
  parseInput,
  isInternalOrGovDocUrl
} from '../extension/lib/parsers.js';
import {
  extractCalendarEvents,
  parseTimeRange,
  buildGoogleCalendarUrl,
  buildIcsContent
} from '../extension/lib/calendar.js';
import { formatBulletin, suggestMetadata } from '../extension/lib/formatter.js';
import {
  isAttachmentCandidate,
  inferFilenameFromUrlOrLabel,
  buildDownloadPath,
  dedupeAttachments
} from '../extension/lib/attachments.js';
import {
  extractTextFromDocxXml,
  extractTextFromOdtXml,
  extractTextFromDiXml,
  extractTextFromPdfBytes,
  extractTextFromHtmlString,
  buildEdocBridgeScript
} from '../extension/lib/local-file-reader.js';
import { selectBestFrameResult } from '../extension/content/extractor.js';

const SAMPLE_DOC = `嘉義縣政府 函
機關地址：61249嘉義縣太保市祥和一路東段1號
承辦人：林小明
電話：05-3620123轉8910
電子信箱：demo@mail.cyhg.gov.tw

受文者：嘉義縣太保市南新國民小學
發文日期：中華民國115年12月22日
發文字號：府教社字第1150312456號
速別：普通件
附件：實施計畫.pdf、報名表.docx

主旨：函轉本縣115學年度「數位閱讀與AI教學應用」教師增能研習實施計畫，請貴校鼓勵教師踴躍報名參加並惠予公假登記，請查照。

說明：
一、依據嘉義縣115學年度精進國民中小學教師教學專業與課程品質整體推動計畫辦理。
二、旨揭研習資訊如下：
(一)研習時間：115年12月30日（星期三）下午1時30分至4時30分。
(二)研習地點：嘉義縣太保市南新國民小學第一棟四樓視聽教室。
(三)報名期限：即日起至115年12月28日止，請至全國教師在職進修資訊網（https://www3.inservice.edu.tw/）完成線上報名。
三、本案全程參與者核予研習時數3小時。

正本：本縣各國民小學
副本：本府教育處社會教育科`;

test('辨識台灣公文結構與欄位抽取', () => {
  assert.equal(isOfficialDocument(SAMPLE_DOC), true);

  const parsed = parseInput(SAMPLE_DOC, {
    url: 'https://edoc.cyc.edu.tw/view?id=123',
    title: '雲端公文系統'
  });

  assert.equal(parsed.sourceType, 'official_doc');
  assert.equal(parsed.agency, '嘉義縣政府');
  assert.equal(parsed.docDate, '中華民國115年12月22日');
  assert.equal(parsed.docNumber, '府教社字第1150312456號');
  assert.equal(parsed.isInternalSource, true);
  assert.match(parsed.simplifiedTitle, /數位閱讀與AI教學應用/);
  assert.doesNotMatch(parsed.simplifiedTitle, /函轉|請查照/);
  assert.ok(parsed.attachments.includes('實施計畫.pdf'));
  assert.ok(parsed.attachments.includes('報名表.docx'));
  assert.ok(parsed.links.some((l) => l.href === 'https://www3.inservice.edu.tw/'));
  assert.ok(parsed.contactLines.some((c) => c.includes('林小明')));
});

test('主旨精簡能移除多層開頭與結尾公文套語', () => {
  const simplified = simplifySubject(
    '函轉有關檢送「115學年度世界母語日藝文創作比賽實施計畫」乙案，詳如說明，請查照轉知。'
  );
  assert.equal(simplified, '「115學年度世界母語日藝文創作比賽實施計畫」');
});

test('判斷內網／公文系統網址與外部公開網址', () => {
  assert.equal(isInternalOrGovDocUrl('https://edoc.cyc.edu.tw/doc/123'), true);
  assert.equal(isInternalOrGovDocUrl('http://10.1.2.3/od/view'), true);
  assert.equal(isInternalOrGovDocUrl('https://www.nsps.cyc.edu.tw/modules/tadnews/index.php'), false);
  assert.equal(isInternalOrGovDocUrl('https://www3.inservice.edu.tw/'), false);
});

test('民國年、時間區間、地點偵測與排除發文日期預設勾選', () => {
  const parsed = parseInput(SAMPLE_DOC, { url: 'https://edoc.cyc.edu.tw/doc/1' });
  const events = extractCalendarEvents(parsed, new Date('2026-12-23T00:00:00Z'));

  const issueEvent = events.find((e) => e.isDocIssueDate);
  assert.ok(issueEvent, '應偵測到發文日期');
  assert.equal(issueEvent.startDate, '2026-12-22');
  assert.equal(issueEvent.selected, false, '發文日期預設不應勾選');

  const workshopEvent = events.find((e) => e.startDate === '2026-12-30');
  assert.ok(workshopEvent, '應偵測到研習日期 2026-12-30');
  assert.equal(workshopEvent.selected, true);
  assert.equal(workshopEvent.allDay, false);
  assert.equal(workshopEvent.startTime, '13:30');
  assert.equal(workshopEvent.endTime, '16:30');
  assert.equal(workshopEvent.label, '研習活動');
  assert.match(workshopEvent.location, /南新國民小學第一棟四樓視聽教室/);

  const deadlineEvent = events.find((e) => e.startDate === '2026-12-28');
  assert.ok(deadlineEvent, '應偵測到報名截止日 2026-12-28');
  assert.equal(deadlineEvent.selected, true);
  assert.equal(deadlineEvent.label, '報名截止');
});

test('支援日期區間、全形數字與無年份月日時間地點偵測', () => {
  const text = `１１５年５月７日至６月３０日開放線上填答。
導師抽籤訂於7月23日上午10點於學校第一棟四樓視聽教室辦理，歡迎參加！`;
  const parsed = parseInput(text, { url: 'https://www.example.edu.tw/news/1', title: '重要行事通知' });
  const events = extractCalendarEvents(parsed, new Date('2026-05-01T00:00:00Z'));

  const rangeEv = events.find((e) => e.startDate === '2026-05-07');
  assert.ok(rangeEv, '應解析全形民國日期區間');
  assert.equal(rangeEv.endDate, '2026-06-30');
  assert.equal(rangeEv.allDay, true);

  const drawEv = events.find((e) => e.startDate === '2026-07-23');
  assert.ok(drawEv, '應解析無年份月日');
  assert.equal(drawEv.startTime, '10:00');
  assert.equal(drawEv.endTime, '11:00');
  assert.equal(drawEv.label, '抽籤');
  assert.match(drawEv.location, /視聽教室/);
});

test('時間區間解析器涵蓋常見中文與24小時格式', () => {
  assert.deepEqual(parseTimeRange('上午9時30分至12時'), {
    startTime: '09:30',
    endTime: '12:00',
    allDay: false
  });
  assert.deepEqual(parseTimeRange('09:00-16:30'), {
    startTime: '09:00',
    endTime: '16:30',
    allDay: false
  });
  assert.deepEqual(parseTimeRange('下午2點至4點30分'), {
    startTime: '14:00',
    endTime: '16:30',
    allDay: false
  });
  assert.deepEqual(parseTimeRange('詳見第1點說明'), {
    startTime: '',
    endTime: '',
    allDay: true
  });
});

test('Google 日曆連結與 RFC 5545 .ics 檔案產生正確', () => {
  const timedEvent = {
    title: '【研習活動】數位閱讀研習',
    startDate: '2026-12-30',
    endDate: '2026-12-30',
    allDay: false,
    startTime: '13:30',
    endTime: '16:30',
    location: '南新國小視聽教室',
    description: '測試說明,含逗號;分號'
  };
  const allDayEvent = {
    title: '【報名截止】數位閱讀研習',
    startDate: '2026-12-28',
    endDate: '2026-12-28',
    allDay: true,
    location: '',
    description: '線上報名'
  };

  const gcalUrl = buildGoogleCalendarUrl(timedEvent);
  assert.match(gcalUrl, /^https:\/\/calendar\.google\.com\/calendar\/render\?/);
  assert.match(gcalUrl, /dates=20261230T133000%2F20261230T163000/);
  assert.match(gcalUrl, /ctz=Asia%2FTaipei/);

  const gcalAllDay = buildGoogleCalendarUrl(allDayEvent);
  assert.match(gcalAllDay, /dates=20261228%2F20261229/);

  const ics = buildIcsContent([timedEvent, allDayEvent]);
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /TZID:Asia\/Taipei/);
  assert.match(ics, /DTSTART;TZID=Asia\/Taipei:20261230T133000/);
  assert.match(ics, /DTEND;TZID=Asia\/Taipei:20261230T163000/);
  assert.match(ics, /DTSTART;VALUE=DATE:20261228/);
  assert.match(ics, /DTEND;VALUE=DATE:20261229/);
  assert.match(ics, /DESCRIPTION:測試說明\\,含逗號\\;分號/);
  assert.match(ics, /END:VCALENDAR/);
});

test('公佈欄格式化預設隱藏承辦個資、內網網址，並正確建議標籤與處室', () => {
  const parsed = parseInput(SAMPLE_DOC, { url: 'https://edoc.cyc.edu.tw/view/1' });
  const events = extractCalendarEvents(parsed, new Date('2026-12-23T00:00:00Z'));
  const formatted = formatBulletin(parsed, events);

  assert.equal(formatted.suggestedTag, '研習');
  assert.equal(formatted.suggestedOffice, '教務處');
  assert.doesNotMatch(formatted.html, /林小明|05-3620123/, '預設不應外洩承辦人個資');
  assert.doesNotMatch(formatted.html, /edoc\.cyc\.edu\.tw/, '預設不應附上內網公文系統網址');
  assert.match(formatted.html, /https:\/\/www3\.inservice\.edu\.tw\//, '應保留內文公開報名網址');
  assert.match(formatted.html, /重要時間提醒/);

  // 當使用者明確勾選顯示承辦資訊與文號時應出現
  const withMeta = formatBulletin(parsed, events, {
    includeDocNumber: true,
    includeContact: true
  });
  assert.match(withMeta.html, /府教社字第1150312456號/);
  assert.match(withMeta.html, /林小明/);

  // 處室建議驗證
  assert.equal(
    suggestMetadata({ subject: '嘉義縣太保市南新國小附設幼兒園兼任廚工甄選簡章' }).office,
    '幼兒園'
  );
  assert.equal(
    suggestMetadata({ subject: '退撫基金人員指定用途貸款延長申請期限' }).office,
    '人事室'
  );
});

test('多框架擷取優先選擇：選取文字 > 含公文標記的 iframe > 最長內文', () => {
  const frames = [
    { isTopFrame: true, title: '公文系統', url: 'https://edoc.cyc.edu.tw', text: '選單列', hasOfficialMarkers: false, selection: '' },
    { isTopFrame: false, title: '公文內容', url: 'https://edoc.cyc.edu.tw/body', text: '主旨：測試\n說明：一、測試內容', hasOfficialMarkers: true, selection: '' }
  ];
  const best1 = selectBestFrameResult(frames);
  assert.match(best1.text, /主旨：測試/);
  assert.equal(best1.usedSelection, false);

  const framesWithSelection = [
    ...frames,
    { isTopFrame: false, title: '子框', url: 'https://edoc.cyc.edu.tw/sub', text: '其他', hasOfficialMarkers: false, selection: '使用者手動反白的文字' }
  ];
  const best2 = selectBestFrameResult(framesWithSelection);
  assert.equal(best2.text, '使用者手動反白的文字');
  assert.equal(best2.usedSelection, true);
});

test('附件候選偵測涵蓋檔案網址、動態下載連結與公文 onclick 按鈕', () => {
  assert.equal(
    isAttachmentCandidate({
      href: 'https://www.example.edu.tw/uploads/plan.pdf',
      text: '下載計畫'
    }),
    true
  );
  assert.equal(
    isAttachmentCandidate({
      href: 'https://edoc.cyc.edu.tw/getFile.aspx?att_id=9876',
      text: '115學年度實施計畫.pdf (245KB)'
    }),
    true
  );
  assert.equal(
    isAttachmentCandidate({
      href: 'javascript:void(0)',
      onclick: "downloadFile('att_01')",
      text: '報名表.docx',
      inAttachmentSection: true
    }),
    true
  );
  assert.equal(
    isAttachmentCandidate({
      href: 'https://www.nsps.cyc.edu.tw/index.php',
      text: '回首頁',
      inAttachmentSection: false
    }),
    false
  );
});

test('附件檔名推論、專屬資料夾路徑與跨框架附件合併去重', () => {
  assert.equal(
    inferFilenameFromUrlOrLabel(
      '1) 115學年度實施計畫.pdf (256KB)',
      'https://edoc.cyc.edu.tw/getFile.aspx?id=123'
    ),
    '115學年度實施計畫.pdf'
  );
  assert.equal(
    inferFilenameFromUrlOrLabel(
      '下載檔案',
      'https://www.example.edu.tw/files/%E5%A0%B1%E5%90%8D%E8%A1%A8.docx'
    ),
    '報名表.docx'
  );
  assert.equal(
    buildDownloadPath('1150006198', '實施計畫.pdf'),
    '1150006198/實施計畫.pdf'
  );
  assert.equal(
    buildDownloadPath('115學年度：數位閱讀/研習?', '實施計畫.pdf'),
    '115學年度：數位閱讀_研習_/實施計畫.pdf'
  );

  const merged = selectBestFrameResult(
    [
      {
        frameId: 0,
        isTopFrame: true,
        title: '公文頁',
        url: 'https://edoc.cyc.edu.tw/doc',
        text: '主旨：測試公文\n說明：一、測試',
        hasOfficialMarkers: true,
        attachments: [
          {
            attId: 'nsps-att-1',
            kind: 'url',
            href: 'https://edoc.cyc.edu.tw/getFile?id=1',
            rawLabel: '實施計畫.pdf'
          }
        ]
      },
      {
        frameId: 2,
        isTopFrame: false,
        title: '附件列',
        url: 'https://edoc.cyc.edu.tw/att',
        text: '附件清單',
        hasOfficialMarkers: false,
        attachments: [
          {
            attId: 'nsps-att-1',
            kind: 'url',
            href: 'https://edoc.cyc.edu.tw/getFile?id=1',
            rawLabel: '實施計畫.pdf'
          },
          {
            attId: 'nsps-att-2',
            kind: 'click',
            href: '',
            rawLabel: '報名表.docx'
          }
        ]
      }
    ],
    99
  );

  assert.equal(merged.attachments.length, 2);
  assert.equal(merged.attachments[0].name, '實施計畫.pdf');
  assert.equal(merged.attachments[0].tabId, 99);
  assert.equal(merged.attachments[1].name, '報名表.docx');
  assert.equal(merged.attachments[1].frameId, 2);
  assert.equal(dedupeAttachments(merged.attachments).length, 2);
});

test('排除隱藏 SPA 舊公文 iframe、左側選單框架與公文系統操作手冊雜訊', () => {
  const result = selectBestFrameResult(
    [
      {
        frameId: 1,
        isTopFrame: false,
        isFrameVisible: true,
        title: '選單',
        url: 'https://edoc.cyc.edu.tw/left_menu.aspx',
        text: '收文匣 發文匣',
        hasOfficialMarkers: false,
        attachments: [
          {
            attId: 'nsps-att-1',
            kind: 'url',
            href: 'https://edoc.cyc.edu.tw/help/公文系統操作手冊.pdf',
            rawLabel: '公文系統操作手冊.pdf',
            inAttachmentSection: false
          }
        ]
      },
      {
        frameId: 2,
        isTopFrame: false,
        isFrameVisible: false, // 已切換離開的舊公文隱藏 iframe
        title: '舊公文',
        url: 'https://edoc.cyc.edu.tw/doc_old.aspx',
        text: '主旨：舊公文\n說明：一、舊內容',
        hasOfficialMarkers: true,
        attachments: [
          {
            attId: 'nsps-att-1',
            kind: 'url',
            href: 'https://edoc.cyc.edu.tw/getFile?id=OLD_999',
            rawLabel: '舊公文附件.pdf',
            inAttachmentSection: true
          }
        ]
      },
      {
        frameId: 3,
        isTopFrame: false,
        isFrameVisible: true, // 目前正在看的新公文
        title: '新公文',
        url: 'https://edoc.cyc.edu.tw/doc_new.aspx',
        text: '主旨：新公文\n說明：一、新內容',
        hasOfficialMarkers: true,
        attachments: [
          {
            attId: 'nsps-att-1',
            kind: 'url',
            href: 'https://edoc.cyc.edu.tw/help/跨平台元件下載.zip',
            rawLabel: '跨平台元件下載.zip',
            inAttachmentSection: false
          },
          {
            attId: 'nsps-att-2',
            kind: 'click',
            href: '',
            rawLabel: '新公文簡章.pdf',
            inAttachmentSection: true
          }
        ]
      }
    ],
    108
  );

  assert.match(result.text, /新公文/);
  assert.equal(result.attachments.length, 1);
  assert.equal(result.attachments[0].name, '新公文簡章.pdf');
  assert.equal(result.attachments[0].frameId, 3);
});

test('Future 文書處理系統：合併本文檢視框架與主框架文稿總管 RadTreeView 附件節點', () => {
  const result = selectBestFrameResult(
    [
      {
        frameId: 0,
        isTopFrame: true,
        isFrameVisible: true,
        title: 'Future 文書處理',
        url: 'https://edoc.cyc.edu.tw/DocEditorHome',
        text: '文稿總管 公文文號1150006247 附件1',
        hasOfficialMarkers: false,
        attachments: [
          {
            attId: 'nsps-att-1',
            kind: 'click',
            href: '',
            rawLabel: '本文pdf',
            inAttachmentSection: true,
            selected: false
          },
          {
            attId: 'nsps-att-2',
            kind: 'click',
            href: '',
            rawLabel: '附件1',
            inAttachmentSection: true,
            selected: true
          },
          {
            attId: 'nsps-att-3',
            kind: 'url',
            href: 'https://edoc.cyc.edu.tw/document/操作手冊.pdf',
            rawLabel: '操作手冊',
            inAttachmentSection: false
          }
        ]
      },
      {
        frameId: 2904,
        isTopFrame: false,
        isFrameVisible: true,
        title: '文書本文檔檢視',
        url: 'https://edoc.cyc.edu.tw/FKEditor/Editor_LIB_Viewer_di.aspx',
        text: '嘉義縣政府 函\n主旨：函轉研習計畫\n說明：一、詳如附件。',
        hasOfficialMarkers: true,
        attachments: []
      }
    ],
    55
  );

  assert.match(result.text, /函轉研習計畫/);
  assert.equal(result.attachments.length, 2);
  assert.equal(result.attachments[0].name, '本文pdf');
  assert.equal(result.attachments[0].selected, false);
  assert.equal(result.attachments[1].name, '附件1');
  assert.equal(result.attachments[1].selected, true);
  assert.equal(result.attachments[1].frameId, 0);
});

test('免安裝跨平台版：純本機解析 .docx XML 與另存 .html 網頁文字', () => {
  const sampleXml = `
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        <w:p><w:r><w:t>嘉義縣政府 函</w:t></w:r></w:p>
        <w:p><w:r><w:t>主旨：函轉「數位學習 &amp; AI 研習」計畫。</w:t></w:r></w:p>
        <w:p><w:r><w:t>說明：一、訂於115年12月30日辦理。</w:t></w:r></w:p>
      </w:body>
    </w:document>
  `;
  const docxText = extractTextFromDocxXml(sampleXml);
  assert.match(docxText, /嘉義縣政府 函/);
  assert.match(docxText, /數位學習 & AI 研習/);
  assert.match(docxText, /115年12月30日/);

  const htmlRes = extractTextFromHtmlString(`
    <html><head><title>校園活動公告 - 南新國小</title><style>body{color:red}</style></head>
    <body><h1>校慶運動會</h1><p>時間：115年11月20日上午8時至12時</p><script>alert(1)</script></body></html>
  `);
  assert.equal(htmlRes.title, '校園活動公告 - 南新國小');
  assert.match(htmlRes.text, /校慶運動會/);
  assert.doesNotMatch(htmlRes.text, /alert|color:red/);
});

test('免安裝跨平台版：純本機解析公文 .odt、電子公文交換檔 .di 與文字型 .pdf（本文pdf）', async () => {
  // 1. OpenDocument (.odt) content.xml
  const odtText = extractTextFromOdtXml(`
    <office:document-content>
      <office:body><office:text>
        <text:p>嘉義縣政府 函</text:p>
        <text:p>主旨：檢送115學年度本土語文競賽實施計畫，請查照。</text:p>
        <text:p>說明：一、競賽日期：115年11月15日（星期日）上午9時至12時。</text:p>
      </office:text></office:body>
    </office:document-content>
  `);
  assert.match(odtText, /嘉義縣政府 函/);
  assert.match(odtText, /本土語文競賽實施計畫/);
  assert.match(odtText, /115年11月15日/);

  // 2. 台灣電子公文交換檔 (.di XML)
  const diText = extractTextFromDiXml(`<?xml version="1.0" encoding="UTF-8"?>
    <函>
      <發文機關><全銜>嘉義縣政府</全銜></發文機關>
      <文別>函</文別>
      <受文者>嘉義縣太保市南新國民小學</受文者>
      <發文日期><中華民國年月日>中華民國115年12月24日</中華民國年月日></發文日期>
      <發文字號><字號>府教發字第1150099888號</字號></發文字號>
      <附件><文字>如說明三（實施計畫1份.pdf）</文字></附件>
      <主旨><文字>函轉「校園資安防護研習」實施計畫，請查照。</文字></主旨>
      <說明>
        <條列><文字>一、研習時間：115年12月29日下午1時30分至4時30分。</文字></條列>
        <條列><文字>二、研習地點：南新國小視聽教室。</文字></條列>
      </說明>
    </函>
  `);
  const parsedDi = parseInput(diText);
  assert.equal(parsedDi.sourceType, 'official_doc');
  assert.equal(parsedDi.agency, '嘉義縣政府');
  assert.match(parsedDi.subject, /校園資安防護研習/);
  const diEvents = extractCalendarEvents(parsedDi);
  assert.equal(diEvents.filter((e) => e.selected)[0].startDate, '2026-12-29');

  // 3. 文字型 PDF（含 ToUnicode CMap 與 UTF-16BE 中文字串，模擬公文系統「本文pdf」）
  const toUtf16BeHex = (str) =>
    'FEFF' +
    Array.from(str)
      .map((ch) => ch.charCodeAt(0).toString(16).padStart(4, '0').toUpperCase())
      .join('');
  const cmapStream = `
/CIDInit /ProcSet findresource begin
1 begincmap
2 beginbfchar
<0001> <4E3B>
<0002> <65E8>
endbfchar
endcmap
`;
  const contentStream = `
BT
<00010002> Tj
(<${toUtf16BeHex('：測試公文PDF')}>)
<${toUtf16BeHex('：函轉AI教學研習計畫，請查照。')}> Tj
T*
<${toUtf16BeHex('說明：一、研習時間：115年12月30日。')}> Tj
ET
`;
  const fakePdf = `%PDF-1.4
1 0 obj
<< /Length ${cmapStream.length} >>
stream
${cmapStream}
endstream
endobj
2 0 obj
<< /Length ${contentStream.length} >>
stream
${contentStream}
endstream
endobj
%%EOF`;
  const pdfBytes = new TextEncoder().encode(fakePdf);
  const pdfText = await extractTextFromPdfBytes(pdfBytes);
  assert.match(pdfText, /主旨：函轉AI教學研習計畫/);
  assert.match(pdfText, /115年12月30日/);

  // 4. Future 文書處理頁內擷取＆附件下載橋接腳本語法與特徵檢查
  const bridgeOffline = buildEdocBridgeScript('');
  const bridgeHosted = buildEdocBridgeScript('https://jw313chiang.github.io/realtime/index.html');
  assert.doesNotThrow(() => new Function(bridgeOffline), '離線版公文橋接腳本應為合法 JS');
  assert.doesNotThrow(() => new Function(bridgeHosted), '網頁版公文橋接腳本應為合法 JS');
  assert.match(bridgeOffline, /RadTreeView_Manage/);
  assert.match(bridgeHosted, /#nsps=/);
});

test('全視窗置頂管理器（pin-on-top）：支援度偵測、視窗尺寸與最新分頁自動挑選', async () => {
  const { isDocumentPipSupported, computePipWindowSize, selectAutoTargetTab } = await import(
    '../extension/lib/pin-on-top.js'
  );

  assert.equal(isDocumentPipSupported(null), false);
  assert.equal(isDocumentPipSupported({}), false);
  assert.equal(
    isDocumentPipSupported({ documentPictureInPicture: { requestWindow: async () => ({}) } }),
    true
  );

  const small = computePipWindowSize({ availWidth: 1024, availHeight: 600 });
  assert.ok(small.width >= 380 && small.width <= 460);
  assert.ok(small.height >= 560 && small.height <= 780);

  const large = computePipWindowSize({ availWidth: 2560, availHeight: 1440 });
  assert.equal(large.width, 460);
  assert.equal(large.height, 780);

  const isWeb = (u) => /^https?:\/\//i.test(u || '');
  const extTab = { id: 99, url: 'chrome-extension://abc/sidepanel.html?mode=window', active: true };
  const windows = [
    {
      id: 1,
      type: 'popup',
      focused: false,
      tabs: [{ id: 10, url: 'https://edoc.cyc.edu.tw/doc1', title: '舊公文視窗', active: true, lastAccessed: 1000 }]
    },
    {
      id: 2,
      type: 'normal',
      focused: false,
      tabs: [
        { id: 20, url: 'https://example.edu.tw/old', title: '舊背景分頁', active: false, lastAccessed: 9000 },
        { id: 21, url: 'https://news.cyc.edu.tw/latest', title: '最新網頁', active: true, lastAccessed: 5000 }
      ]
    }
  ];

  // 最新檢視的 active 網頁應優先於較舊的彈出視窗與非 active 背景分頁
  const pickedLatestWeb = selectAutoTargetTab({
    currentActiveTab: extTab,
    windows,
    lastFocusedWebTabId: 20, // 即使舊紀錄指到已切換走的背景分頁也不應誤抓
    lastFocusedWebTabAt: 9500,
    isExtractableUrl: isWeb
  });
  assert.equal(pickedLatestWeb?.id, 21);

  // 當使用者切回公文彈出視窗（lastAccessed 更新），應改抓公文彈出視窗
  windows[0].tabs[0].lastAccessed = 8000;
  const pickedPopup = selectAutoTargetTab({
    currentActiveTab: extTab,
    windows,
    lastFocusedWebTabId: 10,
    lastFocusedWebTabAt: 8000,
    isExtractableUrl: isWeb
  });
  assert.equal(pickedPopup?.id, 10);
});

test('nsps-dev-conventions 合規檢查：全專案版本一致、零外部 CDN、置頂介面與署名完整', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const root = path.resolve(import.meta.dirname, '..');

  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'extension/manifest.json'), 'utf8'));
  const manualMd = fs.readFileSync(path.join(root, 'docs/操作安裝說明書.md'), 'utf8');
  const manualHtml = fs.readFileSync(path.join(root, 'docs/操作安裝說明書.html'), 'utf8');
  const readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  const sidepanelHtml = fs.readFileSync(path.join(root, 'extension/sidepanel.html'), 'utf8');

  // 確認免安裝單檔版已移除，專注瀏覽器擴充功能模式
  assert.equal(fs.existsSync(path.join(root, 'index.html')), false, '不應殘留免安裝版 index.html');
  assert.equal(
    fs.existsSync(path.join(root, 'web/南新公佈欄小幫手_免安裝版.html')),
    false,
    '不應殘留免安裝單檔 HTML'
  );
  assert.equal(
    fs.existsSync(path.join(root, 'scripts/build-web.mjs')),
    false,
    '不應殘留免安裝版建置腳本'
  );

  const verTag = `v${pkg.version}`;
  assert.equal(manifest.version, pkg.version, 'manifest.json 應與 package.json 版本一致');
  assert.ok(sidepanelHtml.includes(verTag), '擴充功能介面應顯示統一版本號');
  assert.ok(manualMd.includes(verTag), 'Markdown 說明書應顯示統一版本號');
  assert.ok(manualHtml.includes(verTag), '離線 HTML 說明書應顯示統一版本號');
  assert.ok(readme.includes(verTag), 'README.md 應顯示統一版本號');

  // 署名、內建使用說明、置頂控制與固定底部操作列檢查
  for (const [label, content] of [
    ['sidepanel HTML', sidepanelHtml],
    ['manual MD', manualMd],
    ['manual HTML', manualHtml],
    ['README', readme]
  ]) {
    assert.ok(content.includes('嘉義縣南新國小 江文政'), `${label} 應包含開發者署名`);
  }
  assert.ok(
    sidepanelHtml.includes('id="btn-open-help"') && sidepanelHtml.includes('id="help-modal"'),
    '擴充功能應具內建離線使用說明'
  );
  assert.ok(
    sidepanelHtml.includes('id="school-modal"') && sidepanelHtml.includes('id="btn-open-school-setup"'),
    '擴充功能應具首次學校與公佈欄位置設定視窗'
  );
  assert.ok(
    sidepanelHtml.includes('✨ 一鍵填入公佈欄') && !sidepanelHtml.includes('一鍵填入南新公佈欄'),
    '主按鈕應為通用名稱「✨ 一鍵填入公佈欄」'
  );
  assert.ok(
    sidepanelHtml.includes('id="btn-pin-top"') && sidepanelHtml.includes('id="pip-host-notice"'),
    '擴充功能應具全視窗置頂按鈕與背景啟動提示頁'
  );
  assert.ok(
    sidepanelHtml.includes('id="dock-bulletin"') && sidepanelHtml.includes('id="dock-calendar"'),
    '擴充功能應具固定底部操作列'
  );

  // 嚴格零外部 CDN 檢查（涵蓋擴充功能與離線說明書）
  const forbiddenCdn = /(?:cdn\.tailwindcss|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare|fonts\.googleapis|fonts\.gstatic|esm\.sh|gstatic\.com\/antigravity)/i;
  const deliverableFiles = [
    'docs/操作安裝說明書.html',
    'extension/sidepanel.html',
    'extension/sidepanel.css',
    'extension/sidepanel.js',
    'extension/background.js',
    'extension/lib/pin-on-top.js',
    'extension/lib/exporter.js',
    'extension/lib/school-config.js'
  ];
  for (const rel of deliverableFiles) {
    const body = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.doesNotMatch(body, forbiddenCdn, `${rel} 不得引用任何外部 CDN`);
  }

  assert.ok(
    sidepanelHtml.includes('id="btn-download-txt"') && sidepanelHtml.includes('id="btn-download-doc"'),
    '應提供一鍵下載 .txt 與 Word 檔按鈕'
  );
  assert.ok(sidepanelHtml.includes('<h1>校務快轉</h1>'), '標題應更新為簡短名稱「校務快轉」');

  const { buildSafeExportFilename, buildPlainTextExport, buildWordDocExport } = await import(
    '../extension/lib/exporter.js'
  );
  const fixedDate = new Date(2026, 11, 25);
  assert.equal(
    buildSafeExportFilename('研習/公告:測試*檔名', 'txt', fixedDate),
    '20261225_研習_公告_測試_檔名.txt'
  );
  const txtOut = buildPlainTextExport({ title: '數位閱讀研習', plainText: '時間：115年12月30日' });
  assert.ok(txtOut.startsWith('\uFEFF'), '純文字檔應含 UTF-8 BOM 防止 Windows 記事本亂碼');
  assert.match(txtOut, /數位閱讀研習/);
  const docOut = buildWordDocExport({ title: '數位閱讀研習', html: '<p>時間：115年12月30日</p>' });
  assert.match(docOut, /urn:schemas-microsoft-com:office:word/);
  assert.match(docOut, /標楷體/);

  // 學校網址自動抓取與彈性公佈欄設定測試
  const {
    normalizeSchoolConfig,
    findBuiltinSchools,
    extractEduTwUrlsFromHtml,
    lookupSchoolUrlByName,
    matchBulletinTab
  } = await import('../extension/lib/school-config.js');

  assert.ok(findBuiltinSchools('南新').some((s) => s.url.includes('nsps.cyc.edu.tw')));
  const customCfg = normalizeSchoolConfig({
    configured: true,
    schoolName: '太保國小',
    schoolUrl: 'www.tbps.cyc.edu.tw',
    bulletinPostUrl: ''
  });
  assert.equal(customCfg.schoolUrl, 'https://www.tbps.cyc.edu.tw');
  assert.equal(customCfg.bulletinPostUrl, 'https://www.tbps.cyc.edu.tw/modules/tadnews/post.php');

  const deepCfg = normalizeSchoolConfig({
    configured: true,
    schoolName: '測試國小',
    schoolUrl: 'https://www.demo.tp.edu.tw/news/create',
    bulletinPostUrl: ''
  });
  assert.equal(deepCfg.schoolUrl, 'https://www.demo.tp.edu.tw');
  assert.equal(deepCfg.bulletinPostUrl, 'https://www.demo.tp.edu.tw/news/create');

  const extractedUrls = extractEduTwUrlsFromHtml(
    '<a href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.jaes.tp.edu.tw%2F">建安國小</a>'
  );
  assert.deepEqual(extractedUrls, ['https://www.jaes.tp.edu.tw']);

  const onlineMock = await lookupSchoolUrlByName('臺北市建安國小', async () => ({
    ok: true,
    text: async () => '<a href="https://www.jaes.tp.edu.tw/index.php">官網</a>'
  }));
  assert.equal(onlineMock.ok, true);
  assert.equal(onlineMock.candidates[0].url, 'https://www.jaes.tp.edu.tw');

  const matched = matchBulletinTab({
    allTabs: [
      { id: 1, url: 'https://www.nsps.cyc.edu.tw/modules/tadnews/post.php' },
      { id: 2, url: 'https://www.demo.tp.edu.tw/news/create?cat=1' }
    ],
    currentActiveTab: null,
    schoolConfig: deepCfg,
    isExtractableUrl: (u) => /^https?:\/\//i.test(u)
  });
  assert.equal(matched?.id, 2, '應優先比對使用者自訂的公佈欄發文頁網址');

  const sidepanelCss = fs.readFileSync(path.join(root, 'extension/sidepanel.css'), 'utf8');
  const pipBodyBlock = sidepanelCss.match(/\.pip-window-body\s*\{[\s\S]*?\}/);
  assert.ok(pipBodyBlock, 'sidepanel.css 應定義 .pip-window-body');
  assert.match(pipBodyBlock[0], /overflow-y:\s*auto/, '置頂浮動視窗必須允許垂直捲動');
  assert.doesNotMatch(pipBodyBlock[0], /overflow:\s*hidden/, '置頂浮動視窗不得鎖死 overflow: hidden');

  // 確認一鍵更新腳本與 Release 打包工具存在
  assert.ok(fs.existsSync(path.join(root, '一鍵更新擴充功能.bat')), '應提供 Windows 一鍵更新腳本');
  const { packExtension } = await import('../scripts/pack-extension.mjs');
  const packed = packExtension();
  assert.equal(packed.version, pkg.version);
  assert.ok(packed.files.some((f) => f.relPath === 'manifest.json'), '打包 ZIP 根目錄應包含 manifest.json');
  assert.ok(packed.size > 1000, '打包後的擴充功能 ZIP 不應為空');
});




