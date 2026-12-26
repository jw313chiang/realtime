import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  formatFileSize,
  inferAttachmentAccessibleMeta,
  ensureImageAltHints,
  buildWcagBulletinHtml,
  auditWcagBulletin
} from '../extension/lib/wcag-bulletin.js';
import {
  STORAGE_KEY_EMAIL_GROUPS,
  parseEmailList,
  upsertEmailGroup,
  deleteEmailGroup,
  detectUrgentDoc,
  buildForwardMailto
} from '../extension/lib/email-forward.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const FORBIDDEN_CDN_RE =
  /(?:cdn\.tailwindcss|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare|fonts\.googleapis|fonts\.gstatic|esm\.sh|gstatic\.com\/antigravity)/i;

test('WCAG 無障礙公告 HTML：語意標籤、list-unstyled、附件類型大小說明與圖片 alt 提示', () => {
  assert.equal(formatFileSize(256000), '250 KB');
  assert.equal(formatFileSize(1572864), '1.5 MB');
  assert.equal(formatFileSize(0), '大小依實際下載為準');

  const meta = inferAttachmentAccessibleMeta({
    name: '實施計畫.pdf',
    url: 'https://www.nsps.cyc.edu.tw/files/plan.pdf',
    sizeBytes: 256000
  });
  assert.equal(meta.fileType, 'PDF 檔');
  assert.equal(meta.sizeLabel, '250 KB');

  const altFixed = ensureImageAltHints('<p><img src="a.png"><img src="b.png" alt="校門照片"></p>');
  assert.equal(altFixed.missingAltCount, 1);
  assert.match(altFixed.html, /alt="公告附圖（請承辦人補充具體替代文字）"/);
  assert.match(altFixed.html, /alt="校門照片"/);

  const wcag = buildWcagBulletinHtml({
    title: '115學年度數位閱讀研習',
    bodyHtml: '<p>歡迎報名參加。</p><p><img src="poster.jpg"></p>',
    parsed: {
      agency: '嘉義縣政府',
      docNumber: '府教社字第1150012345號'
    },
    events: [{ label: '報名截止', startDate: '2026-12-30', allDay: true, selected: true }],
    attachments: [
      { name: '實施計畫.pdf', url: 'https://www.nsps.cyc.edu.tw/plan.pdf', sizeBytes: 256000 },
      { name: '報名表.docx', size: '48 KB' }
    ]
  });

  assert.match(wcag.html, /<article aria-label="115學年度數位閱讀研習">/);
  assert.match(wcag.html, /<ul class="list-unstyled">/);
  assert.match(wcag.html, /實施計畫\.pdf（PDF 檔，250 KB）/);
  assert.match(wcag.html, /報名表\.docx（Word 檔，48 KB，請於公告下方附件區下載）/);
  assert.equal(wcag.missingAltCount, 1);
  assert.equal(wcag.hasImageHint, true);

  // 公佈欄貼文 WCAG 無障礙合規檢查器測試
  const passAudit = auditWcagBulletin({
    title: '115學年度數位閱讀研習',
    html: '<p>歡迎報名參加。</p><p><a href="https://www.nsps.cyc.edu.tw" target="_blank" title="南新國小官網（另開新視窗）">南新國小官網</a></p>',
    attachments: [{ name: '實施計畫.pdf' }]
  });
  assert.equal(passAudit.passed, true);
  assert.equal(passAudit.level, 'pass');

  const failAudit = auditWcagBulletin({
    title: '測試公告',
    html: '<p><img src="a.jpg"><a href="https://example.edu.tw">點此</a></p><table><tr><td>無表頭</td></tr></table>',
    attachments: [{ name: '附件1.pdf' }]
  });
  assert.equal(failAudit.passed, false);
  assert.equal(failAudit.level, 'fail');
  assert.equal(failAudit.checks.find((c) => c.key === 'imageAlt')?.status, 'fail');
  assert.equal(failAudit.checks.find((c) => c.key === 'links')?.status, 'fail');
  assert.equal(failAudit.checks.find((c) => c.key === 'attachments')?.status, 'warn');
  assert.equal(failAudit.checks.find((c) => c.key === 'tables')?.status, 'fail');
});

test('純本機轉寄 Email：mailto 含文號／摘要／限辦日期、速件自動加【速件】、自訂收件群組管理', () => {
  assert.equal(STORAGE_KEY_EMAIL_GROUPS, 'nspsEmailRecipientGroups');
  assert.deepEqual(
    parseEmailList('a@cyc.edu.tw, b@cyc.edu.tw; a@cyc.edu.tw, invalid-email'),
    ['a@cyc.edu.tw', 'b@cyc.edu.tw']
  );

  // 收件群組新增與刪除
  const added = upsertEmailGroup([], {
    name: '行政主管',
    emails: 'chief@cyc.edu.tw, dean@cyc.edu.tw'
  });
  assert.equal(added.ok, true);
  assert.equal(added.groups.length, 1);
  const removed = deleteEmailGroup(added.groups, added.saved.id);
  assert.equal(removed.ok, true);
  assert.equal(removed.groups.length, 0);

  // 速件偵測與 mailto 產生
  const urgentParsed = {
    speed: '速件',
    agency: '嘉義縣政府',
    docNumber: '府教國字第1150098765號',
    subject: '請於期限內填報校安演練成果',
    simplifiedTitle: '請填報校安演練成果',
    bodyText: '一、請各校於12月30日前完成線上填報。'
  };
  assert.equal(detectUrgentDoc(urgentParsed), true);

  const res = buildForwardMailto({
    parsed: urgentParsed,
    deadlineText: '2026-12-30',
    customNote: '請參閱附件並於限期前協助填報。',
    attachmentNames: ['實施計畫.pdf', '報名表.odt'],
    toEmails: ['a@cyc.edu.tw', 'b@cyc.edu.tw']
  });
  assert.equal(res.isUrgent, true);
  assert.match(res.subject, /^【速件】\[府教國字第1150098765號\]/);
  assert.match(res.body, /^請參閱附件並於限期前協助填報。/);
  assert.match(res.body, /限辦日期：2026-12-30/);
  assert.match(res.body, /說明摘要：/);
  assert.match(res.body, /附件清單（共 2 項/);
  assert.ok(res.mailtoUrl.startsWith('mailto:a@cyc.edu.tw,b@cyc.edu.tw?subject='));
  assert.ok(res.gmailUrl.startsWith('https://mail.google.com/mail/?view=cm&fs=1&'));
  assert.match(res.gmailUrl, /to=a%40cyc\.edu\.tw%2Cb%40cyc\.edu\.tw/);
});

test('v3.5.0 靜態合規：已移除限辦徽章、零 CDN、不連網、無 debugger 且 sidepanel 含無障礙與轉寄元素', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'extension/manifest.json'), 'utf8'));
  assert.equal(manifest.permissions.includes('debugger'), false, '不可加入 debugger 權限');

  // 確認限辦徽章已移除
  const deadlineCs = manifest.content_scripts.filter((cs) =>
    cs.js?.includes('content/odis-deadline-badge.js')
  );
  assert.equal(deadlineCs.length, 0, 'manifest 不應再註冊 odis-deadline-badge.js');
  assert.equal(fs.existsSync(path.join(rootDir, 'extension/content/odis-deadline-badge.js')), false);
  assert.equal(fs.existsSync(path.join(rootDir, 'extension/lib/deadline-reminder.js')), false);

  const files = ['extension/lib/wcag-bulletin.js', 'extension/lib/email-forward.js'];
  for (const rel of files) {
    const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.doesNotMatch(src, FORBIDDEN_CDN_RE, `${rel} 不得引用外部 CDN`);
    assert.doesNotMatch(src, /\bfetch\s*\(/, `${rel} 不得呼叫 fetch 連網`);
    assert.doesNotMatch(src, /\bXMLHttpRequest\b/, `${rel} 不得使用 XMLHttpRequest`);
    assert.doesNotMatch(src, /\bWebSocket\b/, `${rel} 不得建立 WebSocket`);
    assert.doesNotMatch(src, /\bdocument\.cookie\b/, `${rel} 不得讀取 cookie`);
  }

  const sidepanelHtml = fs.readFileSync(path.join(rootDir, 'extension/sidepanel.html'), 'utf8');
  for (const id of [
    'btn-copy-wcag',
    'wcag-audit-details',
    'wcag-audit-summary',
    'wcag-audit-list',
    'btn-open-forward-email',
    'email-forward-modal',
    'select-email-group',
    'link-open-mailto'
  ]) {
    assert.ok(sidepanelHtml.includes(`id="${id}"`), `sidepanel.html 應包含 #${id}`);
  }
});
