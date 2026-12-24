/**
 * 學校網址與公佈欄位置設定模組
 * 支援：
 *  1. 內建常見臺灣學校清單（本機即時比對，離線可用）
 *  2. 輸入學校名稱自動搜尋對應 *.edu.tw 官網網址（僅於使用者主動點擊搜尋時查詢）
 *  3. 直接貼上學校首頁或任意公佈欄發文頁網址，彈性調整公佈欄位置
 */

export const STORAGE_KEY_SCHOOL_CONFIG = 'nspsSchoolConfig';

export const CMS_PRESETS = [
  { id: 'tadnews', label: 'XOOPS TadNews（國中小最常見）', path: '/modules/tadnews/post.php' },
  { id: 'custom', label: '自訂公佈欄發文頁網址', path: '' }
];

export const DEFAULT_SCHOOL_CONFIG = {
  configured: false,
  schoolName: '嘉義縣南新國小',
  schoolUrl: 'https://www.nsps.cyc.edu.tw',
  bulletinPostUrl: 'https://www.nsps.cyc.edu.tw/modules/tadnews/post.php',
  cmsPreset: 'tadnews'
};

export const BUILTIN_SCHOOLS = [
  { name: '嘉義縣南新國小', aliases: ['南新國小', '南新國民小學', '南新'], url: 'https://www.nsps.cyc.edu.tw' },
  { name: '嘉義縣太保國小', aliases: ['太保國小', '太保國民小學'], url: 'https://www.tbps.cyc.edu.tw' },
  { name: '嘉義縣新埤國小', aliases: ['新埤國小'], url: 'https://www.spps.cyc.edu.tw' },
  { name: '嘉義縣安東國小', aliases: ['安東國小'], url: 'https://www.adps.cyc.edu.tw' },
  { name: '嘉義縣嘉新國中', aliases: ['嘉新國中'], url: 'https://www.csjh.cyc.edu.tw' },
  { name: '嘉義縣太保國中', aliases: ['太保國中'], url: 'https://www.tbjh.cyc.edu.tw' },
  { name: '嘉義縣朴子國小', aliases: ['朴子國小'], url: 'https://www.ptps.cyc.edu.tw' },
  { name: '嘉義縣民雄國小', aliases: ['民雄國小'], url: 'https://www.mhps.cyc.edu.tw' },
  { name: '嘉義縣水上國小', aliases: ['水上國小'], url: 'https://www.ssps.cyc.edu.tw' },
  { name: '嘉義縣中埔國小', aliases: ['中埔國小'], url: 'https://www.jpps.cyc.edu.tw' },
  { name: '嘉義縣大林國小', aliases: ['大林國小'], url: 'https://www.dlps.cyc.edu.tw' },
  { name: '嘉義縣新港國小', aliases: ['新港國小'], url: 'https://www.skps.cyc.edu.tw' },
  { name: '嘉義縣竹崎國小', aliases: ['竹崎國小'], url: 'https://www.jcps.cyc.edu.tw' },
  { name: '嘉義縣梅山國小', aliases: ['梅山國小'], url: 'https://www.msps.cyc.edu.tw' },
  { name: '嘉義縣六腳國小', aliases: ['六腳國小'], url: 'https://www.ljps.cyc.edu.tw' },
  { name: '嘉義縣鹿草國小', aliases: ['鹿草國小'], url: 'https://www.ltps.cyc.edu.tw' },
  { name: '嘉義縣溪口國小', aliases: ['溪口國小'], url: 'https://www.hkps.cyc.edu.tw' },
  { name: '嘉義縣義竹國小', aliases: ['義竹國小'], url: 'https://www.ycps.cyc.edu.tw' },
  { name: '嘉義縣布袋國小', aliases: ['布袋國小'], url: 'https://www.bdps.cyc.edu.tw' },
  { name: '嘉義縣東石國小', aliases: ['東石國小'], url: 'https://www.dsps.cyc.edu.tw' },
  { name: '嘉義縣番路國小', aliases: ['番路國小'], url: 'https://www.flps.cyc.edu.tw' }
];

/**
 * 將使用者輸入的網址標準化（自動補 https://）
 * @param {string} raw
 * @returns {string}
 */
export function normalizeHttpUrl(raw = '') {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const u = new URL(withProto);
    if (!/^https?:$/i.test(u.protocol) || !u.hostname.includes('.')) return '';
    return u.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

/**
 * 判斷字串是否像是網址或網域
 * @param {string} raw
 * @returns {boolean}
 */
export function looksLikeUrlOrDomain(raw = '') {
  const s = String(raw || '').trim();
  return /^https?:\/\//i.test(s) || /^[a-z0-9.-]+\.(?:edu\.tw|gov\.tw|tw|com|org|net)(?:\/.*)?$/i.test(s);
}

/**
 * 根據學校首頁網址或完整發文頁網址，自動推導標準化的學校設定
 * @param {{ schoolName?: string, schoolUrl?: string, bulletinPostUrl?: string, cmsPreset?: string, configured?: boolean }} input
 */
export function normalizeSchoolConfig(input = {}) {
  const merged = { ...DEFAULT_SCHOOL_CONFIG, ...(input && typeof input === 'object' ? input : {}) };
  const normalizedSchool = normalizeHttpUrl(merged.schoolUrl);
  const normalizedBulletin = normalizeHttpUrl(merged.bulletinPostUrl);

  let schoolOrigin = DEFAULT_SCHOOL_CONFIG.schoolUrl;
  let bulletinPostUrl = DEFAULT_SCHOOL_CONFIG.bulletinPostUrl;
  let cmsPreset = merged.cmsPreset === 'custom' ? 'custom' : 'tadnews';

  if (normalizedSchool) {
    try {
      const u = new URL(normalizedSchool);
      schoolOrigin = u.origin;
      const hasDeepPath = u.pathname && u.pathname !== '/' && u.pathname.length > 1;
      if (hasDeepPath && !normalizedBulletin) {
        bulletinPostUrl = normalizedSchool;
        cmsPreset = /\/modules\/tadnews\/post\.php/i.test(u.pathname) ? 'tadnews' : 'custom';
      } else if (normalizedBulletin) {
        bulletinPostUrl = normalizedBulletin;
      } else {
        bulletinPostUrl = `${schoolOrigin}/modules/tadnews/post.php`;
      }
    } catch {
      // Keep defaults
    }
  } else if (normalizedBulletin) {
    try {
      const u = new URL(normalizedBulletin);
      schoolOrigin = u.origin;
      bulletinPostUrl = normalizedBulletin;
      cmsPreset = /\/modules\/tadnews\/post\.php/i.test(u.pathname) ? 'tadnews' : 'custom';
    } catch {
      // Keep defaults
    }
  }

  const schoolName = String(merged.schoolName || '').trim() || new URL(schoolOrigin).hostname;

  return {
    configured: Boolean(merged.configured),
    schoolName,
    schoolUrl: schoolOrigin,
    bulletinPostUrl,
    cmsPreset
  };
}

/**
 * 本機離線比對內建學校清單
 * @param {string} query
 */
export function findBuiltinSchools(query = '') {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return BUILTIN_SCHOOLS.slice(0, 6);
  const compactQ = q.replace(/國民小學/g, '國小').replace(/國民中學/g, '國中').replace(/\s+/g, '');

  return BUILTIN_SCHOOLS.filter((s) => {
    const pool = [s.name, ...(s.aliases || []), s.url].map((x) => x.toLowerCase());
    return pool.some((item) => item.includes(q) || item.includes(compactQ));
  });
}

const EXCLUDED_EDU_HOSTS = /(?:^|\.)(?:moe|k12ea|inservice|cloud|nani|educloud|twincn|wikipedia|cyc\.edu\.tw$)/i;

/**
 * 從搜尋結果 HTML 中擷取最可能的台灣學校官網（https://*.edu.tw）
 * @param {string} html
 * @returns {string[]}
 */
export function extractEduTwUrlsFromHtml(html = '') {
  const raw = String(html || '');
  const found = new Set();

  // 支援一般連結與 DuckDuckGo uddg= 編碼連結
  const decoded = raw.replace(/uddg=([^&"']+)/gi, (_m, enc) => {
    try {
      return `uddg=${decodeURIComponent(enc)}`;
    } catch {
      return _m;
    }
  });

  const re = /https?:\/\/[a-z0-9.-]+\.edu\.tw(?:\/[^\s"'<>)]*)?/gi;
  let match;
  while ((match = re.exec(decoded)) !== null) {
    try {
      const u = new URL(match[0]);
      const host = u.hostname.toLowerCase();
      // 排除純縣市主網域或教育部共用平台，優先保留具體學校主機
      if (EXCLUDED_EDU_HOSTS.test(host)) continue;
      if (host.split('.').length < 4) continue; // 如 www.nsps.cyc.edu.tw / www.xxx.tp.edu.tw
      found.add(`https://${host}`);
      if (found.size >= 5) break;
    } catch {
      // Ignore invalid URL
    }
  }

  return Array.from(found);
}

/**
 * 依學校名稱自動抓取學校官網網址（優先本機清單，找不到時才連線搜尋 *.edu.tw）
 * @param {string} query
 * @param {typeof fetch} [fetchImpl]
 */
export async function lookupSchoolUrlByName(query, fetchImpl = typeof fetch !== 'undefined' ? fetch : null) {
  const trimmed = String(query || '').trim();
  if (!trimmed) {
    return { ok: false, reason: 'empty', candidates: [] };
  }

  // 若使用者直接輸入網址或網域，立刻解析完成
  if (looksLikeUrlOrDomain(trimmed)) {
    const normalized = normalizeHttpUrl(trimmed);
    if (normalized) {
      const u = new URL(normalized);
      return {
        ok: true,
        source: 'url',
        candidates: [{ name: u.hostname, url: u.origin, fullUrl: normalized }]
      };
    }
  }

  // 先查內建離線清單
  const localHits = findBuiltinSchools(trimmed);
  if (localHits.length > 0) {
    return {
      ok: true,
      source: 'local',
      candidates: localHits.map((s) => ({ name: s.name, url: s.url, fullUrl: '' }))
    };
  }

  // 線上搜尋 *.edu.tw 官網（僅傳送學校名稱，絕不含任何公文資料）
  if (typeof fetchImpl !== 'function') {
    return { ok: false, reason: 'offline', candidates: [] };
  }

  try {
    const searchUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(`${trimmed} 官網 site:edu.tw`)}`;
    const resp = await fetchImpl(searchUrl, { method: 'GET' });
    if (!resp.ok) {
      return { ok: false, reason: `http_${resp.status}`, candidates: [] };
    }
    const html = await resp.text();
    const urls = extractEduTwUrlsFromHtml(html);
    if (urls.length === 0) {
      return { ok: false, reason: 'not_found', candidates: [] };
    }
    return {
      ok: true,
      source: 'online',
      candidates: urls.map((url) => ({ name: trimmed, url, fullUrl: '' }))
    };
  } catch (err) {
    return { ok: false, reason: err?.message || 'network_error', candidates: [] };
  }
}

/**
 * 依據使用者設定的學校公佈欄網址，自動比對要一鍵填入的瀏覽器分頁
 * @param {{
 *   allTabs: Array<{ id?: number, url?: string, active?: boolean }>,
 *   currentActiveTab?: { id?: number, url?: string } | null,
 *   schoolConfig: { schoolUrl: string, bulletinPostUrl: string },
 *   isExtractableUrl: (url: string) => boolean
 * }} params
 */
export function matchBulletinTab({ allTabs = [], currentActiveTab = null, schoolConfig, isExtractableUrl }) {
  const cfg = normalizeSchoolConfig(schoolConfig);
  let targetHost = '';
  let targetPath = '';
  try {
    const u = new URL(cfg.bulletinPostUrl);
    targetHost = u.hostname.toLowerCase();
    targetPath = u.pathname.toLowerCase();
  } catch {
    // Ignore
  }

  const sameHost = (tabUrl) => {
    if (!targetHost || !tabUrl) return false;
    try {
      return new URL(tabUrl).hostname.toLowerCase() === targetHost;
    } catch {
      return false;
    }
  };

  const samePostPage = (tabUrl) => {
    if (!sameHost(tabUrl)) return false;
    try {
      const p = new URL(tabUrl).pathname.toLowerCase();
      return Boolean(targetPath && targetPath !== '/' && p.startsWith(targetPath));
    } catch {
      return false;
    }
  };

  // 1. 目前分頁就是設定的公佈欄發文頁
  if (currentActiveTab?.id && samePostPage(currentActiveTab.url)) {
    return currentActiveTab;
  }

  // 2. 全部開啟分頁中找到設定的公佈欄發文頁
  const exactPostTab = allTabs.find((t) => t?.id && samePostPage(t.url));
  if (exactPostTab) return exactPostTab;

  // 3. 全部開啟分頁中找到同學校網站分頁
  const sameSchoolTab = allTabs.find((t) => t?.id && sameHost(t.url));
  if (sameSchoolTab) return sameSchoolTab;

  // 4. 若使用者切換到其他學校的 tadnews 發文頁也支援
  const anyTadnewsTab = allTabs.find((t) => t?.id && /\/modules\/tadnews\/post\.php/i.test(t.url || ''));
  if (anyTadnewsTab) return anyTadnewsTab;

  // 5. 退回目前正在檢視的可擷取網頁分頁
  if (currentActiveTab?.id && isExtractableUrl(currentActiveTab.url || '')) {
    return currentActiveTab;
  }

  return null;
}
