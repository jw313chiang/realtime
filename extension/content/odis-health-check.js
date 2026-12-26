/**
 * 嘉義縣公文清單頁（odiscloud USER_LIST_WORK_*）選擇器健康檢查腳本（純唯讀 DOM）
 *
 * 安全邊界（嚴格遵守）：
 *   1. 只讀 DOM（querySelector / getElementById），絕不點擊、不送出、不修改頁面任何元素。
 *   2. 純本機、零外部 CDN、不連網、不存取密碼／PIN／Cookie，結果僅存 chrome.storage.local。
 *   3. 不更動既有批次歸檔腳本與三道安全機制。
 */

(function initNspsOdisHealthCheck() {
  'use strict';

  const hostname = String(window.location?.hostname || '').toLowerCase();
  const pathname = String(window.location?.pathname || '');
  if (hostname !== 'odiscloud.cyhg.gov.tw') return;

  // 僅於 USER_LIST_WORK_*.aspx 清單分頁執行（排除外層 USER_LIST_WORK.aspx 與空白頁）
  if (!/(?:^|\/)USER_LIST_WORK_[^/]+\.aspx$/i.test(pathname)) return;

  if (window.__NSPS_ODIS_HEALTH_CHECK_LOADED__) return;
  window.__NSPS_ODIS_HEALTH_CHECK_LOADED__ = true;

  console.info('[校務快轉] odis-health-check injected:', pathname);

  const STORAGE_KEY = 'nspsSelectorHealth';
  const isCommitPage = /(?:^|\/)USER_LIST_WORK_Commit\.aspx$/i.test(pathname);
  let lastSavedSignature = '';
  let checking = false;
  let activeObserver = null;

  function isExtensionContextValid() {
    try {
      return Boolean(typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.id);
    } catch {
      return false;
    }
  }

  function stopObserversIfInvalid() {
    if (isExtensionContextValid()) return false;
    if (activeObserver) {
      activeObserver.disconnect();
      activeObserver = null;
    }
    return true;
  }

  /**
   * 避免空白或尚未載入內容的子框架覆蓋有效健康紀錄
   */
  function isNonEmptyTargetFrame() {
    if (!document.body) return false;
    if (document.body.children.length === 0) return false;
    return true;
  }

  /**
   * 內建輕量備援計算（若動態 import 失敗仍可安全寫入 chrome.storage.local）
   */
  function fallbackEvaluate(checks, nowTs) {
    const passed = checks.filter((c) => c.ok).map(({ key, label }) => ({ key, label }));
    const failed = checks.filter((c) => !c.ok).map(({ key, label, critical }) => ({ key, label, critical }));
    const level = failed.some((f) => f.critical) ? 'red' : failed.length > 0 ? 'yellow' : 'green';
    const summary = level === 'green' ? '正常' : level === 'red' ? '主要功能失效' : '部分失效';
    return {
      pageType: 'odisList',
      pageLabel: '公文清單頁（USER_LIST_WORK）',
      pathname: pathname.split(/[?#]/)[0],
      checkedAt: nowTs,
      level,
      summary,
      needsAttention: level !== 'green',
      warningMessage:
        level !== 'green' ? '公文系統可能改版，部分選擇器未找到，請複製去敏診斷回報維修。' : '',
      passed,
      failed
    };
  }

  async function runReadOnlyHealthCheck() {
    if (stopObserversIfInvalid()) return;
    if (checking || !isNonEmptyTargetFrame()) return;
    checking = true;
    try {
      let mod = null;
      try {
        mod = await import(chrome.runtime.getURL('lib/selector-health.js'));
      } catch (impErr) {
        const msg = String(impErr?.message || '');
        if (/Extension context invalidated/i.test(msg) || stopObserversIfInvalid()) return;
        console.warn('[校務快轉] odis-health-check fallback mode:', msg || 'import failed');
      }

      // 純唯讀 DOM 查詢：絕不修改、不點擊、不送出
      const hasFkiGrid = Boolean(document.querySelector('table[id^="FKI_GRID"]'));

      const checks = [
        {
          key: 'fkiGridTable',
          label: 'FKI_GRID 主清單表格',
          ok: hasFkiGrid,
          critical: true
        }
      ];

      // 僅決行公文頁（Commit）才具備 ibtnNext 歸檔按鈕與批次歸檔入口，避免主辦／受會／會核誤報黃燈
      let pendingArchiveCount = null;
      if (isCommitPage) {
        const ibtnNodes = document.querySelectorAll(
          'input[type="image"][id^="FKI_GRID1_ibtnNext_"], input[id^="FKI_GRID1_ibtnNext_"]'
        );
        const hasIbtnNext = ibtnNodes.length > 0;
        pendingArchiveCount = ibtnNodes.length;
        const archiveHost = document.getElementById('nsps-odis-archive-root');
        const topBatchBtn = document.querySelector('#nsps-odis-inline-toolbar .batch-blue');
        const hasArchiveTrigger = Boolean(archiveHost || topBatchBtn);
        checks.push(
          {
            key: 'ibtnNextBtn',
            label: 'ibtnNext 歸檔按鈕',
            ok: hasIbtnNext,
            critical: false
          },
          {
            key: 'archivePanelFab',
            label: '歸檔面板入口',
            ok: hasArchiveTrigger,
            critical: true
          }
        );
      }

      const nowTs = Date.now();
      const report = mod
        ? mod.evaluateSelectorHealth({ pageType: 'odisList', pathname, checks, checkedAt: nowTs })
        : fallbackEvaluate(checks, nowTs);

      const sig = `${report.pathname}|${report.level}|${pendingArchiveCount}|${report.passed.map((p) => p.key).join(',')}|${report.failed.map((f) => f.key).join(',')}`;
      if (sig === lastSavedSignature) return;

      const key = mod?.STORAGE_KEY_SELECTOR_HEALTH || STORAGE_KEY;
      const stored = await chrome.storage.local.get(key);
      const prev = stored?.[key] && typeof stored[key] === 'object' ? stored[key] : {};
      const nextStore = mod ? mod.mergeHealthReport(prev, report) : { ...prev, odisList: report };
      await chrome.storage.local.set({
        [key]: nextStore,
        nspsActiveDocPageState: {
          pathname: report.pathname,
          pendingArchiveCount,
          updatedAt: nowTs
        }
      });
      lastSavedSignature = sig;

      console.info('[校務快轉] odis-health-check saved:', report.pathname, {
        level: report.level,
        passed: report.passed.length,
        failed: report.failed.length
      });
    } catch (err) {
      const msg = String(err?.message || '');
      if (/Extension context invalidated/i.test(msg) || stopObserversIfInvalid()) return;
      console.warn('[校務快轉] odis-health-check error:', msg || 'unknown');
    } finally {
      checking = false;
    }
  }

  function scheduleChecks() {
    setTimeout(runReadOnlyHealthCheck, 350);
    setTimeout(runReadOnlyHealthCheck, 1500);

    window.addEventListener('hashchange', () => setTimeout(runReadOnlyHealthCheck, 250));
    window.addEventListener('popstate', () => setTimeout(runReadOnlyHealthCheck, 250));
    window.addEventListener('pageshow', () => setTimeout(runReadOnlyHealthCheck, 250));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        setTimeout(runReadOnlyHealthCheck, 250);
      }
    });

    if (document.documentElement) {
      let timer = null;
      activeObserver = new MutationObserver(() => {
        if (stopObserversIfInvalid()) return;
        clearTimeout(timer);
        timer = setTimeout(runReadOnlyHealthCheck, 500);
      });
      activeObserver.observe(document.documentElement, { childList: true, subtree: true });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', scheduleChecks, { once: true });
  } else {
    scheduleChecks();
  }
})();
